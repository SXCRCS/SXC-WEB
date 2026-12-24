import { ChangeDetectionStrategy, ChangeDetectorRef, Component, inject, OnDestroy, OnInit } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { FormsModule } from '@angular/forms';
import { TranslatePipe } from '@ngx-translate/core';
import { finalize, firstValueFrom, Subscription, timeout } from 'rxjs';
import { NzInputModule } from 'ng-zorro-antd/input';
import { NzSelectModule } from 'ng-zorro-antd/select';
import { DateFieldComponent } from '@app/shared/components/date/date-field.component';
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
import { RMS_TASK_KIND_LABELS, TASK_WAIT_KEY, parseTaskWait, rmsTaskKindLabel } from '../task-center/models/status-meta';
import {
  addDaysToDateKey,
  buildCompletionRateReport,
  buildVehicleShareReport,
  calcWallDurationSeconds,
  CompletionPeriod,
  CompletionRateReport,
  DONUT_RADIUS,
  formatTaskDuration,
  formatWallTime,
  resolveRange,
  RmsTaskHisRow,
  VehicleSharePeriod,
  VehicleShareReport
} from './rms-task-history.metrics';

interface RmsTaskHisPage {
  items: RmsTaskHisRow[];
  total: number;
}

type DatePreset = 'today' | 'last7' | 'month' | 'year' | 'all';

/** 四向车工单记录：统计图表（车辆任务比例 + 自动完成率）+ 多条件筛选 + 明细（已取消标红、结束时间紧随开始时间、显示执行时长） */
@Component({
  selector: 'app-rms-task-history',
  standalone: true,
  imports: [TranslatePipe, NzButtonModule, NzIconModule, NzInputModule, NzSelectModule, NzTooltipModule, DateFieldComponent, DateRangeComponent, FormsModule, NzPaginationModule, ActionButtonComponent, RollNumberComponent, SegmentComponent, SegmentItemDirective],
  templateUrl: './rms-task-history.component.html',
  styleUrls: ['./rms-task-history.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class RmsTaskHistoryComponent implements OnInit, OnDestroy {
  private http = inject(HttpClient);
  private change = inject(ChangeDetectorRef);
  private i18n = inject(I18nService);
  private exporter = inject(ExportService);
  private listReq?: Subscription;
  private shareReq?: Subscription;
  private rateReq?: Subscription;
  private readonly rangeCache = new Map<string, { at: number; data: RmsTaskHisPage }>();
  private readonly exportLimit = 20000;
  private readonly cacheTtlMs = 20_000;

  readonly key = 'rmsTaskHistory.';
  showAnalytics = true;
  readonly common = 'alarmAnalysis.';
  readonly donutRadius = DONUT_RADIUS;
  readonly pageSizes = [20, 50, 100];
  readonly sharePeriods: VehicleSharePeriod[] = ['day', 'week', 'year'];
  readonly ratePeriods: CompletionPeriod[] = ['day', 'month', 'year'];
  readonly presets: DatePreset[] = ['today', 'last7', 'month', 'year', 'all'];
  // 结束时间紧跟开始时间之后，后接执行时长
  readonly columns = [
    'status', 'taskNo', 'relativeTaskNo', 'taskKind', 'taskLevel', 'rmsNo', 'palletBarcode',
    'startCell', 'endCell', 'createTime', 'startTime', 'endTime', 'duration', 'remark', 'jobId'
  ];
  readonly kinds = Object.entries(RMS_TASK_KIND_LABELS).map(([value, label]) => ({ value, label }));

  todayKey = '';

  // 统计卡 1：每台车任务比例
  sharePeriod: VehicleSharePeriod = 'week';
  shareAnchor = '';
  shareView: 'donut' | 'bar' = 'donut';
  shareLoading = false;
  shareError = '';
  shareReport?: VehicleShareReport;
  hoveredSliceKey: string | null = null;

  // 统计卡 2：自动完成率
  ratePeriod: CompletionPeriod = 'month';
  rateAnchor = '';
  rateLoading = false;
  rateError = '';
  rateReport?: CompletionRateReport;
  rateCursor = 0;

  // 多条件筛选状态
  activePreset: DatePreset | '' = 'last7';
  dateFrom = '';
  dateTo = '';
  barcode = '';
  taskNo = '';
  relativeTaskNo = '';
  rmsNo = '';
  kind = '';
  statusFilter = '';
  startCell = '';
  endCell = '';
  jobId = '';
  showMoreFilters = false;

  // 明细表格状态
  pageSize = 20;
  page = 1;
  total = 0;
  rows: RmsTaskHisRow[] = [];
  private clientRows: RmsTaskHisRow[] | null = null;
  clientTruncated = false;
  cancelledInPage = 0;
  loading = false;
  error = '';

  ngOnInit(): void {
    this.todayKey = localAlarmTime(new Date()).slice(0, 10);
    this.shareAnchor = this.todayKey;
    this.rateAnchor = this.todayKey;
    this.applyPreset('last7', false);
    this.loadAll();
  }

  ngOnDestroy(): void {
    this.listReq?.unsubscribe();
    this.shareReq?.unsubscribe();
    this.rateReq?.unsubscribe();
  }

  get pages(): number {
    return Math.max(1, Math.ceil(this.total / this.pageSize));
  }

  get hasClientFilters(): boolean {
    return !!(this.statusFilter || this.startCell.trim() || this.endCell.trim() || this.jobId.trim());
  }

  get shareRangeInfo() {
    return resolveRange(this.sharePeriod, this.shareAnchor || this.todayKey, this.todayKey);
  }

  get rateRangeInfo() {
    return resolveRange(this.ratePeriod, this.rateAnchor || this.todayKey, this.todayKey);
  }

  get hoveredSlice() {
    if (!this.hoveredSliceKey || !this.shareReport) return null;
    return this.shareReport.slices.find(s => s.key === this.hoveredSliceKey) ?? null;
  }

  get activeRateBucket() {
    if (!this.rateReport?.buckets.length) return null;
    const idx = Math.min(this.rateReport.buckets.length - 1, Math.max(0, this.rateCursor));
    return this.rateReport.buckets[idx];
  }

  get activeFilterChips(): { id: string; label: string }[] {
    const t = (k: string) => this.i18n.translate(this.key + k);
    const chips: { id: string; label: string }[] = [];
    if (this.barcode.trim()) chips.push({ id: 'barcode', label: `${t('palletBarcode')}: ${this.barcode.trim()}` });
    if (this.taskNo.trim()) chips.push({ id: 'taskNo', label: `${t('taskNo')}: ${this.taskNo.trim()}` });
    if (this.relativeTaskNo.trim()) chips.push({ id: 'relativeTaskNo', label: `${t('relativeTaskNo')}: ${this.relativeTaskNo.trim()}` });
    if (this.rmsNo.trim()) chips.push({ id: 'rmsNo', label: `${t('rmsNo')}: ${this.rmsNo.trim()}` });
    if (this.kind) chips.push({ id: 'kind', label: `${t('taskKind')}: ${rmsTaskKindLabel(Number(this.kind))}` });
    if (this.statusFilter) {
      const st = this.statusFilter === '900' ? t('cancelled') : this.statusFilter === '901' ? t('manualCompleted') : t('completed');
      chips.push({ id: 'statusFilter', label: `${t('status')}: ${st}` });
    }
    if (this.startCell.trim()) chips.push({ id: 'startCell', label: `${t('startCell')}: ${this.startCell.trim()}` });
    if (this.endCell.trim()) chips.push({ id: 'endCell', label: `${t('endCell')}: ${this.endCell.trim()}` });
    if (this.jobId.trim()) chips.push({ id: 'jobId', label: `${t('jobId')}: ${this.jobId.trim()}` });
    return chips;
  }

  async loadAll(invalidateCache = false): Promise<ActionResult> {
    if (invalidateCache) this.rangeCache.clear();
    const results = await Promise.all([
      this.loadShare(this.sharePeriod, this.shareAnchor, invalidateCache),
      this.loadRate(this.ratePeriod, this.rateAnchor, invalidateCache),
      this.load(1)
    ]);
    return results.includes('failed') ? 'failed' : results.includes('cancelled') ? 'cancelled' : 'done';
  }

  applyPreset(preset: DatePreset, reload = true): void {
    this.activePreset = preset;
    if (preset === 'all') {
      this.dateFrom = '';
      this.dateTo = '';
    } else if (preset === 'today') {
      this.dateFrom = this.todayKey;
      this.dateTo = this.todayKey;
    } else if (preset === 'last7') {
      this.dateFrom = addDaysToDateKey(this.todayKey, -6);
      this.dateTo = this.todayKey;
    } else if (preset === 'month') {
      const r = resolveRange('month', this.todayKey, this.todayKey);
      this.dateFrom = r.fromDate;
      this.dateTo = r.toDate;
    } else {
      const r = resolveRange('year', this.todayKey, this.todayKey);
      this.dateFrom = r.fromDate;
      this.dateTo = r.toDate;
    }
    if (reload) this.load(1);
  }

  onDateRangeChange(): void {
    this.activePreset = '';
    if (this.dateFrom && this.dateTo && this.dateFrom > this.dateTo) {
      const tmp = this.dateFrom;
      this.dateFrom = this.dateTo;
      this.dateTo = tmp;
    }
    this.load(1);
  }

  resetFilters(): void {
    this.barcode = '';
    this.taskNo = '';
    this.relativeTaskNo = '';
    this.rmsNo = '';
    this.kind = '';
    this.statusFilter = '';
    this.startCell = '';
    this.endCell = '';
    this.jobId = '';
    this.applyPreset('last7', true);
  }

  clearChip(id: string): void {
    switch (id) {
      case 'barcode': this.barcode = ''; break;
      case 'taskNo': this.taskNo = ''; break;
      case 'relativeTaskNo': this.relativeTaskNo = ''; break;
      case 'rmsNo': this.rmsNo = ''; break;
      case 'kind': this.kind = ''; break;
      case 'statusFilter': this.statusFilter = ''; break;
      case 'startCell': this.startCell = ''; break;
      case 'endCell': this.endCell = ''; break;
      case 'jobId': this.jobId = ''; break;
    }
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

  /** 点击饼图或图例车辆联动下方表格筛选车号 */
  pickVehicleFromShare(rmsNo: number): void {
    if (rmsNo <= 0) return;
    this.rmsNo = this.rmsNo === String(rmsNo) ? '' : String(rmsNo);
    this.load(1);
  }

  loadShare(period = this.sharePeriod, anchor = this.shareAnchor, force = false): Promise<ActionResult> {
    this.shareReq?.unsubscribe();
    this.sharePeriod = period;
    this.shareAnchor = anchor || this.todayKey;
    const range = resolveRange(this.sharePeriod, this.shareAnchor, this.todayKey);
    this.shareError = '';
    this.hoveredSliceKey = null;

    const cached = !force ? this.readCache(range.endTimeFrom, range.endTimeTo) : null;
    if (cached) {
      this.shareReport = buildVehicleShareReport(
        cached.items, cached.total, this.sharePeriod, this.shareAnchor, this.todayKey,
        this.i18n.translate(this.key + 'unassigned')
      );
      this.shareLoading = false;
      this.change.markForCheck();
      return Promise.resolve('done');
    }

    this.shareLoading = true;
    return new Promise(resolve => {
      let result: ActionResult = 'cancelled';
      this.shareReq = this.http.get<RmsTaskHisPage>(webApis['default'] + '/api/rmstaskhis', {
        params: {
          sort: '~endTime',
          offset: '0',
          limit: String(this.exportLimit),
          endTimeFrom: range.endTimeFrom,
          endTimeTo: range.endTimeTo
        }
      }).pipe(
        timeout(25000),
        finalize(() => {
          this.shareLoading = false;
          this.change.markForCheck();
          resolve(result);
        })
      ).subscribe({
        next: data => {
          if (!Array.isArray(data?.items)) {
            this.shareError = this.key + 'failed';
            result = 'failed';
            return;
          }
          this.writeCache(range.endTimeFrom, range.endTimeTo, data);
          this.shareReport = buildVehicleShareReport(
            data.items, data.total, this.sharePeriod, this.shareAnchor, this.todayKey,
            this.i18n.translate(this.key + 'unassigned')
          );
          result = 'done';
        },
        error: () => {
          result = 'failed';
          this.shareError = this.key + 'failed';
        }
      });
    });
  }

  loadRate(period = this.ratePeriod, anchor = this.rateAnchor, force = false): Promise<ActionResult> {
    this.rateReq?.unsubscribe();
    this.ratePeriod = period;
    this.rateAnchor = anchor || this.todayKey;
    const range = resolveRange(this.ratePeriod, this.rateAnchor, this.todayKey);
    this.rateError = '';

    const cached = !force ? this.readCache(range.endTimeFrom, range.endTimeTo) : null;
    if (cached) {
      this.rateReport = buildCompletionRateReport(cached.items, cached.total, this.ratePeriod, this.rateAnchor, this.todayKey);
      this.rateCursor = this.rateReport.activeIndex;
      this.rateLoading = false;
      this.change.markForCheck();
      return Promise.resolve('done');
    }

    this.rateLoading = true;
    return new Promise(resolve => {
      let result: ActionResult = 'cancelled';
      this.rateReq = this.http.get<RmsTaskHisPage>(webApis['default'] + '/api/rmstaskhis', {
        params: {
          sort: '~endTime',
          offset: '0',
          limit: String(this.exportLimit),
          endTimeFrom: range.endTimeFrom,
          endTimeTo: range.endTimeTo
        }
      }).pipe(
        timeout(25000),
        finalize(() => {
          this.rateLoading = false;
          this.change.markForCheck();
          resolve(result);
        })
      ).subscribe({
        next: data => {
          if (!Array.isArray(data?.items)) {
            this.rateError = this.key + 'failed';
            result = 'failed';
            return;
          }
          this.writeCache(range.endTimeFrom, range.endTimeTo, data);
          this.rateReport = buildCompletionRateReport(data.items, data.total, this.ratePeriod, this.rateAnchor, this.todayKey);
          this.rateCursor = this.rateReport.activeIndex;
          result = 'done';
        },
        error: () => {
          result = 'failed';
          this.rateError = this.key + 'failed';
        }
      });
    });
  }

  inspectRate(event: PointerEvent): void {
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
    if (!this.rateReport?.buckets.length || rect.width <= 0) return;
    const count = this.rateReport.buckets.length;
    this.rateCursor = Math.min(count - 1, Math.max(0, Math.round(((event.clientX - rect.left) / rect.width) * (count - 1))));
  }

  moveRateCursor(event: KeyboardEvent): void {
    if (!this.rateReport?.buckets.length || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const last = this.rateReport.buckets.length - 1;
    this.rateCursor = event.key === 'Home' ? 0
      : event.key === 'End' ? last
        : Math.min(last, Math.max(0, this.rateCursor + (event.key === 'ArrowLeft' ? -1 : 1)));
  }

  private readCache(from: string, to: string): RmsTaskHisPage | null {
    const hit = this.rangeCache.get(`${from}|${to}`);
    return hit && Date.now() - hit.at < this.cacheTtlMs ? hit.data : null;
  }

  private writeCache(from: string, to: string, data: RmsTaskHisPage): void {
    this.rangeCache.set(`${from}|${to}`, { at: Date.now(), data });
  }

  private read(offset: number, limit: number) {
    const params: Record<string, string> = { sort: '~endTime', offset: String(offset), limit: String(limit) };
    if (this.dateFrom) params['endTimeFrom'] = `${this.dateFrom}T00:00:00`;
    if (this.dateTo) params['endTimeTo'] = `${addDaysToDateKey(this.dateTo, 1)}T00:00:00`;
    const digits = (v: string) => /^\d+$/.test(v.trim()) ? v.trim() : '';
    if (this.barcode.trim()) params['barcode'] = this.barcode.trim();
    if (digits(this.taskNo)) params['taskNo'] = digits(this.taskNo);
    if (digits(this.relativeTaskNo)) params['relativeTaskNo'] = digits(this.relativeTaskNo);
    if (digits(this.rmsNo)) params['rmsNo'] = digits(this.rmsNo);
    if (this.kind) params['kind'] = this.kind;
    return this.http.get<RmsTaskHisPage>(webApis['default'] + '/api/rmstaskhis', { params });
  }

  private applyClientFilters(items: RmsTaskHisRow[]): RmsTaskHisRow[] {
    const status = this.statusFilter;
    const startQ = this.startCell.trim().toLowerCase();
    const endQ = this.endCell.trim().toLowerCase();
    const jobQ = this.jobId.trim().toLowerCase();
    return items.filter(x => {
      if (status && String(x.status) !== status) return false;
      if (startQ && !(x.startCell ?? '').toLowerCase().includes(startQ)) return false;
      if (endQ && !(x.endCell ?? '').toLowerCase().includes(endQ)) return false;
      if (jobQ && !(x.jobId ?? '').toLowerCase().includes(jobQ)) return false;
      return true;
    });
  }

  private sliceClientRows(): void {
    if (!this.clientRows) return;
    const start = (this.page - 1) * this.pageSize;
    this.rows = this.clientRows.slice(start, start + this.pageSize);
    this.cancelledInPage = this.rows.filter(r => r.status === 900).length;
  }

  load(page = 1): Promise<ActionResult> {
    // 若已拉取客户端全量缓冲且只是翻页，直接切片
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
            this.cancelledInPage = this.rows.filter(r => r.status === 900).length;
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

  timeText(value: string | null): string {
    return formatWallTime(value);
  }

  statusLabel(status: number): string {
    return this.i18n.translate(this.key + (status === 900 ? 'cancelled' : status === 901 ? 'manualCompleted' : 'completed'));
  }

  statusTone(status: number): 'red' | 'orange' | 'green' {
    return status === 900 ? 'red' : status === 901 ? 'orange' : 'green';
  }

  kindLabel(kind: number): string {
    return rmsTaskKindLabel(kind) ?? '—';
  }

  durationSeconds(x: RmsTaskHisRow): number | null {
    return calcWallDurationSeconds(x.startTime, x.endTime);
  }

  durationText(x: RmsTaskHisRow): string {
    return formatTaskDuration(this.durationSeconds(x));
  }

  remarkText(text: string | null): string {
    const wait = parseTaskWait(text);
    return wait ? this.i18n.translate(TASK_WAIT_KEY + wait.code, wait) : (text || '');
  }

  private exportCells(x: RmsTaskHisRow): unknown[] {
    return [
      this.statusLabel(x.status),
      x.taskNo,
      x.relativeTaskNo > 0 ? x.relativeTaskNo : '',
      this.kindLabel(x.taskKind),
      x.taskLevel,
      x.rmsNo > 0 ? x.rmsNo : '',
      x.palletBarcode,
      x.startCell,
      x.endCell,
      this.timeText(x.createTime),
      this.timeText(x.startTime),
      this.timeText(x.endTime),
      this.durationText(x),
      this.remarkText(x.remark),
      x.jobId
    ];
  }

  /** 导出当前筛选条件下的全部记录（含结束时间在开始时间后与执行时长列） */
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
