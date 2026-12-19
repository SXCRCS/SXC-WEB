import { DestroyRef, Injectable, NgZone, computed, inject, signal } from '@angular/core';
import { ExportService } from '@app/core/services/export.service';
import { I18nService } from '@app/core/services/i18n.service';
import { RouterService } from '@app/core/services/router.service';
import { ToastService } from '@app/core/services/toast.service';
import { AttentionLink } from '../../attention/attention-link';
import { BusinessOrderApi } from '../api/business-order.api';
import { KernelTaskApi } from '../api/kernel-task.api';
import { attachBusinessFlows, businessControlIds, normalizeBusinessOrders } from '../api/normalizers';
import { formatClockTime } from '../models/duration.util';
import { problem } from '../models/flow.model';
import { historySheet } from '../models/history-export';
import type { BusinessOrderItem } from '../models/task-center.models';

/** 分页选项；flows/business?controlIds= 一次最多 100 个单号，页大小不得超过 100。 */
export const BUSINESS_PAGE_SIZES = [10, 25, 50, 100];
const MAX_PAGE_SIZE = 100;
const KEYWORD_DEBOUNCE_MS = 300;

@Injectable()
export class BusinessOrderStore {
  private readonly destroyRef = inject(DestroyRef);
  private readonly orderApi = inject(BusinessOrderApi);
  private readonly kernelApi = inject(KernelTaskApi);
  private readonly attentionLink = inject(AttentionLink);
  private readonly routerService = inject(RouterService);
  private readonly toast = inject(ToastService);
  private readonly i18n = inject(I18nService);
  private readonly exporter = inject(ExportService);
  private readonly zone = inject(NgZone);

  private alive = true;
  private reqSeq = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private keywordTimer: ReturnType<typeof setTimeout> | null = null;

  readonly pageIndex = signal(1);
  readonly pageSize = signal(25);
  readonly total = signal(0);
  readonly statusFilter = signal('');
  readonly typeFilter = signal('');
  readonly keyword = signal('');

  readonly orders = signal<BusinessOrderItem[]>([]);
  readonly selectedControlId = signal<string | null>(null);
  readonly loading = signal(true);
  readonly refreshing = signal(false);
  readonly loadError = signal('');
  /** 本页控制单的流程留痕读取失败原因；为空表示读取成功或本页无单据。 */
  readonly traceError = signal('');
  readonly lastSyncedAt = signal('--');
  readonly exporting = signal('');

  readonly selectedOrder = computed(() => {
    const id = this.selectedControlId();
    if (!id) return null;
    return this.orders().find(o => o.controlId === id) ?? null;
  });

  readonly kpis = computed(() => {
    const list = this.orders();
    return {
      total: this.total(),
      activeCount: list.filter(o => ['7', '10', '11', '12'].includes(o.status)).length,
      pendingCount: list.filter(o => o.status === '0').length,
      doneCount: list.filter(o => o.status === '999').length,
      errorCount: list.filter(o => !!o.errorText || o.flow?.steps.some(s => s.state === 'Error')).length
    };
  });

  constructor() {
    this.attentionLink.bind(['control'], this.destroyRef, target => {
      this.keyword.set(target.id);
      this.selectedControlId.set(target.id);
      this.pageIndex.set(1);
      void this.refresh(false);
    });

    const onVis = () => {
      if (!document.hidden && this.alive) void this.refresh(false);
    };
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVis);
    }

    this.destroyRef.onDestroy(() => {
      this.alive = false;
      this.reqSeq++;
      if (this.timer) clearTimeout(this.timer);
      if (this.keywordTimer) clearTimeout(this.keywordTimer);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVis);
      }
    });

    void this.refresh(true);
  }

  selectOrder(order: BusinessOrderItem | null): void {
    this.selectedControlId.set(order?.controlId ?? null);
  }

  setFilters(patch: { status?: string; type?: string; keyword?: string; pageIndex?: number; pageSize?: number }): void {
    if (patch.status !== undefined) this.statusFilter.set(patch.status);
    if (patch.type !== undefined) this.typeFilter.set(patch.type);
    if (patch.keyword !== undefined) this.keyword.set(patch.keyword);
    if (patch.pageIndex !== undefined) this.pageIndex.set(patch.pageIndex);
    else if (patch.status !== undefined || patch.type !== undefined || patch.keyword !== undefined) this.pageIndex.set(1);
    if (patch.pageSize !== undefined) this.pageSize.set(Math.min(MAX_PAGE_SIZE, Math.max(1, patch.pageSize)));
    const keywordOnly = Object.keys(patch).every(k => k === 'keyword');
    if (keywordOnly) this.refreshAfterTyping();
    else void this.refresh(false);
  }

  /** 关键字输入防抖：停止输入约 300ms 后再查询。 */
  private refreshAfterTyping(): void {
    if (this.keywordTimer) clearTimeout(this.keywordTimer);
    this.keywordTimer = this.zone.runOutsideAngular(() => setTimeout(() => {
      this.keywordTimer = null;
      void this.refresh(false);
    }, KEYWORD_DEBOUNCE_MS));
  }

  async refresh(initial = false): Promise<void> {
    if (!this.alive) return;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    if (this.keywordTimer) {
      clearTimeout(this.keywordTimer);
      this.keywordTimer = null;
    }
    const seq = ++this.reqSeq;
    if (initial) this.loading.set(true);
    else this.refreshing.set(true);

    const kw = this.keyword().trim();
    const isNumericId = /^\d+$/.test(kw);

    try {
      let controlRaw: unknown;
      try {
        controlRaw = await this.orderApi.list({
          offset: (this.pageIndex() - 1) * this.pageSize(),
          limit: this.pageSize(),
          status: this.statusFilter() || undefined,
          type: this.typeFilter() || undefined,
          controlID: isNumericId ? kw : undefined,
          barcode: kw && !isNumericId ? kw : undefined
        });
      } catch (err) {
        // 列表失败时保留上一页数据（含其留痕），留痕提示一并清掉，由 loadError 统一说明。
        if (this.alive && seq === this.reqSeq) {
          this.loadError.set(problem(err, false));
          this.traceError.set('');
        }
        return;
      }
      if (!this.alive || seq !== this.reqSeq) return;

      // 留痕只按本页控制单号读取；本页为空则不请求。
      const normalized = normalizeBusinessOrders(controlRaw);
      const controlIds = businessControlIds(normalized.items);
      let items = normalized.items;
      let traceError = '';
      if (controlIds.length) {
        try {
          const snapshot = await this.kernelApi.fetchBusinessFlows(controlIds);
          items = attachBusinessFlows(items, snapshot.items);
        } catch (err) {
          // 留痕失败时按 controlId 沿用上一次读到的留痕，并提示失败原因。
          traceError = problem(err, false);
          items = attachBusinessFlows(items, this.orders().flatMap(o => (o.flow ? [o.flow] : [])));
        }
        if (!this.alive || seq !== this.reqSeq) return;
      }

      this.traceError.set(traceError);
      this.loadError.set('');
      this.total.set(normalized.total);
      this.orders.set(items);

      if (this.selectedControlId() && !items.some(o => o.controlId === this.selectedControlId())) {
        this.selectedControlId.set(items[0]?.controlId ?? null);
      } else if (!this.selectedControlId() && items.length) {
        this.selectedControlId.set(items[0].controlId);
      }
      this.lastSyncedAt.set(formatClockTime(new Date().toISOString()));
    } finally {
      if (this.alive && seq === this.reqSeq) {
        this.loading.set(false);
        this.refreshing.set(false);
        this.scheduleNext();
      }
    }
  }

  async exportHistory(from: string, to: string): Promise<void> {
    if (this.exporting()) return;
    this.exporting.set('control');
    try {
      const t = (key: string) => this.i18n.translate(key);
      const batch = await this.orderApi.history(from, to);
      const sheet = historySheet('control', batch.items, t);
      await this.exporter.save(`${t('routes.device.kernelFlow.history.control')}_${from}_${to}`, sheet.headers, sheet.rows, batch.truncated);
    } catch (err) {
      this.exporter.fail(err);
    } finally {
      this.exporting.set('');
    }
  }

  async createOrder(device: string, barcode: string): Promise<boolean> {
    try {
      const res = await this.orderApi.create(device, barcode);
      if (res !== undefined) {
        this.toast.show('业务控制单已下发');
        this.pageIndex.set(1);
        await this.refresh(false);
        return true;
      }
      return false;
    } catch {
      return false;
    }
  }

  /** 调度台按 jobId 匹配行；业务留痕尚未拆出内核作业时按控制单号作为关键字过滤。 */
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

  private scheduleNext(): void {
    if (!this.alive || this.timer) return;
    // 轮询定时器放在 zone 外，回调只更新 signal，不触发整页变更检测。
    this.timer = this.zone.runOutsideAngular(() => setTimeout(() => {
      this.timer = null;
      if (!this.alive) return;
      if (typeof document !== 'undefined' && document.hidden) {
        this.scheduleNext();
        return;
      }
      void this.refresh(false);
    }, 6000));
  }
}
