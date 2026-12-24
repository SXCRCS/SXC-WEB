import { DestroyRef, Injectable, NgZone, computed, inject, signal } from '@angular/core';
import { RouterService } from '@app/core/services/router.service';
import { ToastService } from '@app/core/services/toast.service';
import { ActionResult } from '@app/shared/components/action-button/action-button.component';
import { AttentionLink } from '../../attention/attention-link';
import { BusinessOrderApi } from '../api/business-order.api';
import { KernelTaskApi } from '../api/kernel-task.api';
import { MockWmsTaskApi } from '../api/mock-wms-task.api';
import { attachBusinessFlows, businessControlIds, normalizeBusinessOrders } from '../api/normalizers';
import { formatClockTime } from '../models/duration.util';
import { problem } from '../models/flow.model';
import type { MockWmsTaskDialogData } from '../models/mock-wms-task.model';
import { RouteTrackStore } from './route-track.store';
import type { FlowTask } from '../models/flow.model';
import type { BusinessOrderItem } from '../models/task-center.models';

/** 分页选项；flows/business?controlIds= 一次最多 100 个单号，页大小不得超过 100。 */
export const BUSINESS_PAGE_SIZES = [10, 25, 50, 100];
const MAX_PAGE_SIZE = 100;
const KEYWORD_DEBOUNCE_MS = 300;
const HISTORY_URL = '/device/controlhis';

@Injectable()
export class BusinessOrderStore {
  private readonly destroyRef = inject(DestroyRef);
  private readonly orderApi = inject(BusinessOrderApi);
  private readonly kernelApi = inject(KernelTaskApi);
  private readonly mockWmsApi = inject(MockWmsTaskApi);
  private readonly attentionLink = inject(AttentionLink);
  private readonly routerService = inject(RouterService);
  private readonly toast = inject(ToastService);
  private readonly zone = inject(NgZone);
  private readonly routeTrack = inject(RouteTrackStore);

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

  readonly selectedOrder = computed(() => {
    const id = this.selectedControlId();
    if (!id) return null;
    return this.orders().find(o => o.controlId === id) ?? null;
  });

  readonly historyAllowed = this.routerService.hasMenu(HISTORY_URL);
  readonly mockWmsEnabled = this.mockWmsApi.isEnabled();

  constructor() {
    this.attentionLink.bind(['control'], this.destroyRef, target => {
      this.statusFilter.set('');
      this.typeFilter.set('');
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

  /** 点一行展开，再点收起 */
  toggleOrder(order: BusinessOrderItem): void {
    this.selectedControlId.update(id => id === order.controlId ? null : order.controlId);
    this.showRoute();
  }

  /** 已完成、已取消的留痕里也可能带车号，但那台车早已在跑别的单，不取路线 */
  private showRoute(): void {
    const order = this.selectedOrder();
    const flow = order?.flow;
    void this.routeTrack.show(order ? {
      jobId: flow?.jobId ?? null,
      vehicle: flow?.completedAtLocal ? null : flow?.assignedVehicle ?? null,
      cells: [flow?.currentCell, flow?.source, flow?.destination, order.startCode, order.endCode]
    } : null);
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

  /** 手动刷新，结果显示在按钮上 */
  readonly reload = async (): Promise<ActionResult> => {
    await this.refresh(false);
    return this.loadError() ? 'failed' : 'done';
  };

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
        controlRaw = await this.orderApi.listOpen({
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

      if (!items.some(o => o.controlId === this.selectedControlId())) this.selectedControlId.set(null);
      this.showRoute();
      this.lastSyncedAt.set(formatClockTime(new Date().toISOString()));
    } finally {
      if (this.alive && seq === this.reqSeq) {
        this.loading.set(false);
        this.refreshing.set(false);
        this.scheduleNext();
      }
    }
  }

  buildMockWmsDialogData(): MockWmsTaskDialogData {
    return {
      defaultLayer: 1,
      defaultWhArea: this.mockWmsApi.defaultWhArea(),
      loadLayer: layer => this.mockWmsApi.loadLayer(layer),
      plan: req => this.mockWmsApi.plan(req),
      submitOne: req => this.mockWmsApi.submitSingleTask(req),
      onSubmitted: () => {
        this.pageIndex.set(1);
        void this.refresh(false);
      }
    };
  }

  async createOrder(device: string, barcode: string): Promise<boolean> {
    try {
      const res = await this.orderApi.create(device, barcode);
      if (res !== undefined) {
        this.toast.success('业务控制单已下发');
        this.pageIndex.set(1);
        await this.refresh(false);
        return true;
      }
      return false;
    } catch {
      return false;
    }
  }

  /**
   * 能不能跳到子任务所在的页面：已完成的在那两页查不到；
   * 四向车段要等内核接单、有了作业号才会出现在调度页
   */
  readonly canViewTask = (task: FlowTask): boolean =>
    task.state !== 'Done' && (task.kind === 'Vehicle'
      ? !!task.jobId && this.attentionLink.allowed('flow')
      : this.attentionLink.allowed('instruction'));

  viewTask(order: BusinessOrderItem, task: FlowTask): void {
    void this.attentionLink.go(task.kind === 'Vehicle'
      ? { kind: 'flow', source: 'business', id: task.jobId! }
      : { kind: 'instruction', id: order.controlId, segment: task.id });
  }

  openHistory(): void {
    void this.routerService.navigate(HISTORY_URL);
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
