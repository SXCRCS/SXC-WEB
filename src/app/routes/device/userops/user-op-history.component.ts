import { ChangeDetectionStrategy, ChangeDetectorRef, Component, inject, OnDestroy, OnInit } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { FormsModule } from '@angular/forms';
import { TranslatePipe } from '@ngx-translate/core';
import { finalize, firstValueFrom, Subscription, timeout } from 'rxjs';
import { NzInputModule } from 'ng-zorro-antd/input';
import { NzSelectModule } from 'ng-zorro-antd/select';
import { DateRangeComponent } from '@app/shared/components/date/date-range.component';
import { NzButtonModule } from 'ng-zorro-antd/button';
import { NzIconModule } from 'ng-zorro-antd/icon';
import { NzTooltipModule } from 'ng-zorro-antd/tooltip';
import { ActionButtonComponent, ActionResult } from '@app/shared/components/action-button/action-button.component';
import { RollNumberComponent } from '@app/shared/components/roll-number/roll-number.component';
import { SegmentComponent, SegmentItemDirective } from '@app/shared/components/segment/segment.component';
import { NzPaginationModule } from 'ng-zorro-antd/pagination';
import { ExportService } from '@app/core/services/export.service';
import { webApis } from '@app/core/services/http.service';
import { I18nService } from '@app/core/services/i18n.service';
import { localAlarmTime } from '../alarms/alarm-record-metrics';
import { USER_OP_LABELS, userOpLabel } from '../task-center/models/status-meta';
import {
  addDaysKey,
  buildUserOpStats,
  opActionTone,
  OpTone,
  UserOpPreset,
  UserOpRow,
  UserOpStatsReport
} from './user-op-history.metrics';

interface UserOpPage {
  items: UserOpRow[];
  total: number;
}

/** 业务操作日志：KPI 概览 + 操作人操作次数排名 + 多条件筛选 + 美化明细表与导出 */
@Component({
  selector: 'app-user-op-history',
  standalone: true,
  imports: [TranslatePipe, NzButtonModule, NzIconModule, NzInputModule, NzSelectModule, NzTooltipModule, DateRangeComponent, FormsModule, NzPaginationModule, ActionButtonComponent, RollNumberComponent, SegmentComponent, SegmentItemDirective],
  templateUrl: './user-op-history.component.html',
  styleUrls: ['./user-op-history.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class UserOpHistoryComponent implements OnInit, OnDestroy {
  private http = inject(HttpClient);
  private change = inject(ChangeDetectorRef);
  private i18n = inject(I18nService);
  private exporter = inject(ExportService);
  private listReq?: Subscription;
  private statsReq?: Subscription;
  private readonly exportLimit = 20000;

  readonly key = 'userOpHistory.';
  readonly common = 'alarmAnalysis.';
  readonly pageSizes = [20, 50, 100];
  readonly presets: UserOpPreset[] = ['today', 'last7', 'month', 'year', 'all'];
  showAnalytics = true;
  readonly targetTypes = ['vehicle', 'cell', 'job', 'site', 'device'];
  readonly columns = ['time', 'action', 'target', 'place', 'operator', 'state', 'message', 'reason'];
  readonly types = Object.entries(USER_OP_LABELS).map(([value, label]) => ({ value, label }));

  todayKey = '';
  activePreset: UserOpPreset | '' = 'last7';
  dateFrom = '';
  dateTo = '';
  keyword = '';
  operator = '';
  opType = '';
  state = '';
  targetType = '';
  reasonKeyword = '';

  pageSize = 20;
  page = 1;
  total = 0;
  rows: UserOpRow[] = [];
  private clientRows: UserOpRow[] | null = null;
  clientTruncated = false;

  loading = false;
  error = '';

  statsLoading = false;
  statsError = '';
  stats?: UserOpStatsReport;

  ngOnInit(): void {
    this.todayKey = localAlarmTime(new Date()).slice(0, 10);
    this.applyPreset('last7', false);
    this.loadAll();
  }

  ngOnDestroy(): void {
    this.listReq?.unsubscribe();
    this.statsReq?.unsubscribe();
  }

  get pages(): number {
    return Math.max(1, Math.ceil(this.total / this.pageSize));
  }

  get hasClientFilters(): boolean {
    return !!(this.targetType || this.reasonKeyword.trim());
  }

  get operatorSuggestions(): string[] {
    return this.stats?.operators.map(o => o.operatorId).filter(Boolean) ?? [];
  }

  get activeFilterChips(): { id: string; label: string }[] {
    const t = (k: string) => this.i18n.translate(this.key + k);
    const chips: { id: string; label: string }[] = [];
    if (this.keyword.trim()) chips.push({ id: 'keyword', label: `${t('keyword')}: ${this.keyword.trim()}` });
    if (this.operator.trim()) chips.push({ id: 'operator', label: `${t('operator')}: ${this.operator.trim()}` });
    if (this.opType) chips.push({ id: 'opType', label: `${t('action')}: ${userOpLabel(this.opType)}` });
    if (this.state) chips.push({ id: 'state', label: `${t('state')}: ${t(this.state === 'Done' ? 'done' : 'rejected')}` });
    if (this.targetType) chips.push({ id: 'targetType', label: `${t('targetTypeLabel')}: ${t(this.targetType)}` });
    if (this.reasonKeyword.trim()) chips.push({ id: 'reasonKeyword', label: `${t('reason')}: ${this.reasonKeyword.trim()}` });
    return chips;
  }

  async loadAll(): Promise<ActionResult> {
    const results = await Promise.all([this.loadStats(), this.load(1)]);
    return results.includes('failed') ? 'failed' : results.includes('cancelled') ? 'cancelled' : 'done';
  }

  applyPreset(preset: UserOpPreset, reload = true): void {
    this.activePreset = preset;
    if (preset === 'all') {
      this.dateFrom = '';
      this.dateTo = '';
    } else if (preset === 'today') {
      this.dateFrom = this.todayKey;
      this.dateTo = this.todayKey;
    } else if (preset === 'last7') {
      this.dateFrom = addDaysKey(this.todayKey, -6);
      this.dateTo = this.todayKey;
    } else if (preset === 'month') {
      const [y, m] = this.todayKey.split('-').map(Number);
      const pad = (n: number) => String(n).padStart(2, '0');
      const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
      this.dateFrom = `${y}-${pad(m)}-01`;
      this.dateTo = `${y}-${pad(m)}-${pad(lastDay)}`;
    } else {
      const y = this.todayKey.slice(0, 4);
      this.dateFrom = `${y}-01-01`;
      this.dateTo = `${y}-12-31`;
    }
    if (reload) this.loadAll();
  }

  onDateRangeChange(): void {
    this.activePreset = '';
    if (this.dateFrom && this.dateTo && this.dateFrom > this.dateTo) {
      const tmp = this.dateFrom;
      this.dateFrom = this.dateTo;
      this.dateTo = tmp;
    }
    this.loadAll();
  }

  resetFilters(): void {
    this.keyword = '';
    this.operator = '';
    this.opType = '';
    this.state = '';
    this.targetType = '';
    this.reasonKeyword = '';
    this.applyPreset('last7', true);
  }

  clearChip(id: string): void {
    switch (id) {
      case 'keyword': this.keyword = ''; break;
      case 'operator': this.operator = ''; break;
      case 'opType': this.opType = ''; break;
      case 'state': this.state = ''; break;
      case 'targetType': this.targetType = ''; break;
      case 'reasonKeyword': this.reasonKeyword = ''; break;
    }
    this.load(1);
  }

  pickOperator(operatorId: string): void {
    if (!operatorId) return;
    this.operator = this.operator.trim() === operatorId ? '' : operatorId;
    this.load(1);
  }

  pickOpType(opType: string): void {
    this.opType = this.opType === opType ? '' : opType;
    this.load(1);
  }

  onPageSizeChange(size: number): void {
    this.pageSize = size;
    if (this.clientRows) {
      this.page = 1;
      this.sliceClientRows();
    } else {
      this.load(1);
    }
    // 分页器发完本事件还会按旧页码自行纠正并再发一次翻页，要先把第 1 页刷给它
    this.change.detectChanges();
  }

  /** 将本地日期起止换算为 UTC ISO 时间窗传给后端 */
  private dateRangeParams(): Record<string, string> {
    const params: Record<string, string> = {};
    if (this.dateFrom) {
      params['from'] = new Date(`${this.dateFrom}T00:00:00`).toISOString();
    }
    if (this.dateTo) {
      const next = new Date(`${this.dateTo}T00:00:00`);
      next.setDate(next.getDate() + 1);
      params['to'] = next.toISOString();
    }
    return params;
  }

  private read(offset: number, limit: number, ignoreFilters = false) {
    const params: Record<string, string> = {
      ...this.dateRangeParams(),
      offset: String(offset),
      limit: String(limit)
    };
    if (!ignoreFilters) {
      if (this.keyword.trim()) params['keyword'] = this.keyword.trim();
      if (this.operator.trim()) params['operatorId'] = this.operator.trim();
      if (this.opType) params['opType'] = this.opType;
      if (this.state) params['state'] = this.state;
    }
    return this.http.get<UserOpPage>(webApis['default'] + '/api/kernel/user-ops/history', { params });
  }

  loadStats(): Promise<ActionResult> {
    this.statsReq?.unsubscribe();
    this.statsError = '';
    this.statsLoading = true;
    return new Promise(resolve => {
      let result: ActionResult = 'cancelled';
      this.statsReq = this.read(0, this.exportLimit, true).pipe(
        timeout(25000),
        finalize(() => {
          this.statsLoading = false;
          this.change.markForCheck();
          resolve(result);
        })
      ).subscribe({
        next: data => {
          if (!Array.isArray(data?.items)) {
            this.statsError = this.key + 'failed';
            result = 'failed';
            return;
          }
          this.stats = buildUserOpStats(
            data.items,
            data.total,
            this.i18n.translate(this.key + 'unknownOperator'),
            opType => userOpLabel(opType)
          );
          result = 'done';
        },
        error: () => {
          result = 'failed';
          this.statsError = this.key + 'failed';
        }
      });
    });
  }

  private applyClientFilters(items: UserOpRow[]): UserOpRow[] {
    const tt = this.targetType;
    const reasonQ = this.reasonKeyword.trim().toLowerCase();
    return items.filter(x => {
      if (tt && x.targetType !== tt) return false;
      if (reasonQ && !(x.reason ?? '').toLowerCase().includes(reasonQ)) return false;
      return true;
    });
  }

  private sliceClientRows(): void {
    if (!this.clientRows) return;
    const start = (this.page - 1) * this.pageSize;
    this.rows = this.clientRows.slice(start, start + this.pageSize);
  }

  load(page = 1): Promise<ActionResult> {
    if (this.hasClientFilters && this.clientRows && page !== 1) {
      this.page = Math.min(this.pages, Math.max(1, page));
      this.sliceClientRows();
      this.change.markForCheck();
      return Promise.resolve('done');
    }

    this.listReq?.unsubscribe();
    this.page = page;
    this.error = '';
    this.loading = true;
    const useClient = this.hasClientFilters;
    const req$ = useClient ? this.read(0, this.exportLimit) : this.read((page - 1) * this.pageSize, this.pageSize);

    return new Promise(resolve => {
      let result: ActionResult = 'cancelled';
      this.listReq = req$.pipe(
        timeout(useClient ? 30000 : 12000),
        finalize(() => {
          this.loading = false;
          this.change.markForCheck();
          resolve(result);
        })
      ).subscribe({
        next: data => {
          if (!Array.isArray(data?.items)) {
            this.error = this.key + 'failed';
            result = 'failed';
            return;
          }
          if (useClient) {
            this.clientRows = this.applyClientFilters(data.items);
            this.clientTruncated = data.total > data.items.length;
            this.total = this.clientRows.length;
            this.page = Math.min(this.pages, Math.max(1, page));
            this.sliceClientRows();
          } else {
            this.clientRows = null;
            this.clientTruncated = false;
            this.rows = data.items;
            this.total = data.total;
          }
          result = 'done';
        },
        error: () => {
          result = 'failed';
          this.error = this.key + 'failed';
        }
      });
    });
  }

  localTime(utc: string): string {
    return localAlarmTime(new Date(utc));
  }

  actionName(opType: string): string {
    return userOpLabel(opType);
  }

  actionTone(opType: string): OpTone {
    return opActionTone(opType);
  }

  targetTypeLabel(type: string): string {
    return this.i18n.translate(this.key + type);
  }

  placeText(x: UserOpRow): string {
    if (x.targetType === 'cell') return '';
    return x.cell || (x.layer ? this.i18n.translate(this.key + 'layer', { layer: x.layer }) : '');
  }

  operatorInitial(id: string | null): string {
    return (id?.trim() || '?').slice(0, 1).toUpperCase();
  }

  private exportCells(x: UserOpRow): unknown[] {
    const t = (name: string) => this.i18n.translate(this.key + name);
    return [
      this.localTime(x.requestedAtUtc),
      this.actionName(x.opType),
      x.targetId ? `${t(x.targetType)} ${x.targetId}` : '',
      this.placeText(x),
      x.operatorId,
      t(x.authorizationState === 'Done' ? 'done' : 'rejected'),
      x.message,
      x.reason
    ];
  }

  /** 导出当前筛选条件下的全部操作日志（上限 20,000 条） */
  async export(): Promise<ActionResult> {
    try {
      const data = await firstValueFrom(this.read(0, this.exportLimit).pipe(timeout(60000)));
      const filtered = this.hasClientFilters ? this.applyClientFilters(data.items) : data.items;
      const scopeTag = this.dateFrom && this.dateTo ? `${this.dateFrom}_${this.dateTo}` : this.dateFrom || this.dateTo || '';
      const name = [this.i18n.translate(this.key + 'title'), scopeTag].filter(Boolean).join('_');
      return await this.exporter.saveReport(
        name,
        this.columns.map(c => this.i18n.translate(this.key + c)),
        filtered.map(x => this.exportCells(x)),
        data.total > data.items.length
      );
    } catch (e) {
      return this.exporter.fail(e);
    }
  }
}
