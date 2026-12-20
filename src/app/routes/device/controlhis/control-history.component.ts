import { ChangeDetectionStrategy, ChangeDetectorRef, Component, inject, OnDestroy, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterService } from '@app/core/services/router.service';
import { TranslatePipe } from '@ngx-translate/core';
import { ExportService } from '@app/core/services/export.service';
import { I18nService } from '@app/core/services/i18n.service';
import { NzAlertModule } from 'ng-zorro-antd/alert';
import { NzEmptyModule } from 'ng-zorro-antd/empty';
import { NzIconModule } from 'ng-zorro-antd/icon';
import { NzInputModule } from 'ng-zorro-antd/input';
import { NzPaginationModule } from 'ng-zorro-antd/pagination';
import { NzSelectModule } from 'ng-zorro-antd/select';
import { NzTableModule } from 'ng-zorro-antd/table';
import { localAlarmTime } from '../alarms/alarm-record-metrics';
import { AttentionLink } from '../attention/attention-link';
import { BusinessOrderApi } from '../task-center/api/business-order.api';
import { KernelTaskApi } from '../task-center/api/kernel-task.api';
import { attachBusinessFlows, businessControlIds, normalizeBusinessHistory } from '../task-center/api/normalizers';
import type { HistoryBatch } from '../task-center/models/history-export';
import { historySheet } from '../task-center/models/history-export';
import {
  displaySteps,
  localStamp,
  originLabels,
  problem,
  stamp,
  stepClock,
  stepDuration,
  stepLabels
} from '../task-center/models/flow.model';
import type { Flow } from '../task-center/models/flow.model';
import { businessStatusMeta, businessTypeMeta } from '../task-center/models/status-meta';
import type { BusinessOrderItem } from '../task-center/models/task-center.models';
import { SmartActionBtnComponent } from '../task-center/ui/controls/smart-action-btn.component';

/**
 * 历史任务记录：已完成 / 已取消的任务单（IO_CONTROL_HIS）。
 * 列表与右侧留痕详情复用业务单据页的展示口径；留痕按当前页控制单号读取。
 */
@Component({
  selector: 'app-control-history',
  standalone: true,
  imports: [
    FormsModule,
    TranslatePipe,
    NzAlertModule,
    NzEmptyModule,
    NzIconModule,
    NzInputModule,
    NzPaginationModule,
    NzSelectModule,
    NzTableModule,
    SmartActionBtnComponent
  ],
  templateUrl: './control-history.component.html',
  styleUrls: ['../task-center/pages/business-orders.page.scss', './control-history.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class ControlHistoryComponent implements OnInit, OnDestroy {
  private api = inject(BusinessOrderApi);
  private kernelApi = inject(KernelTaskApi);
  private attentionLink = inject(AttentionLink);
  private routerService = inject(RouterService);
  private change = inject(ChangeDetectorRef);
  private i18n = inject(I18nService);
  private exporter = inject(ExportService);
  private sequence = 0;
  private flowSeq = 0;
  private filterTimer: ReturnType<typeof setTimeout> | null = null;
  private items: HistoryBatch['items'] = [];
  private filteredRaw: HistoryBatch['items'] = [];
  private filteredOrders: BusinessOrderItem[] = [];
  private readonly flowCache = new Map<string, Flow | null>();

  readonly key = 'controlHistory.';
  readonly range = 'routes.device.kernelFlow.history.';
  readonly pageSize = 20;
  readonly types = ['1', '2', '3', '4', '5'].map(value => ({ value, label: businessTypeMeta(value).label }));
  readonly statuses = [{ value: '999', label: '已完成' }, { value: '900', label: businessStatusMeta('900').label }];
  readonly originLabels = originLabels;
  readonly stepLabels = stepLabels;
  readonly stepTime = stepClock;
  readonly stepDur = stepDuration;

  from = '';
  to = '';
  keyword = '';
  type = '';
  status = '';
  page = 1;
  selectedControlId: string | null = null;
  loaded = 0;
  truncated = false;
  loading = false;
  exporting = false;
  error = '';
  traceError = '';
  traceLoading = false;

  ngOnInit(): void { this.today(); }
  ngOnDestroy(): void {
    this.sequence++;
    this.flowSeq++;
    this.clearFilterTimer();
  }

  get count(): number { return this.filteredOrders.length; }
  get pageRows(): BusinessOrderItem[] {
    const start = (this.page - 1) * this.pageSize;
    return this.filteredOrders.slice(start, start + this.pageSize);
  }
  /** 当前页订单挂上已缓存的流程留痕；留痕异步返回后由 markForCheck 触发刷新。 */
  get pageOrders(): BusinessOrderItem[] {
    const rows = this.pageRows;
    if (!rows.length) return rows;
    const flows = [...this.flowCache.values()].filter((f): f is Flow => !!f);
    return flows.length ? attachBusinessFlows(rows, flows) : rows;
  }
  get selectedOrder(): BusinessOrderItem | null {
    if (!this.selectedControlId) return null;
    return this.pageOrders.find(o => o.controlId === this.selectedControlId) ?? null;
  }

  today(): void {
    this.from = this.to = localAlarmTime(new Date()).slice(0, 10);
    void this.load();
  }

  async load(): Promise<void> {
    const sequence = ++this.sequence;
    this.flowSeq++;
    this.clearFilterTimer();
    this.error = '';
    this.traceError = '';
    this.traceLoading = false;
    this.items = [];
    this.filteredRaw = [];
    this.filteredOrders = [];
    this.flowCache.clear();
    this.selectedControlId = null;
    this.loaded = 0;
    this.truncated = false;
    const days = (Date.parse(this.to) - Date.parse(this.from)) / 86400000;
    if (!(days >= 0 && days < 366)) {
      this.loading = false;
      this.error = this.range + 'rangeInvalid';
      this.change.markForCheck();
      return;
    }
    this.loading = true;
    this.change.markForCheck();
    try {
      const batch = await this.api.history(this.from, this.to);
      if (sequence !== this.sequence) return;
      this.items = batch.items;
      this.truncated = batch.truncated;
      this.loaded = this.items.length;
      this.applyFilters();
    } catch {
      if (sequence === this.sequence) this.error = this.key + 'failed';
    } finally {
      if (sequence === this.sequence) {
        this.loading = false;
        this.change.markForCheck();
      }
    }
  }

  setStatus(value: string | null): void {
    this.status = value ?? '';
    this.applyFilters();
  }

  setType(value: string | null): void {
    this.type = value ?? '';
    this.applyFilters();
  }

  onKeyword(value: string): void {
    this.keyword = value;
    this.clearFilterTimer();
    this.filterTimer = setTimeout(() => {
      this.filterTimer = null;
      this.applyFilters();
    }, 300);
  }

  applyFilters(): void {
    this.clearFilterTimer();
    const word = this.keyword.trim().toLowerCase();
    const rows = this.items.filter(x =>
      (!this.type || String(x['type']) === this.type) &&
      (!this.status || String(x['status']) === this.status) &&
      (!word || [x['barcode'], x['controlId'], x['manageId']].some(v => String(v ?? '').toLowerCase().includes(word))));
    this.filteredRaw = rows;
    this.filteredOrders = normalizeBusinessHistory(rows);
    this.page = 1;
    this.selectedControlId = this.pageRows[0]?.controlId ?? null;
    this.loaded = this.items.length;
    this.change.markForCheck();
    void this.loadPageFlows();
  }

  changePage(page: number): void {
    const max = Math.max(1, Math.ceil(this.count / this.pageSize));
    this.page = Math.min(max, Math.max(1, page));
    this.selectedControlId = this.pageRows[0]?.controlId ?? null;
    this.change.markForCheck();
    void this.loadPageFlows();
  }

  selectOrder(order: BusinessOrderItem): void {
    this.selectedControlId = order.controlId;
  }

  traceSteps(order: BusinessOrderItem) {
    return order.flow ? displaySteps(order.flow) : [];
  }

  rowClass(row: BusinessOrderItem): string {
    const selected = this.selectedControlId === row.controlId ? ' row-selected' : '';
    return `row-tone-${row.statusTone}${selected}`;
  }

  fullTime(value: string | null): string {
    if (!value) return '--';
    return /(Z|[+-]\d\d:\d\d)$/.test(value) ? stamp(value, true) : localStamp(value, true)?.slice(0, 19) ?? '--';
  }

  jumpToShuttle(order: BusinessOrderItem): void {
    const jobId = order.flow?.jobId;
    if (jobId && this.attentionLink.allowed('flow')) {
      void this.attentionLink.go({ kind: 'flow', source: 'business', id: jobId });
      return;
    }
    if (this.attentionLink.allowed('rmstask')) {
      void this.attentionLink.go({ kind: 'rmstask', id: order.controlId });
      return;
    }
    void this.routerService.navigate('/device/vtask');
  }

  jumpToEquipment(controlId: string): void {
    if (this.attentionLink.allowed('instruction')) {
      void this.attentionLink.go({ kind: 'instruction', id: controlId });
      return;
    }
    void this.routerService.navigate('/device/instruction');
  }

  /** 导出当前条件下的全部记录，不只是本页。 */
  async export(): Promise<void> {
    if (!this.filteredRaw.length) return;
    this.exporting = true;
    this.change.markForCheck();
    try {
      const sheet = historySheet('control', this.filteredRaw, key => this.i18n.translate(key));
      await this.exporter.save(`${this.i18n.translate(this.key + 'title')}_${this.from}_${this.to}`,
        sheet.headers, sheet.rows, this.truncated);
    } catch (e) {
      this.exporter.fail(e);
    } finally {
      this.exporting = false;
      this.change.markForCheck();
    }
  }

  private clearFilterTimer(): void {
    if (this.filterTimer) {
      clearTimeout(this.filterTimer);
      this.filterTimer = null;
    }
  }

  /** 只给当前页的单号取留痕：历史数据一次可能有很多条，不能整批请求。 */
  private async loadPageFlows(): Promise<void> {
    const seq = ++this.flowSeq;
    const ids = businessControlIds(this.pageRows);
    if (!ids.length) {
      this.traceError = '';
      this.traceLoading = false;
      this.change.markForCheck();
      return;
    }
    const missing = ids.filter(id => !this.flowCache.has(String(id)));
    if (!missing.length) {
      this.traceError = '';
      this.traceLoading = false;
      this.change.markForCheck();
      return;
    }
    this.traceLoading = true;
    this.change.markForCheck();
    try {
      const snapshot = await this.kernelApi.fetchBusinessFlows(missing);
      if (seq !== this.flowSeq) return;
      const returned = new Set<string>();
      for (const flow of snapshot.items) {
        const id = String(flow.controlId ?? '');
        if (!missing.some(n => String(n) === id)) continue;
        this.flowCache.set(id, flow);
        returned.add(id);
      }
      for (const id of missing) if (!returned.has(String(id))) this.flowCache.set(String(id), null);
      this.traceError = '';
      this.traceLoading = false;
      this.change.markForCheck();
    } catch (err) {
      if (seq !== this.flowSeq) return;
      this.traceError = problem(err, false);
      this.traceLoading = false;
      this.change.markForCheck();
    }
  }
}
