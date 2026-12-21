import { ChangeDetectionStrategy, ChangeDetectorRef, Component, inject, OnDestroy, OnInit } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { TranslatePipe } from '@ngx-translate/core';
import { finalize, firstValueFrom, Subscription, timeout } from 'rxjs';
import { ExportService } from '@app/core/services/export.service';
import { webApis } from '@app/core/services/http.service';
import { I18nService } from '@app/core/services/i18n.service';
import { localAlarmTime } from '../alarms/alarm-record-metrics';
import { USER_OP_LABELS, userOpLabel } from '../task-center/models/status-meta';

interface UserOpRow {
  opType: string;
  targetType: string;
  targetId: string | null;
  operatorId: string | null;
  reason: string | null;
  authorizationState: string;
  cell: string | null;
  layer: number | null;
  message: string | null;
  requestedAtUtc: string;
}
interface UserOpPage {
  items: UserOpRow[];
  total: number;
}

/** 业务操作日志：调度人工操作留痕（wcs_user_op），按操作日期、对象、操作人、操作类型、结果查 */
@Component({
  selector: 'app-user-op-history',
  standalone: true,
  imports: [TranslatePipe],
  templateUrl: './user-op-history.component.html',
  styleUrls: ['../alarms/alarms.component.scss', '../alarms/alarm-analysis.component.scss', '../alarms/charge-stats.component.scss'],
  styles: 'td.wrap { min-width: 220px; max-width: 480px; white-space: normal; overflow-wrap: anywhere; }',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class UserOpHistoryComponent implements OnInit, OnDestroy {
  private http = inject(HttpClient);
  private change = inject(ChangeDetectorRef);
  private i18n = inject(I18nService);
  private exporter = inject(ExportService);
  private request?: Subscription;
  private readonly exportLimit = 20000;
  readonly key = 'userOpHistory.';
  readonly common = 'alarmAnalysis.';
  readonly pageSize = 20;
  readonly columns = ['time', 'action', 'target', 'place', 'operator', 'state', 'message', 'reason'];
  /** 从“结果说明”列起文字较长，允许换行 */
  readonly wrapFrom = this.columns.indexOf('message');
  readonly types = Object.entries(USER_OP_LABELS).map(([value, label]) => ({ value, label }));
  date = '';
  keyword = '';
  operator = '';
  opType = '';
  state = '';
  page = 1;
  total = 0;
  rows: UserOpRow[] = [];
  loading = false;
  exporting = false;
  error = '';

  ngOnInit(): void { this.today(); }
  ngOnDestroy(): void { this.request?.unsubscribe(); }

  get pages(): number { return Math.max(1, Math.ceil(this.total / this.pageSize)); }

  today(): void {
    this.date = localAlarmTime(new Date()).slice(0, 10);
    this.load();
  }

  /** 日期留空查全部；库里存 UTC，按本地日期的起止时刻换算后查 */
  private read(offset: number, limit: number) {
    const params: Record<string, string> = { offset: String(offset), limit: String(limit) };
    if (this.date) {
      const from = new Date(`${this.date}T00:00:00`);
      const to = new Date(from);
      to.setDate(to.getDate() + 1);
      params['from'] = from.toISOString();
      params['to'] = to.toISOString();
    }
    if (this.keyword.trim()) params['keyword'] = this.keyword.trim();
    if (this.operator.trim()) params['operatorId'] = this.operator.trim();
    if (this.opType) params['opType'] = this.opType;
    if (this.state) params['state'] = this.state;
    return this.http.get<UserOpPage>(webApis['default'] + '/api/kernel/user-ops/history', { params });
  }

  load(page = 1): void {
    this.request?.unsubscribe();
    this.page = page;
    this.error = '';
    this.loading = true;
    this.request = this.read((page - 1) * this.pageSize, this.pageSize)
      .pipe(timeout(12000), finalize(() => {
        this.loading = false;
        this.change.markForCheck();
      }))
      .subscribe({
        next: data => {
          if (!Array.isArray(data?.items)) {
            this.error = this.key + 'failed';
            return;
          }
          this.rows = data.items;
          this.total = data.total;
        },
        error: () => this.error = this.key + 'failed'
      });
  }

  cells(x: UserOpRow): unknown[] {
    const t = (name: string, args?: object) => this.i18n.translate(this.key + name, args);
    // 对象本身就是格时不再重复显示目标位置
    const place = x.targetType === 'cell' ? '' : x.cell || (x.layer ? t('layer', { layer: x.layer }) : '');
    return [
      localAlarmTime(new Date(x.requestedAtUtc)), userOpLabel(x.opType), x.targetId ? `${t(x.targetType)} ${x.targetId}` : '', place,
      x.operatorId, t(x.authorizationState === 'Done' ? 'done' : 'rejected'), x.message, x.reason
    ];
  }

  /** 导出当前条件下的全部记录，不只是本页 */
  async export(): Promise<void> {
    this.exporting = true;
    try {
      const data = await firstValueFrom(this.read(0, this.exportLimit).pipe(timeout(60000)));
      const name = [this.i18n.translate(this.key + 'title'), this.date].filter(Boolean).join('_');
      await this.exporter.save(name, this.columns.map(c => this.i18n.translate(this.key + c)),
        data.items.map(x => this.cells(x)), data.total > data.items.length);
    } catch {
      this.error = this.key + 'failed';
    } finally {
      this.exporting = false;
      this.change.markForCheck();
    }
  }
}
