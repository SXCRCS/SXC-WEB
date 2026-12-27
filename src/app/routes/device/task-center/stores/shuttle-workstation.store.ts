import { DestroyRef, Injectable, NgZone, computed, effect, inject, signal, untracked } from '@angular/core';
import { ToastService } from '@app/core/services/toast.service';
import { ActionResult } from '@app/shared/components/action-button/action-button.component';
import { ExportService } from '@app/core/services/export.service';
import { I18nService } from '@app/core/services/i18n.service';
import { RouterService } from '@app/core/services/router.service';
import { AttentionLink } from '../../attention/attention-link';
import { FleetRealtimeStore } from '../../device-core/fleet-realtime.store';
import { SiteFloorCacheService } from '../../device-core/site-floor-cache.service';
import { parseBattery } from '../../vehicle/vehicles/vehicles.model';
import { EquipmentTaskApi } from '../api/equipment-task.api';
import { KernelCommandApi } from '../api/kernel-command.api';
import { KernelTaskApi } from '../api/kernel-task.api';
import { JOB_STATUS_CHIPS, mergeShuttleTasks } from '../api/normalizers';
import { FlowSnapshot, problem } from '../models/flow.model';
import { historySheet } from '../models/history-export';
import { TASK_WAIT_KEY, isCharge, stepText } from '../models/status-meta';
import { RouteTrackStore } from './route-track.store';
import type {
  CommandReceipt,
  KernelDeviceTaskItem,
  KernelSiteRuntime,
  KernelUserOpItem,
  KernelVehicleSummary,
  ManualCommandRequest,
  ShuttleKindFilter,
  ShuttleTaskView,
  ShuttleViewMode
} from '../models/task-center.models';
import { resultOf } from '../models/task-center.models';

/** 调度工作台轮询的三类数据源，用于在页面上提示哪一类刷新失败。 */
export type ShuttlePollSource = 'flows' | 'jobs' | 'vehicles';

/** 物理帧查询条件：只随选中行的 id / jobId / 车号变化，避免每次轮询重建行对象时重复请求。 */
interface DeviceTaskQuery {
  taskId: string;
  jobId: string | null;
  rmsId: number | null;
}

const POLL_MS = 3500;

const KIND_FILTER_KEYS: readonly Exclude<ShuttleKindFilter, 'all'>[] = ['alert', 'transport', 'charge', 'manual'];

function matchesKind(task: ShuttleTaskView, filter: Exclude<ShuttleKindFilter, 'all'>): boolean {
  switch (filter) {
    case 'alert': return task.severity === 'error' || task.severity === 'blocked';
    case 'manual': return task.isManual;
    case 'charge': return isCharge(task);
    case 'transport': return !task.isManual && !isCharge(task);
  }
}
const DEVICE_TASK_POLL_MS = 10_000;

/** 关键字按空白拆成多个词：每个词都要命中任意一个字段（AND），多个词可分别命中不同字段。 */
function matchesSearch(fields: readonly (string | null | undefined)[], keyword: string): boolean {
  const tokens = keyword.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!tokens.length) return true;
  return tokens.every(t => fields.some(v => !!v && v.toLowerCase().includes(t)));
}

@Injectable()
export class ShuttleWorkstationStore {
  private readonly destroyRef = inject(DestroyRef);
  private readonly taskApi = inject(KernelTaskApi);
  private readonly commandApi = inject(KernelCommandApi);
  private readonly equipmentApi = inject(EquipmentTaskApi);
  private readonly floorCache = inject(SiteFloorCacheService);
  private readonly fleetRealtime = inject(FleetRealtimeStore);
  private readonly toast = inject(ToastService);
  private readonly routeTrack = inject(RouteTrackStore);
  private readonly i18n = inject(I18nService);
  private readonly exporter = inject(ExportService);
  private readonly routerService = inject(RouterService);
  private readonly attentionLink = inject(AttentionLink);
  private readonly zone = inject(NgZone);

  private pollTimer: ReturnType<typeof setTimeout> | null = null;
  private deviceTaskTimer: ReturnType<typeof setTimeout> | null = null;
  /** 最近一次成功读取的流程与作业；单项刷新失败时沿用，并通过 pollFailures 提示。 */
  private lastSnapshot: FlowSnapshot | null = null;
  private lastJobsRaw: unknown = [];
  private pollSeq = 0;
  private detailSeq = 0;
  private fleetSeq = 0;
  private chargerSeq = 0;
  private alive = true;
  private lastTrackedSelection: string | null = null;
  private lastTrackedTier: number | null = null;
  private pendingTargetId: string | null = null;

  readonly viewMode = signal<ShuttleViewMode>('task');
  readonly kindFilter = signal<ShuttleKindFilter>('all');
  /** 按状态显示名筛选；null = 全部状态。 */
  readonly statusFilter = signal<string | null>(null);
  readonly auditOpen = signal(false);
  readonly siteRuntime = signal<KernelSiteRuntime | null>(null);
  readonly keyword = signal('');
  readonly selectedId = signal<string | null>(null);

  readonly allTasks = signal<ShuttleTaskView[]>([]);
  readonly userOps = signal<KernelUserOpItem[]>([]);
  readonly vehicles = signal<KernelVehicleSummary[]>([]);
  readonly selectedDeviceTasks = signal<KernelDeviceTaskItem[]>([]);
  readonly deviceTasksLoading = signal(false);
  readonly deviceTasksSupported = signal(true);
  /** 物理帧读取失败原因（非 404/405/501）；失败时保留上次数据。 */
  readonly deviceTasksError = signal('');
  /** 底部设备指令面板“全部”：只读实时表 device_task（不含历史），最近 100 条，随主轮询刷新，折叠或只看当前作业时不请求。 */
  readonly fleetTasksOpen = signal(true);
  readonly fleetTasksOnlySelected = signal(false);
  readonly fleetTasks = signal<KernelDeviceTaskItem[]>([]);
  readonly fleetTasksLoading = signal(true);
  readonly fleetTasksSupported = signal(true);
  readonly fleetTasksError = signal('');
  /** 从其他页面跳来的定位目标未在当前任务中找到时的目标号，页面据此提示。 */
  readonly missedTargetId = signal<string | null>(null);

  readonly floorPreviewOpen = signal(true);
  /** 右侧实景 + 详情整栏是否展开；收起后左侧列表占满宽度。 */
  readonly detailPaneOpen = signal(true);
  /** 右栏收起时就地展开的作业 */
  readonly inlineId = signal<string | null>(null);
  readonly manualPreviewTier = signal<number | null>(null);
  readonly pageHidden = signal(typeof document !== 'undefined' && document.hidden);
  /** 本页自动刷新开关：关掉后暂停 3.5 秒主轮询与 10 秒设备指令轮询，已显示的数据保持不变。 */
  readonly autoRefresh = signal(true);
  readonly loading = signal(true);
  readonly loadError = signal('');
  readonly userOpsError = signal('');
  readonly pollFailures = signal<readonly ShuttlePollSource[]>([], {
    equal: (a, b) => a.length === b.length && a.every((x, i) => x === b[i])
  });
  readonly inFlightKeys = signal<ReadonlySet<string>>(new Set());
  readonly sameFloorHits = signal(0);
  readonly floorSwitchCount = signal(0);

  readonly loadedCells = this.fleetRealtime.loadedCells;

  readonly availableTiers = computed(() => {
    this.floorCache.loaded();
    return this.floorCache.tiers(0);
  });

  /** 类别胶囊上的数量。 */
  readonly kindCounts = computed(() => {
    const list = this.allTasks();
    const counts: Record<ShuttleKindFilter, number> = { all: list.length, alert: 0, transport: 0, charge: 0, manual: 0 };
    for (const t of list) {
      for (const key of KIND_FILTER_KEYS) if (matchesKind(t, key)) counts[key]++;
    }
    return counts;
  });

  private readonly kindTasks = computed(() => {
    const kind = this.kindFilter();
    return kind === 'all' ? this.allTasks() : this.allTasks().filter(t => matchesKind(t, kind));
  });

  /** 顶部状态标签及数量（按当前类别统计）；人工移车等出现固定标签以外的状态时追加在后面。 */
  readonly statusChips = computed(() => {
    const chips = JOB_STATUS_CHIPS.map(c => ({ ...c, count: 0 }));
    for (const t of this.kindTasks()) {
      const chip = chips.find(c => c.label === t.statusLabel);
      if (chip) chip.count++;
      else chips.push({ label: t.statusLabel, tone: t.tone, count: 1 });
    }
    return { total: this.kindTasks().length, chips };
  });

  readonly filteredTasks = computed(() => {
    const status = this.statusFilter();
    const keyword = this.keyword();
    return this.kindTasks().filter(item => {
      if (status && item.statusLabel !== status) return false;
      const wait = item.ticket?.wait;
      const fields = [
        item.jobId,
        item.flowId,
        item.controlId,
        item.barcode,
        item.ticket?.taskNo,
        item.ticket?.relativeTaskNo,
        item.ticket?.palletBarcode,
        item.sourceCell,
        item.destCell,
        item.currentCell,
        item.assignedVehicle != null ? String(item.assignedVehicle) : '',
        item.tier != null ? `${item.tier}F` : '',
        item.statusLabel,
        item.kindLabel,
        item.ticket?.taskKindLabel,
        stepText(item),
        wait ? this.i18n.translate(TASK_WAIT_KEY + wait.code, wait) : ''
      ];
      return matchesSearch(fields, keyword);
    });
  });

  /** 按车队看：按关键字过滤车辆卡片；同样支持空格分隔多条件。 */
  readonly filteredVehicles = computed(() => {
    const keyword = this.keyword();
    return this.vehicles().filter(v => matchesSearch([
      String(v.rmsId),
      v.currentCell,
      v.jobId,
      v.state,
      v.tier != null ? `${v.tier}F` : '',
      this.i18n.translate('routes.device.kernelFlow.vehicleStates.' + v.state),
      v.jobId ? `执行 ${v.jobId}` : '空闲'
    ], keyword));
  });

  readonly selectedTask = computed(() => {
    const id = this.selectedId();
    if (!id) return null;
    return this.allTasks().find(t => t.id === id) ?? null;
  });

  /** 设备指令面板的数据：只看当前作业时直接复用右侧详情按作业号读到的那份，不另发请求。 */
  readonly deviceTaskPanel = computed(() => this.fleetTasksOnlySelected()
    ? {
        tasks: this.selectedDeviceTasks(),
        loading: this.deviceTasksLoading(),
        supported: this.deviceTasksSupported(),
        error: this.deviceTasksError()
      }
    : {
        tasks: this.fleetTasks(),
        loading: this.fleetTasksLoading(),
        supported: this.fleetTasksSupported(),
        error: this.fleetTasksError()
      });

  /** 只看当前作业按钮上的显示名：有作业号显示作业号，人工移车等没有作业的按车号。 */
  readonly selectedDeviceTaskLabel = computed(() => {
    const task = this.selectedTask();
    if (!task) return null;
    return task.jobId ?? (task.assignedVehicle != null ? `${task.assignedVehicle}` : null);
  });

  /** 选中作业所用车辆的实时电量（%），没有车或没有上报时为空。 */
  readonly selectedBattery = computed(() => {
    const id = this.selectedTask()?.assignedVehicle;
    return id == null ? null : parseBattery(this.fleetRealtime.vehicles()[id]?.raw['BatteryStatus']);
  });

  /** 操作审计：只列与选中作业 / 车辆相关的人工操作。 */
  readonly selectedUserOps = computed(() => {
    const task = this.selectedTask();
    if (!task) return [];
    return this.userOps().filter(op =>
      (task.jobId != null && op.jobId === task.jobId) ||
      (task.assignedVehicle != null && op.vehicleId === task.assignedVehicle));
  });

  private readonly deviceTaskQuery = computed<DeviceTaskQuery | null>(() => {
    const task = this.selectedTask();
    if (!task || (!task.jobId && task.assignedVehicle == null)) return null;
    return { taskId: task.id, jobId: task.jobId, rmsId: task.jobId ? null : task.assignedVehicle };
  }, {
    equal: (a, b) => a?.taskId === b?.taskId && a?.jobId === b?.jobId && a?.rmsId === b?.rmsId
  });

  readonly effectivePreviewTier = computed(() => {
    const manualTier = this.manualPreviewTier();
    if (manualTier != null) return manualTier;
    const taskTier = this.selectedTask()?.tier;
    if (taskTier != null) return taskTier;
    return this.availableTiers()[0] ?? 1;
  });

  /** Returns the exact cached FloorMap object reference so same-floor switches perform 0 SVG rebuilds. */
  readonly previewFloorMap = computed(() => {
    this.floorCache.loaded();
    const tier = this.effectivePreviewTier();
    return this.floorCache.getFloor(tier, 0);
  });

  readonly previewFloorVehicles = computed(() => {
    const map = this.previewFloorMap();
    const live = this.fleetRealtime.vehicles();
    return this.fleetRealtime.projectFloorVehicles(map, live);
  });

  /** 非四向车设备（输送线/移栽/提升机/单叉轨道车/扫码器）状态版本号，透传给 2D 实景窗触发轻量重绘。 */
  readonly equipmentVersion = this.fleetRealtime.equipmentVersion;
  readonly disabledChargers = signal<string[]>([]);

  constructor() {
    const releaseFleet = this.fleetRealtime.acquire();
    void this.floorCache.ensureLoaded();

    const onVisibility = () => {
      const hidden = typeof document !== 'undefined' && document.hidden;
      this.pageHidden.set(hidden);
      if (!hidden && this.alive && this.autoRefresh()) {
        void this.refresh(false);
      }
    };
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVisibility);
    }

    this.attentionLink.bind(['flow', 'rmstask'], this.destroyRef, target => {
      if (target.kind === 'flow') {
        this.viewMode.set('task');
        this.pendingTargetId = target.id;
        this.missedTargetId.set(null);
      } else if (target.kind === 'rmstask') {
        this.viewMode.set('task');
        this.statusFilter.set(null);
        this.keyword.set(target.id);
      }
      void this.refresh(false);
    });

    effect(() => {
      const query = this.deviceTaskQuery();
      untracked(() => this.restartDeviceTasks(query));
    });

    effect(() => {
      const tier = this.effectivePreviewTier();
      untracked(() => void this.loadDisabledChargers(tier));
    });

    this.destroyRef.onDestroy(() => {
      this.alive = false;
      this.pollSeq++;
      this.detailSeq++;
      this.chargerSeq++;
      if (this.pollTimer) clearTimeout(this.pollTimer);
      if (this.deviceTaskTimer) clearTimeout(this.deviceTaskTimer);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisibility);
      }
      releaseFleet();
    });

    void this.refresh(true);
  }

  /** 展开 / 收起操作审计；展开时立即读一次人工操作留痕，之后随轮询刷新。 */
  toggleAudit(): void {
    this.setAuditOpen(!this.auditOpen());
  }

  /** 按页签切换操作审计开关；开启时立即刷新一次人工操作留痕。 */
  setAuditOpen(open: boolean): void {
    if (this.auditOpen() === open) return;
    this.auditOpen.set(open);
    if (open) void this.refresh(false);
  }

  /** 按车队看时点选车辆：有作业就选中其作业，否则只把楼层图切到该车所在层。 */
  selectVehicle(vehicle: KernelVehicleSummary): void {
    const task = this.allTasks().find(t => t.assignedVehicle === vehicle.rmsId);
    if (task) {
      this.selectTask(task);
    } else if (vehicle.tier != null) {
      this.selectTask(null);
      this.selectPreviewTier(vehicle.tier);
    }
  }

  /** 从车大任务面板点选：切到它所属的作业；没有作业号的未完成段（人工移车等）按车号找。 */
  selectDeviceTask(frame: KernelDeviceTaskItem): void {
    const task = this.allTasks().find(t => frame.jobId != null
      ? t.jobId === frame.jobId
      : frame.active && t.assignedVehicle === frame.rmsId);
    if (!task) {
      this.toast.warn(this.i18n.translate('routes.device.kernelFlow.deviceTasks.notListed'));
      return;
    }
    this.viewMode.set('task');
    this.kindFilter.set('all');
    this.statusFilter.set(null);
    this.keyword.set('');
    this.selectTask(task);
  }

  /** 暂停 / 恢复本页自动刷新：暂停时清掉轮询定时器并作废在途请求；恢复时立即刷新一次再继续轮询。 */
  toggleAutoRefresh(): void {
    if (this.autoRefresh()) {
      this.autoRefresh.set(false);
      this.pollSeq++;
      this.detailSeq++;
      this.fleetSeq++;
      if (this.pollTimer) {
        clearTimeout(this.pollTimer);
        this.pollTimer = null;
      }
      if (this.deviceTaskTimer) {
        clearTimeout(this.deviceTaskTimer);
        this.deviceTaskTimer = null;
      }
      this.loading.set(false);
      this.deviceTasksLoading.set(false);
      this.fleetTasksLoading.set(false);
      return;
    }
    this.autoRefresh.set(true);
    void this.refresh(false);
    this.restartDeviceTasks(this.deviceTaskQuery());
  }

  /** 暂停 / 恢复全站派车。 */
  readonly toggleDispatchPause = (): Promise<ActionResult> => {
    const paused = this.siteRuntime()?.paused === true;
    return this.runManualAction('global:dispatch', {
      action: paused ? 'ResumeDispatch' : 'PauseDispatch',
      reason: paused ? '调度台恢复派车' : '调度台暂停派车'
    }).then(resultOf);
  };

  /** 点列表行：右栏开着就在右栏看，收起时就地展开，再点收起 */
  pickRow(task: ShuttleTaskView): void {
    this.selectTask(task);
    if (!this.detailPaneOpen()) {
      this.inlineId.update(id => id === task.id ? null : task.id);
      this.showInlineRoute();
    }
  }

  toggleDetailPane(): void {
    this.detailPaneOpen.update(open => !open);
    this.inlineId.set(null);
    this.showInlineRoute();
  }

  private showInlineRoute(): void {
    const task = this.allTasks().find(t => t.id === this.inlineId());
    void this.routeTrack.show(task ? {
      jobId: task.jobId,
      vehicle: task.assignedVehicle,
      cells: [task.currentCell, task.sourceCell, task.destCell]
    } : null);
  }

  selectTask(task: ShuttleTaskView | null): void {
    const nextId = task?.id ?? null;
    if (nextId === this.lastTrackedSelection) return;
    const prevTier = this.lastTrackedTier;
    const nextTier = task?.tier ?? null;
    this.lastTrackedSelection = nextId;
    this.manualPreviewTier.set(null);
    this.selectedId.set(nextId);

    if (nextTier != null) {
      if (prevTier != null && prevTier === nextTier) {
        this.sameFloorHits.update(n => n + 1);
      } else if (prevTier != null && prevTier !== nextTier) {
        this.floorSwitchCount.update(n => n + 1);
      }
      this.lastTrackedTier = nextTier;
    }
  }

  selectPreviewTier(tier: number): void {
    const current = this.effectivePreviewTier();
    if (current !== tier) {
      this.floorSwitchCount.update(n => n + 1);
    }
    this.lastTrackedTier = tier;
    this.manualPreviewTier.set(tier);
  }

  toggleFleetTasks(): void {
    this.fleetTasksOpen.update(v => !v);
    void this.loadFleetTasks();
  }

  setFleetTasksOnlySelected(only: boolean): void {
    this.fleetTasksOnlySelected.set(only);
    if (!only) void this.loadFleetTasks();
  }

  /** 导出车任务（task）或分段（segment）历史。 */
  async exportHistory(detail: 'task' | 'segment', from: string, to: string): Promise<ActionResult> {
    try {
      const t = (key: string) => this.i18n.translate(key);
      const batch = await this.taskApi.fetchTaskHistory(detail, from, to);
      const sheet = historySheet(detail, batch.items, t);
      return await this.exporter.saveReport(`${t('routes.device.kernelFlow.history.' + detail)}_${from}_${to}`, sheet.headers, sheet.rows, batch.truncated);
    } catch (err) {
      return this.exporter.fail(err);
    }
  }

  toggleFloorPreview(): void {
    this.floorPreviewOpen.update(v => !v);
  }

  openInMonitor(vehicleId?: number | null): void {
    if (vehicleId != null && this.attentionLink.allowed('map')) {
      void this.attentionLink.go({ kind: 'map', id: String(vehicleId) });
      return;
    }
    void this.routerService.navigate('/device/monitor');
  }

  navigateToOrder(controlId: string): void {
    if (this.attentionLink.allowed('control')) {
      void this.attentionLink.go({ kind: 'control', id: controlId });
      return;
    }
    void this.routerService.navigate('/device/vcontrol');
  }

  async refresh(initial = false): Promise<void> {
    if (!this.alive) return;
    if (this.pollTimer) {
      clearTimeout(this.pollTimer);
      this.pollTimer = null;
    }
    const seq = ++this.pollSeq;
    if (initial) this.loading.set(true);

    try {
      // 人工操作留痕只在操作审计展开时读取。
      await Promise.all([
        this.pollTasks(seq),
        this.loadFleetTasks(),
        this.auditOpen() ? this.pollUserOps(seq) : Promise.resolve()
      ]);
    } finally {
      if (this.isCurrentPoll(seq)) {
        this.loading.set(false);
        this.scheduleNextPoll();
      }
    }
  }

  async runManualAction(lockKey: string, req: ManualCommandRequest): Promise<CommandReceipt> {
    return this.withLock(lockKey, async () => {
      const receipt = await this.commandApi.executeManual(req);
      this.handleReceiptToast(receipt);
      if (receipt.outcome !== 'refused') {
        void this.refresh(false);
      }
      return receipt;
    });
  }

  /** 人工完成已解绑的作业：找到它在固定设备任务里的四向车段，完成本段或整单 */
  async completeTask(lockKey: string, task: ShuttleTaskView, whole: boolean): Promise<CommandReceipt> {
    return this.withLock(lockKey, async () => {
      let receipt: CommandReceipt;
      try {
        const res = (await this.equipmentApi.listByTask(task.controlId!)) as any;
        const row = res?.items?.find((i: any) => i.type === 'LanewayVirtual' && String(i.number) === task.ticket?.taskNo);
        if (!row) {
          receipt = { outcome: 'refused', message: '没有找到这个作业的固定设备指令，请刷新后再试' };
        } else {
          await this.equipmentApi.finishOrCancel(whole ? -row.id : row.id, true);
          receipt = { outcome: 'ok', message: whole ? '已完成整单' : '已完成' };
        }
      } catch (err) {
        receipt = { outcome: 'unconfirmed', silent: true, message: problem(err, true) };   // 原因已由请求拦截器弹出
      }
      this.handleReceiptToast(receipt);
      if (receipt.outcome !== 'refused') void this.refresh(false);
      return receipt;
    });
  }

  /** 停在取货、还绑着车的作业直接结束：先解绑（单子不再派车、车释放），成功后马上完成或取消 */
  async unbindThen(task: ShuttleTaskView, endName: string, end: () => Promise<CommandReceipt>): Promise<CommandReceipt> {
    return this.withLock(`UnbindJob:${task.id}`, async () => {
      const unbound = await this.commandApi.executeManual({
        action: 'UnbindJob',
        vehicle: task.assignedVehicle ?? undefined,
        jobId: task.jobId ?? undefined,
        redispatch: false,
        reason: `调度详情面板${endName}作业，先解绑`
      });
      if (unbound.outcome !== 'ok') {
        this.handleReceiptToast(unbound);
        if (unbound.outcome !== 'refused') void this.refresh(false);
        return unbound;
      }
      const receipt = await end();
      if (receipt.outcome !== 'ok') {
        this.toast.fail(`已解绑，但${endName}没成功，单子不会再派车；单子还在列表里就请重试`);
        void this.refresh(false);
      }
      return receipt;
    });
  }

  async runRecoverFlow(task: ShuttleTaskView): Promise<CommandReceipt> {
    if (!task.rawFlow || !task.recovery.action || !task.recovery.revision) {
      return { outcome: 'refused', message: '该流程当前不具备恢复条件' };
    }
    const lockKey = `recover:${task.flowId}`;
    return this.withLock(lockKey, async () => {
      const receipt = await this.commandApi.recoverFlow({
        flowId: task.flowId,
        action: task.recovery.action!,
        revision: task.recovery.revision!,
        reason: '四向车调度工作台发起恢复'
      });
      this.handleReceiptToast(receipt);
      if (receipt.outcome !== 'refused') {
        void this.refresh(false);
      }
      return receipt;
    });
  }

  private isCurrentPoll(seq: number): boolean {
    return this.alive && seq === this.pollSeq;
  }

  private async pollUserOps(seq: number): Promise<void> {
    try {
      const ops = await this.taskApi.fetchUserOps(120);
      if (!this.isCurrentPoll(seq)) return;
      this.userOps.set(ops);
      this.userOpsError.set('');
    } catch (err) {
      if (this.isCurrentPoll(seq)) this.userOpsError.set(problem(err, false));
    }
  }

  private async pollTasks(seq: number): Promise<void> {
    const [flowRes, jobsRes, vehiclesRes, siteRes] = await Promise.allSettled([
      this.taskApi.fetchFlows(),
      this.taskApi.fetchJobs(),
      this.taskApi.fetchVehicles(),
      this.taskApi.fetchSiteRuntime()
    ]);
    if (!this.isCurrentPoll(seq)) return;
    if (siteRes.status === 'fulfilled') this.siteRuntime.set(siteRes.value);

    if (flowRes.status === 'fulfilled') this.lastSnapshot = flowRes.value;
    if (jobsRes.status === 'fulfilled') this.lastJobsRaw = jobsRes.value;
    if (vehiclesRes.status === 'fulfilled') this.vehicles.set(vehiclesRes.value);
    const failures: ShuttlePollSource[] = [];
    if (flowRes.status === 'rejected') failures.push('flows');
    if (jobsRes.status === 'rejected') failures.push('jobs');
    if (vehiclesRes.status === 'rejected') failures.push('vehicles');
    this.pollFailures.set(failures);

    if (flowRes.status === 'rejected' && jobsRes.status === 'rejected') {
      this.loadError.set(problem(flowRes.reason, false));
      return;
    }
    this.loadError.set('');
    const merged = mergeShuttleTasks(this.lastSnapshot, this.lastJobsRaw, this.vehicles());
    this.allTasks.set(merged);
    if (this.inlineId()) this.showInlineRoute();

    if (this.pendingTargetId) {
      const hit = merged.find(t => t.flowId === this.pendingTargetId || t.jobId === this.pendingTargetId);
      if (hit) {
        this.kindFilter.set('all');
        this.statusFilter.set(null);
        this.selectTask(hit);
      } else {
        this.missedTargetId.set(this.pendingTargetId);
      }
      this.pendingTargetId = null;
    } else if (this.selectedId() && !merged.some(t => t.id === this.selectedId())) {
      this.selectTask(null);
    } else if (!this.selectedId() && merged.length) {
      const first = this.filteredTasks()[0];
      if (first) this.selectTask(first);
    }
  }

  private async loadFleetTasks(): Promise<void> {
    const seq = ++this.fleetSeq;
    if (!this.fleetTasksOpen() || this.fleetTasksOnlySelected() || this.pageHidden()) return;
    const current = () => this.alive && seq === this.fleetSeq;
    try {
      const res = await this.taskApi.fetchDeviceTasks({ history: false, limit: 100 });
      if (!current()) return;
      this.fleetTasksSupported.set(res.supported);
      this.fleetTasks.set(res.items);
      this.fleetTasksError.set('');
    } catch (err) {
      if (current()) this.fleetTasksError.set(problem(err, false));
    } finally {
      if (current()) this.fleetTasksLoading.set(false);
    }
  }

  /** 选中行（或其 jobId/车号）变化时重新读取物理帧；之后按固定节奏静默刷新，不再闪 loading。 */
  private restartDeviceTasks(query: DeviceTaskQuery | null): void {
    if (this.deviceTaskTimer) {
      clearTimeout(this.deviceTaskTimer);
      this.deviceTaskTimer = null;
    }
    const seq = ++this.detailSeq;
    this.selectedDeviceTasks.set([]);
    this.deviceTasksSupported.set(true);
    this.deviceTasksError.set('');
    this.deviceTasksLoading.set(!!query);
    if (query) void this.loadDeviceTasks(query, seq);
  }

  private async loadDeviceTasks(query: DeviceTaskQuery, seq: number): Promise<void> {
    const current = () => this.alive && seq === this.detailSeq;
    let supported = true;
    try {
      const res = await this.taskApi.fetchDeviceTasks({ jobId: query.jobId, rmsId: query.rmsId, limit: 100 });
      if (!current()) return;
      supported = res.supported;
      this.deviceTasksSupported.set(res.supported);
      this.selectedDeviceTasks.set(res.items);
      this.deviceTasksError.set('');
    } catch (err) {
      if (current()) this.deviceTasksError.set(problem(err, false));
    } finally {
      if (current()) {
        this.deviceTasksLoading.set(false);
        if (supported) this.scheduleDeviceTasks(query, seq);
      }
    }
  }

  private scheduleDeviceTasks(query: DeviceTaskQuery, seq: number): void {
    if (!this.autoRefresh()) return;
    this.deviceTaskTimer = this.zone.runOutsideAngular(() => setTimeout(() => {
      this.deviceTaskTimer = null;
      if (!this.alive || seq !== this.detailSeq) return;
      if (this.pageHidden()) {
        this.scheduleDeviceTasks(query, seq);
        return;
      }
      void this.loadDeviceTasks(query, seq);
    }, DEVICE_TASK_POLL_MS));
  }

  private async withLock(key: string, fn: () => Promise<CommandReceipt>): Promise<CommandReceipt> {
    if (this.inFlightKeys().has(key)) {
      return { outcome: 'refused', silent: true, message: '指令正在发送，请勿重复点击' };
    }
    this.inFlightKeys.update(set => {
      const next = new Set(set);
      next.add(key);
      return next;
    });
    try {
      return await fn();
    } finally {
      this.inFlightKeys.update(set => {
        const next = new Set(set);
        next.delete(key);
        return next;
      });
    }
  }

  private handleReceiptToast(receipt: CommandReceipt): void {
    if (receipt.outcome === 'ok') {
      this.toast.success(receipt.message);
    } else if (!receipt.silent && receipt.message) {
      this.toast.fail(receipt.message);
    }
  }

  private async loadDisabledChargers(tier: number): Promise<void> {
    if (!this.alive || !tier || !Number.isInteger(tier) || tier < 1) {
      this.disabledChargers.set([]);
      return;
    }
    const seq = ++this.chargerSeq;
    const list = await this.taskApi.fetchDisabledChargers(tier);
    if (!this.alive || seq !== this.chargerSeq) return;
    this.disabledChargers.set(list);
  }

  private scheduleNextPoll(): void {
    if (!this.alive || !this.autoRefresh() || this.pollTimer) return;
    // 轮询定时器放在 zone 外：回调里只更新 signal，不触发整页变更检测。
    this.pollTimer = this.zone.runOutsideAngular(() => setTimeout(() => {
      this.pollTimer = null;
      if (!this.alive) return;
      if (this.pageHidden()) {
        this.scheduleNextPoll();
        return;
      }
      void this.refresh(false);
    }, POLL_MS));
  }
}
