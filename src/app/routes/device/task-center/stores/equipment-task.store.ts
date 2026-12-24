import { DestroyRef, Injectable, NgZone, computed, inject, signal } from '@angular/core';
import { DialogService } from '@app/core/services/dialog.service';
import { I18nService } from '@app/core/services/i18n.service';
import { RouterService } from '@app/core/services/router.service';
import { ToastService } from '@app/core/services/toast.service';
import { ActionResult } from '@app/shared/components/action-button/action-button.component';
import { failureResult } from '@app/shared/utilities/request-outcome';
import { AttentionLink } from '../../attention/attention-link';
import { InstructionConfig } from '../../device-core/instruction.config';
import { CreateEquipmentTaskPayload, EquipmentTaskApi } from '../api/equipment-task.api';
import { KernelTaskApi } from '../api/kernel-task.api';
import { normalizeEquipmentTasks } from '../api/normalizers';
import { formatClockTime } from '../models/duration.util';
import type { EquipmentTaskItem, KernelVehicleSummary } from '../models/task-center.models';

@Injectable()
export class EquipmentTaskStore {
  private readonly destroyRef = inject(DestroyRef);
  private readonly api = inject(EquipmentTaskApi);
  private readonly kernelApi = inject(KernelTaskApi);
  private readonly i18n = inject(I18nService);
  private readonly toast = inject(ToastService);
  private readonly dialog = inject(DialogService);
  private readonly routerService = inject(RouterService);
  private readonly attentionLink = inject(AttentionLink);
  private readonly zone = inject(NgZone);
  private readonly config = new InstructionConfig();

  private alive = true;
  private reqSeq = 0;
  private pollTimer: ReturnType<typeof setTimeout> | null = null;

  readonly pageIndex = signal(1);
  readonly pageSize = signal(30);
  readonly total = signal(0);
  readonly stateFilter = signal('');
  readonly keyword = signal('');
  /** 由后端排除，总数和分页才准 */
  readonly hideVirtual = signal(true);
  readonly expandedId = signal<number | null>(null);

  readonly allItems = signal<EquipmentTaskItem[]>([]);
  readonly devices = signal<string[]>([]);
  readonly loading = signal(true);
  readonly refreshing = signal(false);
  readonly loadError = signal('');
  readonly lastSyncedAt = signal('--');
  readonly busyIds = signal<ReadonlySet<number>>(new Set());

  readonly stateCounts = computed<Record<string, number>>(() => {
    const list = this.allItems();
    const counts: Record<string, number> = {
      all: list.length,
      Error: 0,
      Blocked: 0,
      Running: 0,
      Sent: 0,
      Ready: 0,
      Created: 0,
      Completed: 0
    };
    for (const item of list) {
      if (item.state === 'Ready' && item.errorText) {
        counts['Blocked']++;
      } else if (Object.hasOwn(counts, item.state)) {
        counts[item.state]++;
      }
    }
    return counts;
  });

  readonly visibleItems = computed(() => {
    const sf = this.stateFilter();
    let list = this.allItems();
    if (sf === 'Blocked') {
      list = list.filter(i => i.state === 'Ready' && Boolean(i.errorText));
    } else if (sf === 'Ready') {
      list = list.filter(i => i.state === 'Ready' && !i.errorText);
    }
    const kw = this.keyword().trim().toLowerCase();
    if (!kw) return list;
    return list.filter(i =>
      [
        String(i.id),
        i.task,
        i.number || '',
        i.typeLabel,
        i.originalDevice,
        i.destinationDevice,
        i.barcode,
        i.originalCoordinate,
        i.destinationCoordinate,
        i.currentLocation,
        i.errorText || '',
        i.remark
      ].some(v => v.toLowerCase().includes(kw))
    );
  });

  readonly kpis = computed(() => {
    const list = this.visibleItems();
    return {
      total: this.total(),
      runningCount: list.filter(i => i.state === 'Running' || i.state === 'Sent').length,
      blockedCount: list.filter(i => i.state === 'Ready' && Boolean(i.errorText)).length,
      errorCount: list.filter(i => i.state === 'Error').length
    };
  });

  constructor() {
    this.attentionLink.bind(['instruction'], this.destroyRef, target => {
      this.stateFilter.set('');
      this.keyword.set(target.id);
      this.expandedId.set(target.segment ?? null);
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
      if (this.pollTimer) clearTimeout(this.pollTimer);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVis);
      }
    });

    void this.loadDevices();
    void this.refresh(true);
  }

  setFilters(patch: { state?: string; keyword?: string; hideVirtual?: boolean; pageIndex?: number; pageSize?: number }): void {
    if (patch.state !== undefined) this.stateFilter.set(patch.state);
    if (patch.keyword !== undefined) this.keyword.set(patch.keyword);
    if (patch.hideVirtual !== undefined) this.hideVirtual.set(patch.hideVirtual);
    if (patch.pageIndex !== undefined) this.pageIndex.set(patch.pageIndex);
    else if (patch.state !== undefined || patch.keyword !== undefined || patch.hideVirtual !== undefined) this.pageIndex.set(1);
    if (patch.pageSize !== undefined) this.pageSize.set(patch.pageSize);
    void this.refresh(false);
  }

  /** 手动刷新，结果显示在按钮上 */
  readonly reload = async (): Promise<ActionResult> => {
    await this.refresh(false);
    return this.loadError() ? 'failed' : 'done';
  };

  async refresh(initial = false): Promise<void> {
    if (!this.alive) return;
    if (this.pollTimer) {
      clearTimeout(this.pollTimer);
      this.pollTimer = null;
    }
    const seq = ++this.reqSeq;
    if (initial) this.loading.set(true);
    else this.refreshing.set(true);

    const kw = this.keyword().trim();
    const isTaskNum = /^\d+$/.test(kw);
    const sf = this.stateFilter();
    const queryState = sf === 'Blocked' ? 'Ready' : sf || undefined;

    try {
      const raw = await this.api.list({
        offset: (this.pageIndex() - 1) * this.pageSize(),
        limit: this.pageSize(),
        state: queryState,
        excludeVirtual: this.hideVirtual(),
        task: isTaskNum ? kw : undefined,
        barcode: kw && !isTaskNum ? kw : undefined
      });
      if (!this.alive || seq !== this.reqSeq) return;

      const normalized = normalizeEquipmentTasks(raw, this.config.i18n, key => this.i18n.translate(key));

      this.total.set(normalized.total);
      this.allItems.set(normalized.items);
      this.loadError.set('');
      this.lastSyncedAt.set(formatClockTime(new Date().toISOString()));
    } catch {
      if (this.alive && seq === this.reqSeq) {
        this.loadError.set('读取设备指令列表失败，请稍后重试');
      }
    } finally {
      if (this.alive && seq === this.reqSeq) {
        this.loading.set(false);
        this.refreshing.set(false);
        this.scheduleNext();
      }
    }
  }

  async create(payload: CreateEquipmentTaskPayload): Promise<boolean> {
    try {
      const res = await this.api.create(payload);
      if (res !== undefined) {
        // 手动换层可能只是排队，后端给了说明就照实显示
        this.toast.success((res as { message?: string } | null)?.message || '设备指令已下发');
        this.pageIndex.set(1);
        await this.refresh(false);
        return true;
      }
      return false;
    } catch {
      return false;
    }
  }

  resend(row: EquipmentTaskItem): Promise<ActionResult> {
    return this.operate(row, () => this.api.resend(row.id), '重发成功');
  }

  /** 强制完成本段 */
  async finish(row: EquipmentTaskItem): Promise<ActionResult> {
    const rows = await this.groupRows(row);
    if (rows.length > 1) {
      const progress = (100 * rows.filter((item: any) => item.number).length) / rows.length;
      if (progress < 50 && !(await this.dialog.confirm(
        `关联控制单进度仅 ${Math.round(progress)}%。强制完成本段后不能撤回。`,
        { title: `推进完成 #${row.id}`, okText: '推进完成', danger: true }
      ))) return 'cancelled';
    }
    return this.operate(row, () => this.api.finishOrCancel(row.id, true), '已强制推进完成');
  }

  /** 取消本段 / 取消整单；规则与后端 ManualDeleteCommandHandler 一致：后面还有四向车段，或本段是最后一段，取消本段就是取消整单 */
  async cancel(row: EquipmentTaskItem, whole: boolean): Promise<ActionResult> {
    // 换层指令组（组号 20 亿以上）不是 WMS 控制单
    const isLift = Number(row.task) > 2_000_000_000;
    let reason = '';
    if (!whole && row.task && !isLift) {
      const order = row.order ?? 0;
      const rows = await this.groupRows(row);
      if (rows.some((i: any) => i.type === 'LanewayVirtual' && i.state !== 'Completed' && i.index >= order)) {
        reason = '后面还有四向车任务，取消本段会取消整单。';
      } else if (rows.every((i: any) => i.index <= order) && rows.every((i: any) => i.index >= order || i.state === 'Completed')) {
        reason = '本段是最后一段，取消后整单按取消结束；托盘已到位请用“推进完成”。';
      }
    }
    if (whole || reason) {
      const target = isLift
        ? '将结束这组换层指令。'
        : `将取消控制单 #${row.task}（${row.barcode || '无条码'}），删除全部指令并通知 WMS 取消。`;
      const note = '已下发给设备的动作不会停，线上的托盘需人工处理。';
      if (!(await this.dialog.confirm([reason, target, note].filter(Boolean).join('\n'),
        { title: isLift ? '结束换层指令组' : `取消控制单 #${row.task}`, okText: isLift ? '结束这组指令' : '取消整单', danger: true }))) return 'cancelled';
    }
    return this.operate(row, () => this.api.finishOrCancel(whole ? -row.id : row.id, false),
      whole || reason ? (isLift ? '已结束换层指令组' : `已取消控制单 #${row.task}`) : '已取消本段指令');
  }

  /** 同一行同时只执行一个操作；失败和结果不明的原因由请求拦截器提示，之后都重新读一次实际状态 */
  private async operate(row: EquipmentTaskItem, send: () => Promise<unknown>, success: string): Promise<ActionResult> {
    if (this.busyIds().has(row.id)) return 'cancelled';
    this.setBusy(row.id, true);
    let result: ActionResult = 'done';
    try {
      await send();
    } catch (e) {
      result = failureResult(e);
    } finally {
      this.setBusy(row.id, false);
    }
    if (result === 'done') this.toast.success(success);
    await this.refresh(false);
    return result;
  }

  private async groupRows(row: EquipmentTaskItem): Promise<any[]> {
    if (!row.task || row.task === '0') return [];
    const res = (await this.api.listByTask(row.task)) as any;
    return Array.isArray(res?.items) ? res.items : [];
  }

  /** 下发设备指令对话框里的车辆下拉（换层指令选内核四向车） */
  loadVehicles(): Promise<KernelVehicleSummary[]> {
    return this.kernelApi.fetchVehicles();
  }

  toggleExpand(id: number): void {
    this.expandedId.update(cur => (cur === id ? null : id));
  }

  jumpToBusinessOrder(controlId: string): void {
    if (!controlId) return;
    if (this.attentionLink.allowed('control')) {
      void this.attentionLink.go({ kind: 'control', id: controlId });
      return;
    }
    void this.routerService.navigate('/device/vcontrol');
  }

  jumpToShuttleDispatch(row: EquipmentTaskItem): void {
    if (row.task && this.attentionLink.allowed('rmstask')) {
      void this.attentionLink.go({ kind: 'rmstask', id: row.task });
      return;
    }
    void this.routerService.navigate('/device/vtask');
  }

  private async loadDevices(): Promise<void> {
    try {
      const list = await this.api.listDevices();
      if (this.alive) this.devices.set(list);
    } catch {
      // Optional autocomplete device list.
    }
  }

  private setBusy(id: number, busy: boolean): void {
    this.busyIds.update(set => {
      const next = new Set(set);
      if (busy) next.add(id);
      else next.delete(id);
      return next;
    });
  }

  private scheduleNext(): void {
    if (!this.alive || this.pollTimer) return;
    // 轮询定时器放在 zone 外：回调里只更新 signal，不触发整页变更检测。
    this.pollTimer = this.zone.runOutsideAngular(() => setTimeout(() => {
      this.pollTimer = null;
      if (!this.alive) return;
      if (typeof document !== 'undefined' && document.hidden) {
        this.scheduleNext();
        return;
      }
      void this.refresh(false);
    }, 5000));
  }
}
