// 导入Angular核心功能：生命周期、获取页面元素
import { AttentionComponent } from '../attention/attention.component';
import { AttentionLink } from '../attention/attention-link';
import { Fleet, Jump } from '../attention/attention.model';
import { Flow, estimate, kindLabel, statusLabel, tone, verifiedManual } from '../task-center/models/flow.model';
import { DestroyRef, inject, AfterViewInit, ChangeDetectorRef, Component, ElementRef, NgZone, OnDestroy, ViewChild, ChangeDetectionStrategy } from '@angular/core';
// 导入网络请求工具
import { HttpClient } from '@angular/common/http';
import { Subscription } from 'rxjs';
import { cloneDeep } from 'lodash-es';
import { DialogService } from '@app/core/services/dialog.service';
import { levelName } from './plan-navigation';
import { EquipmentFeed } from './equipment-feed';
import { HttpService, webApis } from '@app/core/services/http.service';
import { I18nService } from '@app/core/services/i18n.service';
import { RouterService } from '@app/core/services/router.service';
import { SignalrService } from '@app/core/services/signalr.service';
import { ThemeService } from '@app/core/services/theme.service';
import { onPageParked } from '@app/core/strategies/page-parked';
import { DailyTasksComponent } from '../daily-tasks/daily-tasks.component';
import { ToastService } from '@app/core/services/toast.service';
import { ActionResult } from '@app/shared/components/action-button/action-button.component';
import { MonitorCanvas, MonitorCanvasTheme } from './monitor.canvas';
import { monitorRead, readIssue, requireItems } from './monitor-read';
import { mapTokens, MapColors } from './monitor.plan3d';
import { buildFloor, FloorMap, FloorVehicle, cellId, kernelRoute, railCarPosition, railCarWorldCenter, vehicleDisplayState } from './floor-map';
import { FloorComponent } from './floor.component';
import { FloorTraffic } from './floor-traffic';
import { GalaxisFeedback } from './galaxis-feedback';
import { allowedRgv, galaxisKind, isRgvKind, liftCells, objectData, placedRgvRaw, stableVehicleState, validDeviceId } from './monitor-fleet';
import { WarehouseCapacity } from './capacity';
import { MonitorErrorComponent } from './error/error.component';
import { MonitorInstructComponent } from './instruct/instruct.component';
import { MonitorScannerComponent } from './scanner/scanner.component';
import { MonitorBinComponent } from './bin/bin.component';
import { VehicleControllerComponent } from './vehicle-controller/vehicle-controller.component'; // yzc - 车辆遥控器
import { MoveVehicleComponent } from './move-vehicle.component';
import { MockWmsTaskApi } from '../task-center/api/mock-wms-task.api';
import { normalizeVehicles } from '../task-center/api/normalizers';
import type { MockWmsTaskDialogData } from '../task-center/models/mock-wms-task.model';
import { MockWmsTaskDialogComponent } from '../task-center/ui/components/mock-wms-task-dialog.component';
import { executeManualLift, ManualLiftAction } from './manual-lift';
import { TaskWait, resultOf } from '../task-center/models/task-center.models';
import { TASK_WAIT_KEY } from '../task-center/models/status-meta';
import { failureResult, isUnconfirmed } from '@app/shared/utilities/request-outcome';
import { formatRegisterAllSummary } from './register-all-summary';
import { InstructionConfig } from '../device-core/instruction.config';

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  standalone: false,
  selector: 'app-device-monitor',
  templateUrl: './monitor.component.html',
  styleUrls: ['./monitor.component.scss'],
  queries: {
    _canvas: new ViewChild('$canvas'),
    _mapCard: new ViewChild('$mapCard')
  }
})
export class MonitorComponent implements AfterViewInit, OnDestroy {

  @ViewChild(AttentionComponent) private attention?: AttentionComponent;
  @ViewChild(DailyTasksComponent) private dailyTasks?: DailyTasksComponent;
  private readonly zone = inject(NgZone);
  private readonly change = inject(ChangeDetectorRef);
  /** 已离开但保留着：画面与轮询停下，只有实时推送继续更新车辆和货位 */
  public parked = false;
  private themeStale = false;
  private readsFailed = false;
  private readonly attentionLink = inject(AttentionLink);
  private readonly mockWmsTaskApi = inject(MockWmsTaskApi);
  private readonly onDestroy = inject(DestroyRef);
  private pendingFocus?: Extract<Jump, {kind:'queue'|'map'}>;
  private hubReady = false;
  private focusUntil = 0;
  private initialised = false;

  ngOnInit(): void {
    this.attentionLink.bind(['queue','map'], this.onDestroy, target => {
      this.pendingFocus = target;
      this.focusUntil = performance.now()+12000;
      if (this.initialised && target.kind === 'map' && this._layer?.selected < 0) {
        this._switchToPendingMapFloor();
      }
      this.consumeFocus();
    });
  }

  /** 带车辆定位意图进入监控页时，先直接切入目标楼层 2D 平面图，避免先闪 3D 透视图。 */
  private _switchToPendingMapFloor(): boolean {
    const target = this.pendingFocus;
    if (target?.kind !== 'map' || !this._visual?.layout || !this._layer?.items?.length) return false;
    const rawTier = target.tier ?? this._vehicleCoordinate(this._vehicles[target.id]?.raw)?.tier;
    const tier = Number(rawTier);
    const targetIndex = Number.isInteger(tier) ? tier - 1 : -1;
    if (targetIndex < 0 || targetIndex >= this._layer.items.length) return false;
    if (buildFloor(this._visual.layout, targetIndex, id => this._visual.deviceInfo(id), this.original) === null) {
      return false;
    }
    this.layerChanged(targetIndex);
    if (this.floorFleet.some(v => v.id === target.id)) {
      this.inspectFloor(target.id);
    }
    return true;
  }

  private consumeFocus() {
    const target = this.pendingFocus;
    if (!target || !this.initialised || !this._alive) return;
    if (target.kind === 'queue') {
      this.pendingFocus = undefined;
      requestAnimationFrame(() => {if (this._alive) this.attention?.open();});
    } else if (this.findVehicle(target.id)) {
      this.pendingFocus = undefined;
    } else if (performance.now() >= this.focusUntil || this._pickMode) {
      this.pendingFocus = undefined;
      this._toastService.warn('没有可核实的新报位，未切换车辆。');
    } else {
      setTimeout(() => { if (this.pendingFocus === target) this.consumeFocus(); },350);
    }
  }

  readonly attentionFleet = (): Fleet => {
    const connected = this.hubReady && !this._loading && !this.loadIssue;
    const area = this._scope?.selected ?? -1;
    const points = (this._visual?.rgvDevices ?? []).map(v => {
      const id = String(v.id), raw = this._vehicles[id]?.raw;
      const report = this.liftFeedback.readPosition(id);
      const at = this._vehicleCoordinate(report);
      const displayed = this._vehicleCoordinate(raw);
      const cell = at?.bay && at.row ? cellId(at.tier,at.bay,at.row) : '';
      const state = this._vehicles[id]?.state?.toLowerCase() ?? 'unknown';
      // 旧表和缓存坐标不能替代新的连续报位；不将链路中断当成全车离线。
      const fresh = connected && !['disabled','offline','unknown'].includes(state)
        && report?.state===state && !!cell && at.tier===displayed?.tier
        && at.bay===displayed.bay && at.row===displayed.row;
      return {id,cell,state,fresh};
    });
    return {points,connected,picking:this._pickMode,area};
  };

  readonly findVehicle = (id:string): boolean => {
    const fleet = this.attentionFleet();
    if (!fleet.connected || fleet.picking || fleet.points.filter(x=>x.id===id).length!==1) return false;
    const at = fleet.points.find(p=>p.id===id && p.fresh && p.cell);
    const index = at ? Number(at.cell.split('-')[0])-1 : -1;
    if (index<0 || index>=this._layer.items.length) return false;
    const map = this.floor?.tier === index+1 ? this.floor :
      buildFloor(this._visual.layout,index,k=>this._visual.deviceInfo(k),this.original);
    if (!map?.cells.has(at.cell)) return false;
    this.layerChanged(index);
    if (!this.floorVehicles.some(v=>v.id===id && v.cell===at.cell)) return false;
    this.inspectFloor(id);
    let remaining = 8;
    const focus = () => {
      if (!this._alive || this._device?.id !== id || this._pickMode || this.floor?.tier !== index+1) return;
      if (!this.floorView?.focusVehicle(id) && --remaining>0) requestAnimationFrame(focus);
    };
    requestAnimationFrame(focus);
    return true;
  };

  public readonly liftFeedback = new GalaxisFeedback(id => this.zone.run(() => this._expireVehicle(id)));
  public vehicleTask: {
    vehicleId: string;
    taskLabel: string;
    kindLabel: string;
    statusLabel: string;
    tone: 'normal' | 'hold' | 'error' | 'done';
    startCell: string;
    endCell: string;
    relativeTaskNo?: string;
    barcode?: string;
    blockerText?: string;
    etaText?: string;
    flowJump?: { source: 'kernel' | 'manual'; id: string };
  } | null = null;
  public vehicleTaskLoading = false;
  /** 选中的车上的提示：充电去不了、停在桩上没充电；没有为空 */
  public vehicleWait: TaskWait | null = null;
  public readonly waitKey = TASK_WAIT_KEY;
  private _vehicleTaskTimer: any;
  private _vehicleTaskSeq = 0;
  private _instruction: InstructionConfig;
  private _canvas: ElementRef;
  private _mapCard: ElementRef;
  private _visual: MonitorCanvas;
  private _equipment?: EquipmentFeed;
  public simEquipment = '';
  private _theme: MonitorCanvasTheme;
  private _subscription: Subscription;
  private _state: any;
  private _scope: { items: any[], selected: number };
  private _layer: { items: any[], selected: number };
  private _devices: any;
  private _device: any;
  private _alive: boolean;
  private _hub: any;
  private _loading: boolean;
  private _scopeRead = 0;
  public loadIssue = '';
  public liftAction: ManualLiftAction | null = null;
  private _liftVehicle: number | string | null = null;
  private _pendingBroadcast: any;
  // 四向车最近一次推送的数据：新协议数据不变时不推送，切换区域重绘后靠它恢复状态，不能按离线显示
  private _rgvLive: { [id: string]: any } = {};
  // yzc - 选点建任务状态
  private _pickMode: boolean;
  public pickType: 'conveyor' | 'bin' | 'elevator' = 'conveyor';
  public readonly pickTypes = ['conveyor', 'bin', 'elevator'] as const;
  private _pickStart: string;
  private _pickHint: string;
  private _vehicles: { [id: string]: any } = Object.create(null);
  private _scopeRgv = new Set<string>();
  private _galaxisRgv = new Set<string>();
  private _legacyRgv = new Set<string>();
  private _railCarIns = new Map<string, { number: number; target: string; type: string }>();
  private _fleetMap = new Map<number, FloorMap | null>();
  public floor: FloorMap | null = null;
  public disabledChargers: string[] = [];
  private chargerPending = false;
  public get has3D(): boolean { return !!this._visual?.has3D; }
  public floorVehicles: FloorVehicle[] = [];
  public floorFleet: {id: string, cell: string}[] = [];
  public get floorOpen(): boolean { return this.asideVisible; }
  public set floorOpen(value: boolean) {
    if (value) {
      this._asideOpen = true;
    } else {
      this._asidePinned = false;
      this._asideOpen = false;
    }
    this._saveAsideState();
  }
  public original = false;
  public readonly capacity = new WarehouseCapacity();
  public get loadedCells(): Set<string> { return this.capacity.loaded; }
  @ViewChild(FloorComponent) private floorView?: FloorComponent;
  public get pickStart(): string { return this._pickStart; }
  private _tasks: any[] | null = null;
  private _taskRead = 0;
  private _taskFailed = false;
  private _dashboardTimer: any = null;
  private _fullscreen = false;
  private _mapFullscreen = false;
  private _asidePinned = true;
  private _asideOpen = true;
  private _layerBefore3DFullscreen: number = null;
  private _fullscreenHandler = () => {
    const fullscreenElement = document.fullscreenElement;
    const mapFullscreen = !!this._mapCard && fullscreenElement === this._mapCard.nativeElement;
    const wasMapFullscreen = this._mapFullscreen;
    this._fullscreen = !!fullscreenElement;
    this._mapFullscreen = mapFullscreen;
    if (wasMapFullscreen && !mapFullscreen && this._layerBefore3DFullscreen !== null) {
      // yzc - 退出 3D 全屏后恢复进入前的楼层
      const previous = this._layerBefore3DFullscreen;
      this._layerBefore3DFullscreen = null;
      setTimeout(() => this.layerChanged(previous));
    }
  };

  constructor(
    private _dialogService: DialogService,
    private _httpService: HttpService,
    private _i18nService: I18nService,
    private _routerService: RouterService,
    private _signalrService: SignalrService,
    private _themeService: ThemeService,
    private _toastService: ToastService,
    private _httpClient: HttpClient
  ) {
    this._alive = true;
    this._loading = true;
    // yzc - 选点建任务初始状态
    this._pickMode = false;
    this._pickStart = null;
    this._pickHint = null;
    this._visual = new MonitorCanvas(_httpClient, this.zone, _i18nService);
    onPageParked(this, () => this._park(), () => this._resume());
    this._visual.on('inspect', (e: any) => this.detail(e));
    this._visual.on('charger', (cell: string) => this.inspectCharger(cell));
    // 透视图里点楼层牌，直接进入该层平面图
    this._visual.on('floorclick', (index: number) => this.layerChanged(index));
    // yzc - 状态色统一从 --state-* 读取，不再按 light/dark 写死
    this._state = {
      loaded: { name: null, color: null, index: -1 }, // 载物
      idle: { name: 'routes.device.monitor.states.idle', color: null, index: 0 }, // 空闲
      running: { name: 'routes.device.monitor.states.running', color: null, index: 1 }, // 运行
      charging: { name: 'routes.device.monitor.states.charging', color: null, index: 2 }, // 充电
      hand: { name: 'routes.device.monitor.states.hand', color: null, index: 3 }, // 手动
      finished: { name: 'routes.device.monitor.states.finished', color: null, index: 4 }, // 完成
      error: { name: 'routes.device.monitor.states.error', color: null, index: 5 }, // 故障
      offline: { name: 'routes.device.monitor.states.offline', color: null, index: 6 }, // 离线
      disabled: { name: 'routes.device.monitor.states.disabled', color: null, index: 7 } // 停用
    };
    this._instruction = new InstructionConfig();
    try {
      const savedPinned = localStorage.getItem('monitor.aside.pinned');
      if (savedPinned === '0') {
        this._asidePinned = false;
      }
      const savedOpen = localStorage.getItem('monitor.aside.open');
      this._asideOpen = this._asidePinned ? true : savedOpen === '1';
    }
    catch {
      this._asidePinned = true;
      this._asideOpen = true;
    }
  }

  public reloadMonitor(): void {
    if (this.loadIssue && !this._loading) window.location.reload();
  }

  ngAfterViewInit(): void {
    this._subscription = this._themeService.onchange.subscribe(() => {
      // yzc - 等待根节点主题类更新完成后再读变量
      setTimeout(() => this._applyTheme());
    });
    document.addEventListener('fullscreenchange', this._fullscreenHandler);
    void this._start();
  }

  private _applyTheme(): void {
    if (!this._alive || this.loadIssue || !this._visual.scope.length) return;
    // 离开文档后读不到主题变量，回来再换
    this.themeStale = this.parked;
    if (this.parked) return;
    this._theme = this._readCanvasTheme();
    this._applyStateColors();
    this._visual.theme(this._theme);
  }

  private _park(): void {
    this.parked = true;
    if (this._pickMode) this.cancelPickTaskMode(false);
    this._visual.pause();
    this._stopPolling();
    this._equipment?.restart();
    // 页面已脱离变更检测，主动通知一次，让平面图停掉路线轮询
    this.change.detectChanges();
  }

  private _resume(): void {
    this.parked = false;
    if (this.loadIssue) {
      this.loadIssue = '';
      this._loading = true;
      this._visual.resume();
      void this._start();
      return;
    }
    if (this.themeStale) this._applyTheme();
    this._visual.resume();
    void this.dailyTasks?.refresh();
    this._pollRoute();
    if (this._loading) return;
    if (this.readsFailed) {
      // 上次有数据没读到，不能一直留着残缺的画面，按首次进入重读
      const index = this._scope.selected;
      this._scope.selected = -1;
      void this.scopeChanged(index);
      return;
    }
    if (this.capacity.summary().status === 'error') void this.refreshCapacity();
    this._loadDashboardData();
    void this._syncOverview();
    if (this._device?.type === 'rgv') void this._loadVehicleTask(String(this._device.id));
    this._equipment?.restart();
  }

  private _pollRoute(): void {
    clearInterval(this._routeTimer);
    if (!this.parked) this._routeTimer = setInterval(this._syncOverview, 3000);
  }

  private _stopPolling(): void {
    clearInterval(this._routeTimer);
    clearTimeout(this._dashboardTimer);
    clearTimeout(this._vehicleTaskTimer);
  }

  private async _start(): Promise<void> {
    try {
      this._theme = this._readCanvasTheme();
      this._applyStateColors();
      // 重试时地图可能已经读到，画布不能建两次
      if (!this._visual.scope.length) await this._visual.init(this._canvas, this._theme);
    } catch (err) {
      if (this._alive) {
        this._loading = false;
        this.loadIssue = readIssue(err, 'shared.notification.mapReadFailed', this._i18nService, this._toastService);
      }
      return;
    }
    if (!this._alive) return;
    this._scope = { items: this._visual.scope, selected: -1 };
    this._layer = { items: this._visual.layer, selected: -1 };
    await this.scopeChanged(0);
    if (!this._alive || this.loadIssue || this._loading) return;
    this._pollRoute();
    // 换区域失败后的重试：推送和仿真接收已经在运行，不再建第二份
    if (this.initialised) return;
    // The optional v1 receiver belongs to one three-level commissioning layout.
    // Never paint a 3-floor replay onto another site merely because some equipment IDs overlap.
    if (webApis['equipmentSimulation'] === 'v1' && !this._visual.supportsV1Equipment()) {
      this.simEquipment = '机电仿真 · 站点不匹配';
    } else if (webApis['equipmentSimulation'] === 'v1') {
      this._equipment = new EquipmentFeed(this._httpClient,
        () => this._alive && !this.parked && this._scope?.selected === 0 && this._layer?.selected === -1 && this.has3D,
        frame => {
          this.simEquipment = frame['15001'] ? '机电仿真 · 已同步' : '机电仿真 · 状态未知';
          this._visual?.refreshEquipment(frame);
        });
      this._equipment.start();
    }
    await this.connect();
    if (!this._alive) return;
    this.initialised = true;
    this.consumeFocus();
  }

  ngOnDestroy(): void {
    this._alive = false;
    this.hubReady = false;
    this._railCarIns.clear();
    this._equipment?.stop();
    this._stopPolling();
    document.removeEventListener('fullscreenchange', this._fullscreenHandler);
    if (this._visual) {
      this._visual.dispose();
      this._visual = null;
    }
    this.liftFeedback.clear();
    this.capacity.connected(false);
    this._hub?.stop();
    this._subscription?.unsubscribe();
  }

  /**
   * yzc - 从主题根节点读取 --canvas-* / --state-*，供画布和面板共用
   */
  private _readCanvasTheme(): MonitorCanvasTheme {
    // 监控页配色由根节点 .map-stage 提供
    const style = window.getComputedStyle(this._mapCard?.nativeElement ?? document.body);
    const read = (name: string, fallback: string) => (style.getPropertyValue(name) || fallback).trim();
    const state: { [key: string]: string } = {};
    for (const key in this._state) {
      state[key] = read(`--state-${key}`, this._state[key].color || '');
    }
    return {
      font: read('--canvas-font', '#1f1f1f'),
      line: read('--canvas-line', '#999999'),
      infra: read('--canvas-infra', '#808080'),
      axis: read('--canvas-axis', '#8c8c8c'),
      tooltipBg: read('--canvas-tooltip-bg', 'rgba(0, 0, 0, .75)'),
      tooltipText: read('--canvas-tooltip-text', '#ffffff'),
      map: Object.fromEntries(Object.entries(mapTokens).map(([key, value]) => [key, read(`--map-${key}`, value)])) as MapColors,
      state
    };
  }

  public get spread(): boolean {
    return !!this._visual?.spread;
  }

  public setSpread(value: boolean): void {
    this._visual.spread = value;
  }

  public resetView(): void {
    this._visual.panoramic();
  }

  private _routeTimer: any = null;
  private _routeBusy = false;

  /**
   * 透视图的选中框与指令路线：数据、裁剪规则与单层平面图相同，单层时由平面图自己绘制
   */
  private _syncOverview = async (): Promise<void> => {
    if (!this._alive || this.parked || !this._visual || this._loading || this.loadIssue || document.hidden || this._routeBusy) return;
    const id = this._device ? String(this._device.id) : null;
    this._visual.select(id);
    const data = this._vehicles[id], at = this._vehicleCoordinate(data?.raw);
    const state = id && this.vehicleState(id);
    if (this._layer.selected >= 0 || !data || !at?.bay || !at.row || ['disabled', 'offline'].includes(state)) {
      this._visual.route(-1, null);
      return;
    }
    this._routeBusy = true;
    try {
      const response: any = await this._httpService.get('kernel/route', { rmsId: id });
      const map = this._visual?.planMap(at.tier - 1);
      if (!map || String(this._device?.id) !== id) return;
      const car = { id, cell: cellId(at.tier, at.bay, at.row), state, loaded: !!data.loaded, x: 0, y: 0 };
      this._visual.route(at.tier - 1, kernelRoute(map, car, Array.isArray(response?.steps) ? response : null));
    }
    catch {
      this._visual?.route(-1, null);
    }
    finally {
      this._routeBusy = false;
    }
  }

  private _applyStateColors(): void {
    const style = window.getComputedStyle(this._mapCard?.nativeElement ?? document.body);
    for (const key in this._state) {
      this._state[key].color = style.getPropertyValue(`--state-${key}`).trim();
    }
  }

  /**
   * yzc - 大屏右侧车辆列表，来自 3d.json 中 type = rgv 的设备并按 id 排序
   */
  public get vehicles(): any[] {
    return this.floor ? this.floorFleet : this._visual?.rgvDevices ?? [];
  }

  // yzc - getter 每次返回新对象，ngFor 按 id/key 复用 DOM，避免每次变更检测都重建
  public trackById = (_: number, item: any) => item?.id;
  public trackByKey = (_: number, item: any) => item?.key;

  public levelLabel(item: unknown, index: number): string {
    return levelName(item, index, this._i18nService);
  }

  public get capacityTier(): number | null {
    return this.floor?.tier ?? this._visual?.perspectiveTier ?? null;
  }

  public get onlineTotal(): number {
    return this.vehicles.length;
  }

  public stateCount(state: string): number {
    return this.vehicles.filter(item => this.vehicleState(item.id) === state).length;
  }

  public get metrics(): { running: number, tasks: number | null } {
    return {
      running: this.vehicles.filter(item => this.vehicleState(item.id) === 'running').length,
      tasks: this._tasks?.length ?? null
    };
  }

  public get legendItems(): any[] {
    return Object.keys(this._state)
      .filter(key => this._state[key].index >= 0)
      .sort((a, b) => this._state[a].index - this._state[b].index)
      .map(key => ({
        key,
        name: this._state[key].name,
        color: this._state[key].color,
        count: this.vehicles.filter(item => this.vehicleState(item.id) === key).length
      }));
  }

  public get taskTypeSummary(): string {
    if (!this._tasks) return this._i18nService.translate(this._taskFailed
      ? 'shared.notification.taskReadFailed' : 'shared.notification.taskReading');
    const counts: { [key: string]: number } = {};
    this._tasks.forEach(item => {
      const key = this.taskTypeLabel(item);
      counts[key] = (counts[key] || 0) + 1;
    });
    return Object.keys(counts)
      .map(key => `${this._i18nService.translate(key)} ${counts[key]}`)
      .join(' · ') || '--';
  }

  public get isFullscreen(): boolean {
    return this._fullscreen;
  }

  public get isMapFullscreen(): boolean {
    return this._mapFullscreen;
  }

  public get asidePinned(): boolean {
    return this._asidePinned;
  }

  public get asideVisible(): boolean {
    return this._asidePinned || this._asideOpen;
  }

  public toggleAsideVisible(): void {
    if (this.asideVisible) {
      this.collapseAside();
    }
    else {
      this._asideOpen = true;
      this._saveAsideState();
    }
  }

  public collapseAside(): void {
    this._asidePinned = false;
    this._asideOpen = false;
    this._saveAsideState();
  }

  public toggleAsidePin(): void {
    this._asidePinned = !this._asidePinned;
    if (this._asidePinned) {
      this._asideOpen = true;
    }
    this._saveAsideState();
  }

  private _saveAsideState(): void {
    try {
      localStorage.setItem('monitor.aside.pinned', this._asidePinned ? '1' : '0');
      localStorage.setItem('monitor.aside.open', this._asideOpen ? '1' : '0');
    }
    catch {
      // 忽略本地存储不可用
    }
  }

  public vehicleData(id: string): any {
    return this._vehicles[id];
  }

  public vehicleState(id: string): string {
    return vehicleDisplayState(this._vehicles[id]);
  }

  public vehicleStateLabel(id: string): string {
    return `routes.device.monitor.states.${this.vehicleState(id)}`;
  }

  public vehicleStateColor(id: string): string {
    return (this._state[this.vehicleState(id)] || this._state.idle).color;
  }

  public vehiclePosition(id: string): string {
    return this.formatCoord(this._vehicles[id]?.raw);
  }

  public vehicleCurrentCell(id: string): string {
    const raw = this._vehicles[id]?.raw;
    return raw?.currentCell || this.formatCoord(raw);
  }

  public vehiclePlcCell(id: string): string {
    const raw = this._vehicles[id]?.raw;
    return raw?.realCell || this.formatCoord(raw);
  }

  public vehicleBattery(id: string): number {
    const value = Number(this._vehicles[id]?.raw?.BatteryStatus);
    return Number.isFinite(value) ? Math.max(0, Math.min(100, value)) : 0;
  }

  public vehicleBatteryText(id: string): string {
    const value = Number(this._vehicles[id]?.raw?.BatteryStatus);
    return Number.isFinite(value) ? `${Math.round(value)}%` : '--';
  }

  // 当前报警：车报的故障码 + 协议说明；taskResult 4 = 定位异常；异常但没有故障码按 -1 显示
  public vehicleErrorText(id: string): string {
    const vehicle = this._vehicles[id], raw = vehicle?.raw;
    if (!vehicle || vehicle.state === 'offline' || vehicle.state === 'disabled') return '';
    const label = (code: string) => {
      const key = `routes.device.types.fourWayVehicle.error.${code}`;
      const text = this._i18nService.translate(key);
      return text && text !== key ? text : '';
    };
    const alarms = String(raw?.ErrorList ?? '').split(';').filter(code => code)
      .map(code => label(code) ? `${code}：${label(code)}` : code);
    if (Number(raw?.taskResult) === 4) alarms.push(label('relocate'));
    if (!alarms.length && vehicle.state === 'error') alarms.push(label('-1'));
    return alarms.join('；');
  }

  // yzc - 非车辆设备（输送线等）详情用：状态取设备自身数据，禁用优先
  public deviceStateKey(): string {
    const data = this._device?.data;
    return data?.enabled === false ? 'disabled' : (data?.state || 'offline').toLowerCase();
  }

  public deviceStateColor(): string {
    return (this._state[this.deviceStateKey()] || this._state.idle).color;
  }

  public deviceTitleName(device: any): string {
    const model = this._visual?.deviceInfo(device?.id)?.model ??
      this.floor?.equipment.find(u => u.id === device?.id)?.model;
    if (model === 'dispenser') {
      return 'routes.device.monitor.dispenserName';
    }
    return `routes.device.types.${device?.logicType}.name`;
  }

  // yzc - 设备故障码 + 协议翻译（routes.device.types.<类型>.error.<码>）
  public deviceErrorText(): string {
    const error = this._device?.data?.error;
    if (error === undefined || error === null || error === '' || error === 0 || error === '0') {
      return '';
    }
    const key = `routes.device.types.${this._device.logicType}.error.${error}`;
    const text = this._i18nService.translate(key);
    return text && text !== key ? `${error}：${text}` : `${error}`;
  }

  // yzc - PLC 原始字段只显示有翻译的项（如 开关/动作），避免把内部字段全部铺出来
  public deviceRawItems(): { label: string, value: any }[] {
    const raw = this._device?.data?.raw;
    if (!raw || typeof raw !== 'object') {
      return [];
    }
    return Object.keys(raw)
      .map(key => {
        const i18nKey = `routes.device.types.${this._device.logicType}.state.${key}`;
        const label = this._i18nService.translate(i18nKey);
        return label && label !== i18nKey ? { label, value: raw[key] ?? '--' } : null;
      })
      .filter(item => !!item);
  }

  public vehicleDetail(id: string): any {
    return {
      id,
      type: 'rgv',
      logicType: 'rgv',
      data: this._vehicles[id] || { state: 'offline' }
    };
  }

  public taskTypeLabel(item: any): string {
    return `routes.device.vehicle.control.types.${item?.type ?? ''}`;
  }

  public toggleFullscreen(): void {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.();
    }
    else {
      document.exitFullscreen?.();
    }
  }

  // yzc - 地图卡片直接全屏，并自动切到 3D 透视视图
  public toggle3DFullscreen = async (): Promise<void> => {
    const element = this._mapCard?.nativeElement as HTMLElement;
    if (!element) {
      return;
    }
    if (this._mapFullscreen) {
      await document.exitFullscreen?.();
      return;
    }
    this._layerBefore3DFullscreen = this._layer?.selected ?? -1;
    this.layerChanged(-1);
    try {
      await element.requestFullscreen?.();
    }
    catch {
      // yzc - 浏览器拒绝全屏时保留 3D 视图，避免页面停在错误状态
      this._layerBefore3DFullscreen = null;
    }
  };

  public get state() {
    return this._state;
  }

  public get scope() {
    return this._scope;
  }

  public get layer() {
    return this._layer;
  }

  public get device() {
    return this._device;
  }

  public get loading() {
    return this._loading;
  }

  public scopeChanged = async (index: number) => {
    if (!this._alive || !this._scope || index === this._scope.selected || this.loadIssue) return;
    const seq = ++this._scopeRead;
    const current = () => this._alive && seq === this._scopeRead;
    this._loading = true;
    this.readsFailed = false;
    let stage = 'shared.notification.mapReadFailed';
    try {
      this._device = null;
      this.floor = null;
      this.floorVehicles = [];
      this.floorFleet = [];
      this.capacity.reset(null);
      if (this._pickMode) this.cancelPickTaskMode(false);
      await this._visual.draw(this._scope.selected = index);
      if (!current()) return;
      this.capacity.reset(this._visual.layout);
      this._layer.items = this._visual.layer;
      this._layer.selected = -1;
      // 默认横向铺开：排多的地图旋转，列多的地图按原向
      this.original = !this._visual.wide;
      this._devices = Object.create(null);
      this._vehicles = Object.create(null);
      this._rgvLive = Object.create(null);
      this._scopeRgv = new Set(this._visual.rgvDevices.map(d => String(d.id)));
      this._galaxisRgv.clear();
      this._legacyRgv.clear();
      this._fleetMap.clear();
      this.liftFeedback.clear();
      this._liftCells.clear();
      this._liftOccupied.clear();
      this._liftCargoSince.clear();
      this._railCarIns.clear();
      for (const id of this._scopeRgv) this._vehicles[id] = { state: 'offline', enabled: false, positionUnknown: true };
      try {
        const res: any = await this._httpService.get('devices', undefined, monitorRead);
        if (!current()) return;
        requireItems(res);
        const data = Object.create(null);
        for (const item of res.items) {
          if (!objectData(item) || !validDeviceId(item.id)) continue;
          const id = String(item.id);
          const mapType = this._visual.deviceInfo(id)?.type;
          const rgv = mapType !== 'railCar' && (isRgvKind(item.type) || this._scopeRgv.has(id));
          if (rgv && !this._allowsRgv(id, item.type)) continue;
          this._devices[id] = { type: rgv ? 'Rgv' : typeof item.type === 'string' ? item.type : mapType ?? '' };
          let raw: any = {};
          try { raw = typeof item.data === 'string' ? JSON.parse(item.data) : item.data; } catch { /* incompatible device payload */ }
          if (!objectData(raw)) raw = {};
          const status = {
            raw, loaded: item.loaded, state: typeof item.state === 'string' ? item.state.toLowerCase() : 'offline',
            error: item.error, instruction: item.instruction, enabled: item.enabled !== undefined ? item.enabled : true
          };
          // 单叉轨道车（railCar）独立于四向车列表，但保留后端真实上报的 raw/loaded/state 供 2D/3D 视图驱动
          if (mapType === 'railCar') {
            this._syncRailCarInstruction(id, status);
            data[id] = status;
            continue;
          }
          if (mapType === 'elevator') for (const cell of liftCells(item.parameter)) this._liftCells.set(cell, id);
          if (!rgv) { data[id] = status; continue; }
          if (galaxisKind(raw)) this._galaxisRgv.add(id);
          else if (isRgvKind(item.type)) this._legacyRgv.add(id);
          data[id] = this._vehicles[id] = { ...status, ...this._placeRgv(raw), state: 'offline' };
        }
        this._applyLiftCargo(data);
        this._visual.refresh(data, false);
      } catch (err) {
        if (!current()) return;
        this.readsFailed = true;
        readIssue(err, 'shared.notification.devicesReadFailed', this._i18nService, this._toastService);
      }
      await this.refreshCapacity();
      if (!current()) return;
      try { await this._applyVehiclePositions(seq); }
      catch (err) {
        if (!current()) return;
        this.readsFailed = true;
        readIssue(err, 'shared.notification.positionsReadFailed', this._i18nService, this._toastService);
      }
      if (!current()) return;
      stage = 'shared.notification.mapReadFailed';

      // yzc - 大屏首次进入时默认选中第一台四向车，右侧详情区保持饱满
      if (!this._device && this.vehicles.length) {
        this._device = this.vehicleDetail(this.vehicles[0].id);
        void this._loadVehicleTask(String(this._device.id), true);
      }

      if (this._pendingBroadcast) {
        this._applyBroadcast(this._pendingBroadcast, false);
        this._pendingBroadcast = null;
      }

      const switchedToMap = this._switchToPendingMapFloor();
      if (!switchedToMap && !this.has3D) {
        const firstFloor = this._layer.items.findIndex((_, index) =>
          buildFloor(this._visual.layout, index, id => this._visual.deviceInfo(id), this.original) !== null);
        if (firstFloor >= 0) this.layerChanged(firstFloor);
      }

      // yzc - 等设备和实时坐标就绪后再定焦，确保初始画面包含全部设备且居中
      this._visual.fit();
      this._loadDashboardData();
      this._visual.visible(this._layer.selected);
      this._equipment?.restart();
    } catch (err) {
      if (current()) this.loadIssue = readIssue(err, stage, this._i18nService, this._toastService);
      return;
    } finally {
      if (current()) this._loading = false;
    }
    this._syncOverview();
  }

  private updateFloorVehicles(selectFirst = false): void {
    if (!this.floor) return;
    const map = this.floor;
    // 单叉轨道车（type: railCar）独立于四向车列表，按后端上报的连续 mm 测距（或离散列号）同步沿轨位置
    let railUpdated = false;
    for (const rcar of map.railCars) {
      const center = railCarWorldCenter(rcar.data?.data?.raw, rcar);
      if (center !== null) {
        const p = railCarPosition(rcar, center);
        if (rcar.x !== p.x || rcar.y !== p.y) {
          rcar.x = p.x;
          rcar.y = p.y;
        }
      }
      railUpdated = true;
    }
    if (railUpdated) this.floorView?.refreshView();
    this.floorFleet = [];
    this.floorVehicles = Object.keys(this._vehicles).sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).flatMap(id => {
      const { raw, loaded } = this._vehicles[id] || {};
      const coordinate = this._vehicleCoordinate(raw);
      // 已定位到其他层的不进本层；当前层但缺格码、以及完全缺坐标的车仍保留在列表中标记待定位
      if (coordinate && coordinate.tier !== map.tier) return [];
      const cell = coordinate?.bay > 0 && coordinate?.row > 0 ? cellId(coordinate.tier, coordinate.bay, coordinate.row) : '';
      const point = cell ? map.cells.get(cell) : null;
      this.floorFleet.push({ id, cell: point?.id || '' });
      if (!point) return [];
      return [{ id, cell: point.id, x: point.x, y: point.y, state: this.vehicleState(id), loaded: !!loaded }];
    });
    if (this._device?.type === 'rgv') {
      const id = String(this._device.id);
      if (this.floorFleet.some(v => v.id === id)) this._device.data = this._vehicles[id];
      else this._device = null;
    }
    if (selectFirst && !this._device && this.floorFleet.length) {
      this._device = this.vehicleDetail(this.floorVehicles[0]?.id ?? this.floorFleet[0].id);
    }
  }

  public get floorUnlocated(): number {
    return this.floorFleet.filter(vehicle => !vehicle.cell).length;
  }

  // 车辆坐标优先取结构化字段，再兼容 01-02-03 格码和只有当前层的旧数据
  private _vehicleCoordinate(raw: any): { tier: number, bay: number, row: number } | null {
    const tier = Number(raw?.Tier);
    const bay = Number(raw?.Bay);
    const row = Number(raw?.Row);
    if (Number.isInteger(tier) && tier > 0) {
      return {
        tier,
        bay: Number.isInteger(bay) && bay > 0 ? bay : 0,
        row: Number.isInteger(row) && row > 0 ? row : 0
      };
    }
    for (const code of [raw?.realCell, raw?.currentCell]) {
      const parts = String(code || '').split('-').map(Number);
      if (parts.length === 3 && parts.every(n => Number.isInteger(n) && n > 0)) {
        return { tier: parts[0], bay: parts[1], row: parts[2] };
      }
    }
    const layer = Number(raw?.currentLayer);
    return Number.isInteger(layer) && layer > 0 ? { tier: layer, bay: 0, row: 0 } : null;
  }

  public get floorTall(): boolean {
    return !!this.floor && this.floor.height > this.floor.width;
  }

  public rotateFloor(): void {
    this.original = !this.original;
    this.floor = buildFloor(this._visual.layout, this._layer.selected, id => this._visual.deviceInfo(id), this.original);
    this.updateFloorVehicles();
  }

  public inspectFloor(id: string): void {
    const vehicle = this.floorFleet.find(v => v.id === id);
    const info = vehicle ? this.vehicleDetail(id) :
      [...(this.floor?.railCars ?? []), ...(this.floor?.equipment ?? []), ...(this.floor?.scanners ?? [])].find(u => u.id === id)?.data;
    if (info) this.detail(info);
  }

  // 充电位按格码停用 / 启用，状态以调度内核为准：先读当前状态，再让操作员确认切换
  public async inspectCharger(cell: string): Promise<void> {
    if (this.pickMode || this.chargerPending || !/^\d{2}-\d{2}-\d{2}$/.test(cell)) return;
    this.chargerPending = true;
    try {
      const disabled = (await this.readDisabledChargers(Number(cell.slice(0, 2)))).includes(cell);
      const t = (key: string) => this._i18nService.translate('routes.device.monitor.' + key, { cell });
      if (!await this._dialogService.confirm(t(disabled ? 'chargerEnableConfirm' : 'chargerDisableConfirm'), { okText: t(disabled ? 'enable' : 'disable') })) return;
      const action = disabled ? 'EnableCharger' : 'DisableCharger';
      try {
        const res: any = await this._httpService.post('kernel/manual', { action, cell, reason: '监控页操作' });
        if (res?.done !== true) throw { error: res };
        this._toastService.success(res.message);
      } catch (e: any) {
        if ([401, 403, 419].includes(Number(e?.status))) return;
        // 后端拒绝时原因在 attemptedValue；没有原因就是结果不明（超时、断网），提示先核对状态
        const detail = [e?.error?.message, e?.error?.attemptedValue].find(v => typeof v === 'string' && v.trim());
        this._toastService.fail([t('chargerFailed'), detail || t('chargerUnconfirmed')].join(' · '));
      }
      await this.refreshChargers();
    } catch (e) {
      readIssue(e, 'routes.device.monitor.chargerReadFailed', this._i18nService, this._toastService);
    } finally {
      this.chargerPending = false;
    }
  }

  private async readDisabledChargers(layer: number): Promise<string[]> {
    const data = await this._httpService.get('kernel/floor-traffic', { layer }, monitorRead) as FloorTraffic;
    if (!Array.isArray(data?.disabledChargers)) throw { error: data };
    return data.disabledChargers;
  }

  // 平面图上的停用标记：换层、操作后和看板定时刷新时更新；读不到时保留原标记
  private async refreshChargers(): Promise<void> {
    const layer = this.floor?.tier;
    if (!layer) return;
    const disabled = await this.readDisabledChargers(layer).catch((): null => null);
    if (disabled && this._alive && this.floor?.tier === layer) this.disabledChargers = disabled;
  }

  public editFloorCell(id: string): void {
    this.detail({ logicType: 'bin', data: { id } });
  }

  public layerChanged = (index: number) => {
    if (index !== this._layer.selected) {
      this.floor = index < 0 ? null : buildFloor(this._visual.layout, index, id => this._visual.deviceInfo(id), this.original);
      this.disabledChargers = [];
      void this.refreshChargers();
      if (this.floor) {
        if (this._device?.type !== 'rgv' && !this.floor.equipment.some(u => u.id === this._device?.id) &&
            !this.floor.railCars.some(u => u.id === this._device?.id) &&
            !this.floor.scanners.some(u => u.id === this._device?.id)) this._device = null;
        this.updateFloorVehicles(true);
      }
      this._visual.visible(this._layer.selected = index);
      this._equipment?.restart();
      if (index < 0 || !this.floor) this._visual.panoramic();
      // yzc - 切换透视视图时退出选点模式
      if (index < 0 && this._pickMode) {
        this.cancelPickTaskMode(false);
      }
    }
  }

  public searchValue = '';

  public searchDevice = (value: string = this.searchValue) => {
    const keyword = (value || '').trim();
    if (keyword && this.floor) {
      const unit = this._visual.deviceInfo(keyword);
      const tier = Number(this._vehicles[keyword]?.raw?.Tier);
      const target = unit?.type === 'rgv' ? tier - 1 :
        this.floor.equipment.some(u => u.id === keyword) || this.floor.railCars.some(u => u.id === keyword) ? this._layer.selected :
        this._layer.items.findIndex((_, i) => !!(unit?.layer & (1 << i)));
      if (Number.isInteger(target) && target >= 0 && target < this._layer.items.length) this.layerChanged(target);
      if (this.floorFleet.some(v => v.id === keyword) || this.floor?.equipment.some(u => u.id === keyword) ||
          this.floor?.railCars.some(u => u.id === keyword) || this.floor?.scanners.some(u => u.id === keyword)) {
        this.floorView?.reset();
        this.inspectFloor(keyword);
        return;
      }
      this._toastService.warn(this._i18nService.translate('routes.device.monitor.notfound'));
      return;
    }
    if (keyword && !this._visual?.tooltip(keyword)) {
      this._toastService.warn(this._i18nService.translate('routes.device.monitor.notfound'));
    }
  };

  public detail = (e: any) => {
    clearTimeout(this._vehicleTaskTimer);
    this._vehicleTaskSeq++;
    if (!e) {
      this._device = null;
      this.vehicleTask = null;
      this.vehicleTaskLoading = false;
      return;
    }
    const logicType = e.type === 'railCar' ? (e.logicType = 'railCar') :
      (e.logicType ??= this._devices[e.id]?.type && this._devices[e.id].type.replace(this._devices[e.id].type[0], this._devices[e.id].type[0].toLowerCase()) || e.type);
    // yzc - 货格（bin）不触发右侧详情卡片；仅在非选点模式且有权限时打开改货位弹窗
    if (logicType === 'bin') {
      if (!this._pickMode && this.canChangeCell) {
        this._dialogService.open(MonitorBinComponent, {
          data: { id: e.data.id }
        });
      }
      return;
    }
    this._device = e;
    this.logicGoods = null;
    this._loadLogicGoods();
    this._loadLogicGoods();
    if (e.type !== 'rgv') {
      this.vehicleTask = null;
      this.vehicleTaskLoading = false;
    } else if (this.vehicleTask?.vehicleId !== String(e.id)) {
      this.vehicleTask = null;
    }
    this.vehicleWait = null;
    this._visual?.route(-1, null);
    this._syncOverview();
    if (!this.asideVisible) {
      this._asideOpen = true;
      this._saveAsideState();
    }
    switch (logicType) {
      default:
        if (e.type === 'rgv') {
          this._loadVehicleTask(String(e.id), true);
        } else if (e.data) {
          if (e.data.instruction) {
            if (e.data.instruction != e.instruction?.number) {
              e.instruction = null;
              this._httpService.get(`instructions?number=${e.data.instruction}`).then((res: any) => {
                const item = res.items[0];
                if (item) {
                  item.type = this._instruction.i18n[item.type] || item.type;
                }
                e.instruction = item;
              });
            }
          }
          else {
            e.instruction = null;
          }
        }
        else {
          e.data = { state: 'offline' };
        }
        break;
      case 'scanner':
        this._dialogService.open(MonitorScannerComponent, {
          data: Object.assign({ id: this._device.id }, e.data ?? { state: 'offline' })
        });
        break;
    }
  };

  public openVehicleTaskFlow(): void {
    const jump = this.vehicleTask?.flowJump;
    if (!jump || !this.attentionLink.allowed('flow')) return;
    this.attentionLink.go({ kind: 'flow', source: jump.source, id: jump.id });
  }

  public get canOpenFlow(): boolean {
    return !!this.vehicleTask?.flowJump && this.attentionLink.allowed('flow');
  }

  private async _loadVehicleTask(vehicleId: string, initial = false): Promise<void> {
    const seq = ++this._vehicleTaskSeq;
    const rmsNo = Number(vehicleId);
    if (!Number.isInteger(rmsNo) || rmsNo <= 0) {
      this.vehicleTask = null;
      this.vehicleTaskLoading = false;
      return;
    }
    if (initial) this.vehicleTaskLoading = true;

    const readRms = this._httpService
      .get('rmstask', { rmsNo: String(rmsNo), limit: '10' }, monitorRead)
      .catch(() => null);
    const readFlows = this.attentionLink.allowed('flow')
      ? this._httpService.get('kernel/flows', { limit: '50' }, monitorRead).catch(() => null)
      : Promise.resolve(null);

    const readWait = this._httpService.get('kernel/vehicles', { rmsId: String(rmsNo) }, monitorRead).catch(() => null);

    const [rmsRes, flowRes, waitRes]: [any, any, any] = await Promise.all([readRms, readFlows, readWait]);
    if (!this._alive || seq !== this._vehicleTaskSeq || this._device?.type !== 'rgv' || String(this._device?.id) !== vehicleId) {
      return;
    }

    this.vehicleWait = normalizeVehicles(waitRes)[0]?.wait ?? null;

    const rmsItems: any[] = Array.isArray(rmsRes?.items) ? rmsRes.items : [];
    const rms = rmsItems
      .filter(item => Number(item?.rmsNo) === rmsNo && ![999, 900, 901].includes(item?.status))
      .sort((a, b) => Number(b?.taskNo || 0) - Number(a?.taskNo || 0))[0] || null;

    const flowItems: Flow[] = Array.isArray(flowRes?.items) ? flowRes.items : [];
    const vehicleFlows = flowItems.filter(f => Number(f?.assignedVehicle) === rmsNo && !['Completed', 'Cancelled'].includes(f?.status));
    const flow = vehicleFlows.find(f => f.scope === 'Live') || vehicleFlows[0] || null;

    if (!rms && !flow) {
      this.vehicleTask = null;
    } else {
      const startCell = (rms?.startCell || flow?.source || '').trim();
      const endCell = (rms?.endCell || flow?.destination || '').trim();
      const taskLabel = flow?.jobId
        || (rms?.taskNo != null ? `RMS-${rms.taskNo}` : (flow && verifiedManual(flow) ? '人工移车' : '--'));
      const rmsKindKey = rms?.taskKind != null ? `routes.device.vehicle.task.kind.${rms.taskKind}` : '';
      const rmsKindText = rmsKindKey ? this._i18nService.translate(rmsKindKey) : '';
      const resolvedKind = (rmsKindText && rmsKindText !== rmsKindKey)
        ? rmsKindText
        : (flow ? kindLabel(flow) : '搬运');
      const rmsStatusKey = rms?.status != null ? `routes.device.vehicle.task.statusstep.${rms.status}` : '';
      const rmsStatusText = rmsStatusKey ? this._i18nService.translate(rmsStatusKey) : '';
      const resolvedStatus = flow
        ? statusLabel(flow)
        : ((rmsStatusText && rmsStatusText !== rmsStatusKey) ? rmsStatusText : '执行中');
      const flowTone = flow ? tone(flow) : 'normal';
      const mappedTone: 'normal' | 'hold' | 'error' | 'done' =
        flowTone === 'error' ? 'error' : flowTone === 'hold' ? 'hold' : flowTone === 'done' ? 'done' : 'normal';
      const blockerText = flow?.blocker
        ? `被 ${flow.blocker.blockerIds?.length ? flow.blocker.blockerIds.join('、') + ' 号车' : '前方车辆'}阻挡${flow.blocker.cellCode ? ' · ' + flow.blocker.cellCode : ''}`
        : undefined;
      const etaText = flow ? (estimate(flow) || undefined) : undefined;
      this.vehicleTask = {
        vehicleId,
        taskLabel,
        kindLabel: resolvedKind,
        statusLabel: resolvedStatus,
        tone: mappedTone,
        startCell: startCell || '--',
        endCell: endCell || '--',
        relativeTaskNo: rms?.relativeTaskNo != null && Number(rms.relativeTaskNo) > 0 ? String(rms.relativeTaskNo) : undefined,
        barcode: (rms?.palletBarcode || '').trim() || undefined,
        blockerText,
        etaText,
        flowJump: flow?.flowId ? { source: verifiedManual(flow) ? 'manual' : 'kernel', id: flow.flowId } : undefined
      };
    }

    this.vehicleTaskLoading = false;
    clearTimeout(this._vehicleTaskTimer);
    if (this._alive && !this.parked && this._device?.type === 'rgv' && String(this._device?.id) === vehicleId) {
      this._vehicleTaskTimer = setTimeout(() => {
        if (this._alive && this._device?.type === 'rgv' && String(this._device?.id) === vehicleId) {
          this._loadVehicleTask(vehicleId, false);
        }
      }, 4000);
    }
  }

  /** 选中的站台是不是逻辑有货；不是站台为 null */
  public logicGoods: boolean | null = null;

  /** 只有输送机可能是站台；读回来时已经换了设备就丢掉。换设备时的清空在 detail 里，指令后重读不清空，按钮不能被拆掉 */
  private async _loadLogicGoods(): Promise<void> {
    const device = this._device;
    if (device?.logicType !== 'conveyor') return;
    const res: any = await this._httpService.get(`devices/${device.id}/logic-goods`).catch(() => null);
    if (this._device === device) this.logicGoods = res?.hasGoods ?? null;
  }

  // 确认方式由按钮决定（ActionButton 的 hold / confirm），这里只执行
  public command = async (command: string): Promise<ActionResult> => {
    let request: Promise<any>;
    if (this._device.type !== 'rgv') {
      request = this._httpService.post(`devices/${this._device.id}/command`, { command });
    }
    else if (command === 'enable' || command === 'disable') {
      request = this._httpService.put(`forbidden/${this._device.id}`, { status: command });
    }
    else {
      // 四向车的刷新、复位、应答还没有后端接口，只有提示；不能在按钮上显示成功
      this._toastService.info(this._i18nService.translate('shared.notification.success'));
      return 'cancelled';
    }
    // 失败和结果不明的原因由请求拦截器提示
    try {
      await request;
    } catch (e) {
      return failureResult(e);
    } finally {
      // 下发过指令后站台的逻辑有货可能变了
      this._loadLogicGoods();
    }
    this._toastService.success(this._i18nService.translate('shared.notification.success'));
    return 'done';
  };

  // 停用在“更多”菜单里，菜单点完就收起，没有按钮可以依附，用弹窗确认
  public disable = async (): Promise<void> => {
    const ask = this._device.type === 'rgv' ? 'action.ask.disableVehicle' : 'action.ask.disableDevice';
    if (await this._dialogService.confirm(this._i18nService.translate(ask, { name: this._device.id }),
      { okText: this._i18nService.translate('routes.device.monitor.disable') })) {
      await this.command('disable');
    }
  };

  public instruct = () => {
    const logicType = this._device.logicType;
    let candidates = Object.keys(this._devices);
    // 单叉轨道车目标站台优先列出同层输送机（11001 → 12xxx，31001 → 32xxx），方便测试点选
    if (logicType === 'railCar') {
      const floorPrefix = String(this._device.id || '').slice(0, 1);
      const conveyors = candidates
        .filter(id => id !== String(this._device.id) && (this._devices[id]?.type?.toLowerCase() === 'conveyor' || this._visual.deviceInfo(id)?.type === 'conveyor'))
        .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
      const sameFloor = floorPrefix ? conveyors.filter(id => id.startsWith(`${floorPrefix}2`)) : [];
      candidates = sameFloor.length ? sameFloor : conveyors;
    }
    this._dialogService.open(MonitorInstructComponent, {
      data: {
        id: this._device.id,
        device: this._device.id,
        type: logicType,
        instructions: this._instruction.instruction[logicType],
        devices: candidates
      }
    });
  };

  // yzc - 选点建任务：是否在选点模式
  public get pickMode(): boolean {
    return this._pickMode;
  }

  // yzc - 选点建任务：界面提示文案
  public get pickHint(): string {
    return this._pickHint;
  }

  // yzc - 设备监控子权限：修改货位状态
  public get canChangeCell(): boolean {
    return !!this._routerService.current.permission?.['cell-status'];
  }

  // yzc - 设备监控子权限：选点建任务
  public get canPickTask(): boolean {
    return !!this._routerService.current.permission?.['pick-task'];
  }

  // yzc - 设备监控子权限：车辆遥控器
  public get canVehicleController(): boolean {
    return !!this._routerService.current.permission?.['vehicle-controller'];
  }

  // yzc - 切换选点建任务模式
  public togglePickTaskMode = () => {
    if (this._pickMode) {
      this.cancelPickTaskMode(true);
      return;
    }
    if (!this.canPickTask) {
      return;
    }
    if (this._layer.selected < 0) {
      this._toastService.warn(this._i18nService.translate('routes.device.monitor.pickOverviewDenied'));
      return;
    }
    this._pickMode = true;
    this.setPickType('conveyor');
  };

  // 任务类型决定点选设备还是其下方的移车坐标。切换时不能沿用上一次的起点。
  public setPickType = (type: 'conveyor' | 'bin' | 'elevator'): void => {
    if (!this._pickMode || !this.canPickTask) return;
    this.pickType = type;
    this._pickStart = null;
    this._pickHint = this._i18nService.translate('routes.device.monitor.pickHelp.' + type);
  };

  // yzc - 退出选点建任务模式
  private cancelPickTaskMode = (showToast = false) => {
    this._pickMode = false;
    this._pickStart = null;
    this._pickHint = null;
    if (showToast) {
      this._toastService.warn(this._i18nService.translate('routes.device.monitor.pickTaskCanceled'));
    }
  };

  // 移车只选目标格，起点由内核按车辆实时位置确定。输送线仍需选两个设备。
  public onCellPick = async (target: { kind: 'bin' | 'conveyor' | 'elevator', id: string }) => {
    if (!this._pickMode || !this.canPickTask || !this.floor) return;
    const id = target.id.trim();
    if (!id || target.kind !== this.pickType) return;
    if (target.kind === 'conveyor' && id === this._pickStart) {
      this._toastService.warn(this._i18nService.translate('routes.device.monitor.pickAnother'));
      return;
    }
    if (target.kind === 'bin') {
      if (!this.floor.cells.has(id)) return;
      const vehicles = Object.keys(this._vehicles).filter(key => /^\d+$/.test(key) && Number(key) > 0 && this._devices[key] && !this._vehicles[key]?.positionUnknown).sort();
      this.cancelPickTaskMode(false);
      await this._dialogService.open(MoveVehicleComponent, {
        width: '420px', disableClose: true, data: { cell: id, vehicles }
      });
      return;
    }
    if (target.kind === 'elevator') {
      await this.openElevatorPickTaskDialog(id);
      return;
    }
    if (!this._pickStart) {
      this._pickStart = id;
      this._pickHint = this._i18nService.translate('routes.device.monitor.pickConveyorEndHint', { start: id });
      this._toastService.warn(this._pickHint);
      return;
    }
    const start = this._pickStart;
    this.cancelPickTaskMode(false);
    await this._dialogService.open(MonitorInstructComponent, {
      data: {
        type: 'conveyor', pickTask: true,
        instructions: this._instruction.instruction.conveyor,
        devices: Object.keys(this._devices),
        device: start, forward: start, original: start, destination: id
      }
    });
  };

  // yzc - 提升机选点：打开换层建任务弹窗
  private openElevatorPickTaskDialog = async (_deviceId: string) => {
    await this._dialogService.open(MonitorInstructComponent, {
      data: {
        type: 'elevator',
        pickTask: true,
        instructions: this._instruction.instruction.elevator,
        devices: Object.keys(this._devices),
        // yzc - 当前设备下拉框仅显示四向车
        rgvDevices: Object.keys(this._devices).filter(id => this._devices[id]?.type === 'Rgv')
      }
    });
    this.cancelPickTaskMode(false);
  };

  public error = () => {
    this._dialogService.open(MonitorErrorComponent, {
      data: this._devices,
      autoFocus: false,
      maxWidth: '90vw',
      maxHeight: '90vh',
      width: '90vw',
      height: '90vh'
    });
  };

  public async refreshCapacity(): Promise<void> {
    if (!this._alive) return;
    // HttpService forwards Angular HttpClient options. Bound this read without retrying writes.
    const options = { responseType: 'json' as const, timeout: 10000 };
    const data = await this.capacity.read(() => this._httpService.get('cells', undefined, options));
    if (data && this._alive) this._visual?.refresh(data, false);
  }

  private async connect(): Promise<void> {
    if (this._alive) {
      // 连接建在 zone 外：离开期间的推送只更新数据，不引发当前页面的变更检测
      this._hub = await this.zone.runOutsideAngular(() => this._signalrService.connect('monitor', {
        broadcast: (data: any) => this.parked ? this._receive(data) : this.zone.run(() => this._receive(data))
      })).catch(e => {
        if (e) {
          setTimeout(async () => await this.connect(), 5000);
        }
      });
      if (!this._alive) { this._hub?.stop(); return; }
      if (!this._hub) { this.capacity.connected(false); return; }
      const lost = () => this.zone.run(() => {
        this._clearFleetPositions();
        this.hubReady = false;
        this.capacity.connected(false);
      });
      this._hub.onreconnecting(lost);
      this._hub.onclose(lost);
      this._hub.onreconnected(() => this.zone.run(() => {
        this.hubReady = true;
        this.capacity.connected(true);
        void this.refreshCapacity();
      }));
      this.hubReady = true;
      this.capacity.connected(true);
      // The initial hub acknowledgement contains devices, not missed cell changes.
      if (this.capacity.summary().status !== 'error') void this.refreshCapacity();
    }
  }

  private _receive(data: any): void {
    if (!this._alive || this.loadIssue) return;
    try { data = typeof data === 'string' ? JSON.parse(data) : data; } catch { return; }
    if (!objectData(data)) return;
    // Keep only object entries. An unrecognized equipment frame is not a monitor outage.
    data = Object.fromEntries(Object.entries(data).filter(([key, value]) => validDeviceId(key) && objectData(value)));
    if (!this._visual || this._loading) {
      // 加载期间的推送合并暂存，不能只留最后一次（否则前面推送里的车状态会丢）
      this._pendingBroadcast = this._pendingBroadcast || {};
      for (const key in data) {
        // Never turn a merged/replayed frame into a fresh Galaxis heartbeat.
        if (galaxisKind(data[key].raw)) continue;
        this._pendingBroadcast[key] = this._mergeDeviceData(this._pendingBroadcast[key], data[key]);
      }
      return;
    }
    this._applyBroadcast(data, true);
  }

  private _allowsRgv(id: string, kind?: unknown, raw?: unknown): boolean {
    return this._visual.deviceInfo(id)?.type !== 'railCar' && allowedRgv(this._scopeRgv, id, kind, raw);
  }
  private _placeRgv(raw: unknown, strict = false) {
    return placedRgvRaw(raw, (tier, key) => {
      if (tier < 1 || tier > (this._layer?.items?.length ?? 0)) return false;
      if (!this._fleetMap.has(tier)) this._fleetMap.set(tier,
        buildFloor(this._visual.layout, tier - 1, () => null, true));
      return this._fleetMap.get(tier)?.cells.has(key) === true;
    }, strict);
  }
  private _unlocatedRgv(id: string, state = 'offline'): any {
    const prior = this._vehicles[id];
    return { ...prior, ...placedRgvRaw(prior?.raw, () => false), state, loaded: undefined };
  }
  private _expireVehicle(id: string): void {
    if (!this._alive || !this._vehicles[id] || !this._galaxisRgv.has(id)) return;
    const data = this._unlocatedRgv(id);
    this._vehicles[id] = data;
    delete this._rgvLive[id];
    this._visual?.refresh({ [id]: data }, false);
    this.updateFloorVehicles();
  }
  private _clearFleetPositions = (): void => {
    this.liftFeedback.clear();
    if (!this._alive) return;
    const changed = Object.create(null);
    for (const id of Object.keys(this._vehicles)) changed[id] = this._vehicles[id] = this._unlocatedRgv(id);
    this._rgvLive = Object.create(null);
    this._visual?.refresh(changed, false);
    this.updateFloorVehicles();
  };
  /** 轿厢格 → 提升机编号；提升机上报的"轿厢有物"；轿厢有物但没有四向车的起始时刻 */
  private readonly _liftCells = new Map<string, string>();
  private readonly _liftOccupied = new Map<string, boolean>();
  private readonly _liftCargoSince = new Map<string, number>();

  /**
   * 提升机的"轿厢有物"分不出车和托盘：轿厢里有四向车时不算有货。
   * 车的位置比提升机信号晚到约半秒，没有车要持续 1.5 秒才算有货，避免车进出轿厢时闪一下。
   */
  private _applyLiftCargo(data: any): void {
    const withCar = new Set(Object.values(this._vehicles).map((v: any) => v?.positionUnknown ? undefined
      : this._liftCells.get(cellId(v?.raw?.Tier, v?.raw?.Bay, v?.raw?.Row))));
    for (const id of new Set(this._liftCells.values())) {
      const reported = data[id]?.loaded;
      if (reported !== undefined && reported !== null) this._liftOccupied.set(id, !!reported);
      if (!this._liftOccupied.get(id) || withCar.has(id)) this._liftCargoSince.delete(id);
      else if (!this._liftCargoSince.has(id)) this._liftCargoSince.set(id, Date.now());
      const since = this._liftCargoSince.get(id);
      const loaded = since !== undefined && Date.now() - since >= 1500;
      if (data[id] || loaded !== !!this._visual.deviceInfo(id)?.data?.loaded) data[id] = { ...data[id], loaded };
    }
  }
  private _applyBroadcast(data: any, tween: boolean): void {
    this.capacity.accept(data);
    const fleetFrames = Object.fromEntries(Object.entries(data).filter(([id, change]: [string, any]) =>
      this._allowsRgv(id, this._devices[id]?.type, change.raw)));
    const fresh = this.liftFeedback.accept(fleetFrames);
    for (const key of Object.keys(data)) {
      const change = data[key];
      const reported = typeof change.state === 'string' ? change.state.trim().toLowerCase() : '';
      if (reported) change.state = reported; else delete change.state;
      if (typeof change.enabled === 'string') {
        if (change.enabled === 'disable') change.enabled = false;
        else if (change.enabled === 'enable') change.enabled = true;
        else delete change.enabled;
      }
      if (this._visual.deviceInfo(key)?.type === 'railCar') {
        // 单叉轨道车（11001 / 31001）不进入四向车车队，直接透传实时状态与坐标给 2D/3D 视图刷新
        this._syncRailCarInstruction(key, change);
        continue;
      }
      const rgv = this._scopeRgv.has(key) || isRgvKind(this._devices[key]?.type) || galaxisKind(change.raw) || !!this._vehicles[key];
      if (!rgv) continue;
      if (!this._allowsRgv(key, this._devices[key]?.type, change.raw)) { delete data[key]; continue; }
      this._devices[key] ??= { type: 'Rgv' };
      const prior = this._vehicles[key];
      const firstGalaxis = galaxisKind(change.raw) && !this._galaxisRgv.has(key);
      if (galaxisKind(change.raw)) this._galaxisRgv.add(key);
      const galaxis = this._galaxisRgv.has(key);
      let next: any;
      if (reported === 'offline' || reported === 'disabled') {
        next = this._unlocatedRgv(key, reported);
      } else if (galaxis) {
        if (!fresh.has(key)) {
          // A seq=0 acknowledgement, duplicate and raw-less projection never advance position/liveness.
          const seq = change.raw?.seqNo;
          if (galaxisKind(change.raw) && seq !== 0 &&
              (change.raw?.deviceType !== 1 || !Number.isInteger(seq) || seq < 1 || seq > 255)) {
            next = this._unlocatedRgv(key);
          } else if (firstGalaxis) {
            next = this._unlocatedRgv(key);
          } else if (typeof change.enabled === 'boolean' && prior) {
            next = { ...prior, enabled: change.enabled };
          } else { delete data[key]; continue; }
        } else {
          const pos = this._placeRgv(change.raw, true);
          next = { ...prior, ...change, ...pos, enabled: change.enabled ?? (prior?.enabled || !this._legacyRgv.has(key)),
            state: pos.positionUnknown ? 'offline' : stableVehicleState(change.state) };
        }
      } else {
        // Preserve an explicitly catalogued legacy RGV in its own scope; unknown updates are not online evidence.
        const merged = this._mergeDeviceData(prior, change);
        const positionFrame = objectData(change.raw) && ['Tier', 'Bay', 'Row', 'realCell', 'currentCell'].some(f => f in change.raw);
        const point = this._placeRgv(positionFrame ? change.raw : merged.raw);
        const canReport = positionFrame || (prior && !['offline', 'disabled'].includes(prior.state));
        const pos = { ...point, raw: { ...merged.raw, ...point.raw } };
        if (pos.positionUnknown) pos.raw = placedRgvRaw(pos.raw, () => false).raw;
        next = { ...merged, ...pos, state: this._legacyRgv.has(key) && canReport && !pos.positionUnknown
          ? stableVehicleState(merged.state) : 'offline' };
      }
      if (next.state === 'error' && typeof next.raw?.ErrorList === 'string' && next.raw.ErrorList)
        next.error = next.raw.ErrorList.split(';');
      this._rgvLive[key] = next;
      this._vehicles[key] = data[key] = next;
    }
    this._applyLiftCargo(data);
    if (this._device && data[this._device.id]) {
      const instruction = data[this._device.id].instruction;

      if (instruction) {
        if (instruction != this._device.data?.instruction) {
          this._device.instruction = null;
          this._httpService.get(this._device.type === 'rgv' ? `rmsinstructions/instructions?number=${instruction}` : `instructions?number=${instruction}`).then((res: any) => {
            const item = res.items[0];
            if (item) {
              item.type = this._instruction.i18n[item.type] || item.type;
            }
            this._device.instruction = item;
          });
        }
      }
      else {
        this._device.instruction = null;
      }
      // yzc - 不再按 i18n 删除 raw 字段：新详情面板不逐条显示 raw，删除会让画布丢失 HighStatus 等实时字段（选中车不顶升联动）
    }

    this._visual.refresh(data, tween && !this.floor && !this.parked);
    this.updateFloorVehicles();
    this._visual.visible(this._layer.selected);
  }

  /** 拉取并缓存单叉轨道车（11001 / 31001）当前指令的目标站台与动作类型，供未选中时判断 2D/3D 伸叉方向 */
  private _syncRailCarInstruction(id: string, status: any): void {
    const num = Number(status?.instruction ?? status?.raw?.instruction ?? 0);
    const state = String(status?.state ?? '').toLowerCase();
    if (!num || state === 'offline' || state === 'disabled') {
      const cached = this._railCarIns.get(id);
      if (state !== 'offline' && state !== 'disabled' && status?.raw?.fork1Middle === false && cached?.target) {
        status.forkTarget = cached.target;
        status.forkAction = cached.type;
        return;
      }
      if (status?.raw?.fork1Middle !== false || state === 'offline' || state === 'disabled') {
        this._railCarIns.delete(id);
      }
      status.forkTarget = '';
      status.forkAction = '';
      return;
    }
    const cached = this._railCarIns.get(id);
    if (cached && cached.number === num) {
      status.forkTarget = cached.target;
      status.forkAction = cached.type;
      return;
    }
    this._railCarIns.set(id, { number: num, target: '', type: '' });
    void this._httpService.get(`instructions?number=${num}`, undefined, monitorRead).then((res: any) => {
      if (!this._alive || this._railCarIns.get(id)?.number !== num) return;
      const item = Array.isArray(res?.items) ? res.items[0] : null;
      const target = item?.destinationDevice != null ? String(item.destinationDevice) : '';
      const type = typeof item?.type === 'string' ? item.type : '';
      this._railCarIns.set(id, { number: num, target, type });
      this._visual.refresh({ [id]: { forkTarget: target, forkAction: type } }, !this.floor && !this.parked);
      this.updateFloorVehicles();
    }).catch(() => { /* ignore transient instruction read failure */ });
  }

  // yzc - 从 RCS_VEHICLES 补充四向车坐标（格式：Tier-Bay-Row，如 01-01-01）
  private async _applyVehiclePositions(seq: number): Promise<void> {
    const res: any = await this._httpService.get('vehiclesview', undefined, monitorRead);
    if (!this._alive || seq !== this._scopeRead) return;
    requireItems(res);
    const vehicleData = Object.create(null);
    for (const vehicle of res.items) {
      if (!objectData(vehicle) || !validDeviceId(vehicle.rmsId)) continue;
      const id = String(vehicle.rmsId);
      if (!this._allowsRgv(id, 'Rgv') || this._rgvLive[id]) continue;
      this._devices[id] ??= { type: 'Rgv' };
      const initial = this._vehicles[id];
      const pos = this._placeRgv({ ...initial?.raw, BatteryStatus: vehicle.battey,
        currentCell: vehicle.currentCell, realCell: vehicle.realCell });
      vehicleData[id] = this._vehicles[id] = { ...initial, ...pos, state: 'offline',
        instruction: vehicle.taskNo || initial?.instruction || 0,
        enabled: vehicle.connected == null ? initial?.enabled ?? true : Number(vehicle.connected) === 1 };
    }
    this._visual.refresh(vehicleData, false);
  }

  /**
   * yzc - 大屏指标：进行中任务取 control
   */
  private _loadDashboardData(): void {
    // yzc - 大屏常开，面板数据每 30 秒刷新一次；重复调用只保留一个定时器
    clearTimeout(this._dashboardTimer);
    if (!this._alive || this.parked) {
      return;
    }
    this._dashboardTimer = setTimeout(() => this._loadDashboardData(), 30000);
    void this.refreshChargers();

    const seq = ++this._taskRead;
    const options = { responseType: 'json' as const, timeout: 10000 };
    this._httpService.get('control', { sort: '~beginTime', offset: '0', limit: '50' }, options)
      .then((res: any) => {
        if (!this._alive || seq !== this._taskRead) return;
        const items = res?.items;
        if (res?.done === false || !Array.isArray(items) || items.length > 50 || !Number.isSafeInteger(res.total) ||
            items.length !== Math.min(50, res.total) ||
            items.some(item => !(typeof item?.status === 'string' || typeof item?.status === 'number') ||
              !/^\d+$/.test(String(item.status)))) throw new Error();
        // 同一批管理单中的进行中数，不能用列表显示条数截断，也不是全库总数。
        this._tasks = items.filter(item => ['0', '7', '10', '11'].includes(String(item.status)));
        this._taskFailed = false;
      })
      .catch(() => {
        if (!this._alive || seq !== this._taskRead) return;
        this._tasks = null;
        this._taskFailed = true;
      });
  }

  // 合并同一设备的两次数据：后者覆盖前者，raw 按字段合并（离线推送只带 state，保留上次位置）
  private _mergeDeviceData(prev: any, next: any): any {
    const merged = Object.assign({}, prev, cloneDeep(next));
    if (prev?.raw && next?.raw) {
      merged.raw = Object.assign({}, prev.raw, cloneDeep(next.raw));
    }
    return merged;
  }

  // yzc - 格式化坐标：层-列-排（Tier-Bay-Row），两位补零
  public formatCoord(raw: any): string {
    if (!raw) return '--';
    const row = Number(raw?.Row ?? 0);
    const bay = Number(raw?.Bay ?? 0);
    const tier = Number(raw?.Tier ?? 0);
    const pad = (n: number) => String(Math.max(0, n)).padStart(2, '0');
    return `${pad(tier)}-${pad(bay)}-${pad(row)}`;
  }

  // yzc - 打开车辆遥控器弹窗（仅四向车）
  public openVehicleController = (): void => {
    if (!this.canVehicleController || !this._device || this._device.type !== 'rgv') {
      return;
    }
    this._dialogService.open(VehicleControllerComponent, {
      data: {
        deviceId: this._device.id,
        deviceData: this._device.data  // yzc - 传入当前设备实时数据（含 raw.Tier/Bay/Row）
      },
      width: '380px',
      autoFocus: false,
      panelClass: 'yzc-ctrl-panel'  // yzc - 自定义面板类，去除 Material 默认白边框
    });
  }

  /** 一次只执行一个车辆动作；执行中的那个按钮自己显示进度，不锁 */
  public liftBlocked(action: ManualLiftAction): boolean {
    return !!this.liftAction && (this.liftAction !== action || this._liftVehicle !== this._device?.id);
  }

  // 四向车原地单步取货（顶升）/ 放货（放下）、去充电 / 结束充电
  public manualLift = async (action: ManualLiftAction): Promise<ActionResult> => {
    if (this.liftAction || !this._device || this._device.type !== 'rgv') {
      return 'cancelled';
    }
    const vehicleId = this._device.id;
    this.liftAction = action;
    this._liftVehicle = vehicleId;
    try {
      const reason = '监控详情栏' + { PickUp: '原地顶升取货', DropOff: '原地放下放货', GoCharge: '去充电', EndCharge: '结束充电' }[action];
      const res = await executeManualLift(
        this._httpService,
        this._i18nService,
        vehicleId,
        action,
        reason
      );
      if (res.outcome === 'ok') {
        this._toastService.success(res.message);
      } else if (!res.silent) {
        this._toastService.fail(res.message);
      }
      return resultOf(res);
    } finally {
      this.liftAction = null;
      this._liftVehicle = null;
    }
  };

  public get mockWmsEnabled(): boolean {
    return this.mockWmsTaskApi.isEnabled();
  }

  public openMockWmsTask(): void {
    const data: MockWmsTaskDialogData = {
      defaultLayer: this.floor?.tier ?? 1,
      defaultWhArea: this.mockWmsTaskApi.defaultWhArea(),
      loadLayer: layer => this.mockWmsTaskApi.loadLayer(layer),
      plan: req => this.mockWmsTaskApi.plan(req),
      submitOne: req => this.mockWmsTaskApi.submitSingleTask(req),
      onSubmitted: () => { void this.refreshCapacity(); }
    };
    void this._dialogService.open(MockWmsTaskDialogComponent, {
      width: '780px',
      disableClose: true,
      data
    });
  }

  // 一键登记：内核按每台车最近上报的格子登记位置，只处理卡住的车（停用/离线/正常作业/有排队请求的车后端会跳过）
  public registerAllPositions = async (): Promise<ActionResult> => {
    const title = this._i18nService.translate('routes.device.monitor.registerAll');
    if (!await this._dialogService.confirm(this._i18nService.translate('routes.device.monitor.registerAllConfirm'), { title, okText: title, danger: true })) {
      return 'cancelled';
    }
    try {
      const res: any = await this._httpService.post('kernel/manual', {
        action: 'RegisterAllPositions',
        reason: '监控页一键登记所有车'
      });
      this.showRegisterAllResult(res, res?.done === true ? 'routes.device.monitor.registerAllDone' : 'routes.device.monitor.registerAllFailed');
      return res?.done === true ? 'done' : 'failed';
    } catch (e: any) {
      if (![401, 403, 419].includes(Number(e?.status))) {
        this.showRegisterAllResult(e?.error, isUnconfirmed(e) ? 'shared.notification.actionUnknown' : 'routes.device.monitor.registerAllFailed');
      }
      return failureResult(e);
    }
  };

  // 后端被拒时汇总在 attemptedValue（message 是空的），成功时在 message；汇总是中文，按当前语言重排成每台车一行
  private showRegisterAllResult(body: any, fallbackKey: string): void {
    const text = [body?.message, body?.attemptedValue].find(v => typeof v === 'string' && v.trim());
    if (text) {
      this._dialogService.alert(formatRegisterAllSummary(text, this._i18nService));
    } else {
      this._toastService.fail(this._i18nService.translate(fallbackKey));
    }
  }
}
