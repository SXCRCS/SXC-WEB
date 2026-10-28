// 导入Angular核心功能：生命周期、获取页面元素
import { AfterViewInit, Component, ElementRef, OnDestroy, ViewChild, ChangeDetectionStrategy } from '@angular/core';
// 导入网络请求工具
import { HttpClient } from '@angular/common/http';
import { Subscription } from 'rxjs';
import { cloneDeep } from 'lodash-es';
import { DialogService } from '@app/core/services/dialog.service';
import { HttpService } from '@app/core/services/http.service';
import { I18nService } from '@app/core/services/i18n.service';
import { RouterService } from '@app/core/services/router.service';
import { SignalrService } from '@app/core/services/signalr.service';
import { ThemeService } from '@app/core/services/theme.service';
import { ToastService } from '@app/core/services/toast.service';
import { MonitorCanvas, MonitorCanvasTheme } from './monitor.canvas';
import { MonitorErrorComponent } from './error/error.component';
import { MonitorInstructComponent } from './instruct/instruct.component';
import { MonitorScannerComponent } from './scanner/scanner.component';
import { MonitorBinComponent } from './bin/bin.component';
import { VehicleControllerComponent } from './vehicle-controller/vehicle-controller.component'; // yzc - 车辆遥控器
import { VehicleTaskEditComponent } from '../vehicle/task/edit/edit.component';
import { InstructionConfig } from '../instruction/instruction.config';
import { FormBuilder, FormGroup } from '@angular/forms';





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

  private _instruction: InstructionConfig;
  private _canvas: ElementRef;
  private _mapCard: ElementRef;
  private _visual: MonitorCanvas;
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
  private _forbidden: boolean;
  private _pendingBroadcast: any;
  // 四向车最近一次推送的数据：新协议数据不变时不推送，切换区域重绘后靠它恢复状态，不能按离线显示
  private _rgvLive: { [id: string]: any } = {};
  // yzc - 选点建任务状态
  private _pickMode: boolean;
  private _pickKind: 'bin' | 'conveyor' | 'elevator';
  private _pickStart: string;
  private _pickEnd: string;
  private _pickHint: string;
  private _vehicles: { [id: string]: any } = {};
  private _tasks: any[] = [];
  private _alarmTotal: number = 0;
  private _dashboardTimer: any = null;
  private _fullscreen = false;
  private _mapFullscreen = false;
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


  private _instructForm: FormGroup;
  private _fb: FormBuilder = new FormBuilder();



  constructor(
    private _dialogService: DialogService,
    private _httpService: HttpService,
    private _i18nService: I18nService,
    private _routerService: RouterService,
    private _signalrService: SignalrService,
    private _themeService: ThemeService,
    private _toastService: ToastService,
    _httpClient: HttpClient
  ) {
    this._alive = true;
    this._loading = true;
    // yzc - 选点建任务初始状态
    this._pickMode = false;
    this._pickKind = null;
    this._pickStart = null;
    this._pickEnd = null;
    this._pickHint = null;
    this._visual = new MonitorCanvas(_httpClient);
    this._visual.on('dblclick', (e: any) => this.detail(e));
    // yzc - 监听货格/输送线单击选点
    this._visual.on('cellclick', this.onCellPick);
    // yzc - 状态色统一从 --state-* 读取，不再按 light/dark 写死
    this._state = {
      loaded: { name: null, color: null, index: -1 }, // 载物
      idle: { name: 'routes.device.monitor.states.idle', color: null, index: 0 }, // 空闲
      running: { name: 'routes.device.monitor.states.running', color: null, index: 1 }, // 运行
      charging: { name: 'routes.device.monitor.states.charging', color: null, index: 2 }, // 充电
      hand: { name: 'routes.device.monitor.states.hand', color: null, index: 3 }, // 手动 KKKKKK
      finished: { name: 'routes.device.monitor.states.finished', color: null, index: 4 }, // 完成
      error: { name: 'routes.device.monitor.states.error', color: null, index: 5 }, // 故障
      offline: { name: 'routes.device.monitor.states.offline', color: null, index: 6 }, // 离线
      disabled: { name: 'routes.device.monitor.states.disabled', color: null, index: 7 } // 停用
    };
    this._instruction = new InstructionConfig();
    this._httpService.get('forbidden').then((res: boolean) => this._forbidden = res);
  }

  async ngAfterViewInit(): Promise<void> {
    this._theme = this._readCanvasTheme();
    this._applyStateColors(this._theme.state);
    await this._visual.init(this._canvas, this._theme);
    this._subscription = this._themeService.onchange.subscribe(() => {
      // yzc - 等待根节点主题类更新完成后再读变量
      setTimeout(() => {
        this._theme = this._readCanvasTheme();
        this._applyStateColors(this._theme.state);
        this._visual.theme(this._theme);
      });
    });
    this._scope = { items: this._visual.scope, selected: -1 };
    this._layer = { items: this._visual.layer, selected: -1 };
    await this.scopeChanged(0);
    await this.connect();
    document.addEventListener('fullscreenchange', this._fullscreenHandler);
  }

  ngOnDestroy(): void {
    this._alive = false;
    clearTimeout(this._dashboardTimer);
    document.removeEventListener('fullscreenchange', this._fullscreenHandler);
    // yzc - 移除选点建任务监听
    if (this._visual) {
      this._visual.off('cellclick', this.onCellPick);
      this._visual.dispose();
      this._visual = null;
    }
    this._hub?.stop();
    this._subscription?.unsubscribe();
  }

  /**
   * yzc - 从主题根节点读取 --canvas-* / --state-*，供画布和面板共用
   */
  private _readCanvasTheme(): MonitorCanvasTheme {
    const style = window.getComputedStyle(document.body);
    const read = (name: string, fallback: string) => (style.getPropertyValue(name) || fallback).trim();
    const state: { [key: string]: string } = {};
    for (const key in this._state) {
      state[key] = read(`--state-${key}`, this._state[key].color || '');
    }
    return {
      font: read('--canvas-font', '#1f1f1f'),
      line: read('--canvas-line', '#999999'),
      infra: read('--canvas-infra', '#808080'),
      edge: read('--canvas-edge', '#e0e0e0'),
      laser: read('--canvas-laser', '#ff4d4f'),
      ground: read('--canvas-ground', '#e8e8e8'),
      axis: read('--canvas-axis', '#8c8c8c'),
      tooltipBg: read('--canvas-tooltip-bg', 'rgba(0, 0, 0, .75)'),
      tooltipText: read('--canvas-tooltip-text', '#ffffff'),
      lightAmbient: Number(read('--canvas-light-ambient', '1')),
      lightPoint: Number(read('--canvas-light-point', '1')),
      state
    };
  }

  private _applyStateColors(state: { [key: string]: string }): void {
    for (const key in this._state) {
      this._state[key].color = state[key];
    }
  }

  /**
   * yzc - 大屏右侧车辆列表，来自 3d.json 中 type = rgv 的设备并按 id 排序
   */
  public get vehicles(): any[] {
    return this._visual?.rgvDevices ?? [];
  }

  // yzc - getter 每次返回新对象，ngFor 按 id/key 复用 DOM，避免每次变更检测都重建
  public trackById = (_: number, item: any) => item?.id;
  public trackByKey = (_: number, item: any) => item?.key;

  public get layerTitle(): string {
    return this._layer?.selected >= 0 ?
      this._layer.items[this._layer.selected] :
      'routes.device.monitor.overview';
  }

  public get onlineTotal(): number {
    return this.vehicles.length;
  }

  public stateCount(state: string): number {
    return this.vehicles.filter(item => this.vehicleState(item.id) === state).length;
  }

  public get metrics(): any {
    const list = this.vehicles;
    const online = list.filter(item => {
      const data = this._vehicles[item.id];
      return data?.enabled !== false && data?.state !== 'offline';
    }).length;
    const running = list.filter(item => this.vehicleState(item.id) === 'running').length;
    const battery = list
      .map(item => Number(this._vehicles[item.id]?.raw?.BatteryStatus))
      .filter(value => Number.isFinite(value));
    const average = battery.length ?
      Math.round(battery.reduce((sum, value) => sum + value, 0) / battery.length) :
      0;
    return {
      online,
      running,
      battery: average,
      tasks: this._tasks.length,
      errors: this._alarmTotal
    };
  }

  public get legendItems(): any[] {
    const items = Object.keys(this._state)
      .filter(key => this._state[key].index >= 0)
      .sort((a, b) => this._state[a].index - this._state[b].index)
      .map(key => ({
        key,
        name: this._state[key].name,
        color: this._state[key].color,
        count: this.vehicles.filter(item => this.vehicleState(item.id) === key).length
      }));
    return items;
  }

  public get taskTypeSummary(): string {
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

  public vehicleData(id: string): any {
    return this._vehicles[id];
  }

  public vehicleState(id: string): string {
    const data = this._vehicles[id];
    return data?.enabled === false ? 'disabled' : (data?.state || 'offline').toLowerCase();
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

  public get forbidden() {
    return this._forbidden;
  }

  // yzc - 全线禁用小车：带斜杠(flash_off)悬停「全线禁用」，无斜杠悬停「全线启用」
  public get forbiddenTooltip(): string {
    return this._forbidden ?
      'routes.device.monitor.forbiddenvehicle' :
      'routes.device.monitor.forbiddenvehicleEnable';
  }

  public scopeChanged = async (index: number) => {
    if (index !== this._scope.selected) {
      this._loading = true;
      this._device = null;
      await this._visual.draw(this._scope.selected = index);
      this._layer.items = this._visual.layer;
      this._layer.selected = -1;
      this._devices = {};
      this._vehicles = {};
      let res: any = await this._httpService.get('devices');
      if (res) {
        const data = {};
        for (const item of res.items) {
          this._devices[item.id] = { type: item.type };
          let raw = {};
          try { raw = item.data ? JSON.parse(item.data) : {}; } catch (e) { raw = {}; }
          data[item.id] = {
            raw: raw,
            loaded: item.loaded,
            state: (item.state || 'offline').toLowerCase(),
            error: item.error,
            instruction: item.instruction,
            enabled: item.enabled !== undefined ? item.enabled : true
          };
        }
        this._visual.refresh(data, false);
      }

      res = await this._httpService.get('cells');
      if (res) {
        const data = {};
        for (const item of res) {
          data[item.id] = { loaded: item.loaded };
        }
        this._visual.refresh(data, false);
      }

      await this._applyVehiclePositions();

      // yzc - 大屏首次进入时默认选中第一台四向车，右侧详情区保持饱满
      if (!this._device && this.vehicles.length) {
        this._device = this.vehicleDetail(this.vehicles[0].id);
      }

      if (this._pendingBroadcast) {
        this._applyBroadcast(this._pendingBroadcast, false);
        this._pendingBroadcast = null;
      }

      // yzc - 等设备和实时坐标就绪后再定焦，确保初始画面包含全部设备且居中
      this._visual.fit();
      this._loadDashboardData();
      this._visual.visible(this._layer.selected);
      this._loading = false;
    }
  }

  //切换Tag 页    给你写备注
  public layerChanged = (index: number) => {
    if (index !== this._layer.selected) {
      this._visual.visible(this._layer.selected = index);
      index < 0 ? this._visual.panoramic() : this._visual.top();
      // yzc - 切换透视视图时退出选点模式
      if (index < 0 && this._pickMode) {
        this.cancelPickTaskMode(false);
      }
    }
  }

  public search = (device: string, tooltip?: any) => {
    if (device && this._visual) {
      if (!this._visual.tooltip(device) && tooltip) {
        tooltip.show();
        setTimeout(() => tooltip.hide(), 1000);
      }
    }
  }

  public searchValue = '';

  public searchDevice = (value: string = this.searchValue) => {
    const keyword = (value || '').trim();
    if (keyword && !this._visual?.tooltip(keyword)) {
      this._toastService.show(this._i18nService.translate('routes.device.monitor.notfound'));
    }
  };

  public detail = (e: any) => {
    if (this._device = e) {
      switch (e.logicType ??= this._devices[e.id]?.type && this._devices[e.id].type.replace(this._devices[e.id].type[0], this._devices[e.id].type[0].toLowerCase()) || e.type) {
        default:
          if (e.data) {
            if (e.data.instruction) {
              if (e.data.instruction != e.instruction?.number) {
                e.instruction = null;
                // this._httpService.get(`instructions?number=${e.data.instruction}`).then((res: any) => {
                this._httpService.get(this._device.type === 'rgv' ? `rmsinstructions/instructions?number=${e.data.instruction}` : `instructions?number=${e.data.instruction}`).then((res: any) => {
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
        case 'charger':
          this._dialogService.prompt(this._i18nService.translate('routes.device.monitor.state'), null, {
            title: `${this._i18nService.translate('routes.device.types.charger.name')} #${this._device.id}`,
            type: 'select',
            range: { true: this._i18nService.translate('routes.device.types.charger.instructions.enable'), false: this._i18nService.translate('routes.device.types.charger.instructions.disable') },
            required: true
          }).then((res?: boolean) => {
            if (res !== undefined) {
              this._httpService.put(`charge/${this._device.id}`, { loaded: res });
            }
          });
          break;
        case 'bin':
          // yzc - 选点模式或无「修改货位状态」权限时不打开改货弹窗
          if (this._pickMode || !this.canChangeCell) {
            break;
          }
          this._dialogService.open(MonitorBinComponent, {
            data: { id: e.data.id }
          });
          break;
      }
    }
    else {
      this._device = null;
    }
  };

  public command = async (command: string) => {
    if (this._device.type === 'rgv') {
      if (await this._dialogService.confirm(this._i18nService.translate('shared.notification.confirm'))) {
        if (command === 'enable' || command === 'disable') {
          const res = await this._httpService.put(`forbidden/${this._device.id}`, { status: command }).catch(e => {
            this._toastService.show(e.error?.errorMessage ?
              `${this._i18nService.translate(`server.${e.error.errorMessage}`)} (${e.error.errorMessage})` :
              this._i18nService.translate('shared.notification.unknown'));
          });
          if (res !== undefined) {
            this._toastService.show(this._i18nService.translate('shared.notification.success'));
          }
        }
        else {
          this._toastService.show(this._i18nService.translate('shared.notification.success'));
        }
      }
      return;
    }

    if (await this._dialogService.confirm(this._i18nService.translate('shared.notification.confirm'))) {
      const res = await this._httpService.post(`devices/${this._device.id}/command`, { command }).catch(e => {
        this._toastService.show(e.error?.errorMessage ?
          `${this._i18nService.translate(`server.${e.error.errorMessage}`)} (${e.error.errorMessage})` :
          this._i18nService.translate('shared.notification.unknown'));
      });
      if (res !== undefined) {
        this._toastService.show(this._i18nService.translate('shared.notification.success'));
      }
    }


  };

  public instruct = () => {
    this._dialogService.open(MonitorInstructComponent, {
      data: {
        id: this._device.id,
        type: this._device.logicType,
        instructions: this._instruction.instruction[this._device.logicType],
        devices: Object.keys(this._devices)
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
      this._toastService.show(this._i18nService.translate('routes.device.monitor.pickOverviewDenied'));
      return;
    }
    this._pickMode = true;
    this._visual.pickMode = true;
    this._pickKind = null;
    this._pickStart = null;
    this._pickEnd = null;
    this._pickHint = this._i18nService.translate('routes.device.monitor.pickStartHint');
    this._toastService.show(this._pickHint);
  };

  // yzc - 退出选点建任务模式
  private cancelPickTaskMode = (showToast = false) => {
    this._pickMode = false;
    this._visual.pickMode = false;
    this._pickKind = null;
    this._pickStart = null;
    this._pickEnd = null;
    this._pickHint = null;
    if (showToast) {
      this._toastService.show(this._i18nService.translate('routes.device.monitor.pickTaskCanceled'));
    }
  };

  // yzc - 处理货格/输送线/提升机单击选点（以第一个目标类型为基准，类型不一致时不命中）
  private onCellPick = async (target: { kind: 'bin' | 'conveyor' | 'elevator', id: string }) => {
    if (!this._pickMode) {
      return;
    }
    // yzc - 提升机：单击直接弹出换层建任务窗
    if (target.kind === 'elevator') {
      if (this._pickStart && this._pickKind !== 'elevator') {
        return;
      }
      await this.openElevatorPickTaskDialog(target.id);
      return;
    }
    if (this._pickStart && this._pickKind === 'elevator') {
      return;
    }
    if (!this._pickStart) {
      this._pickKind = target.kind;
      this._pickStart = target.id;
      this._pickHint = target.kind === 'conveyor' ?
        this._i18nService.translate('routes.device.monitor.pickConveyorEndHint', { start: target.id }) :
        this._i18nService.translate('routes.device.monitor.pickEndHint', { start: target.id });
      this._toastService.show(this._pickHint);
      return;
    }
    // yzc - 与起点类型不一致时静默忽略，不弹错
    if (target.kind !== this._pickKind) {
      return;
    }
    this._pickEnd = target.id;
    await this.openPickTaskDialog();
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

  // SHK 更新 - 选点完成后按类型打开对应弹窗
  private openPickTaskDialog = async () => {


    const startRaw = this._pickStart ?? '';
    const endRaw = this._pickEnd ?? '';
    const startVal = startRaw.toString().trim();
    const endVal = endRaw.toString().trim();
  
    //SHK 校验  有傻逼填null
    if (!startVal) {
      this._toastService.show(this._i18nService.translate('routes.device.monitor.pickStartEmptyTip'));
      return;
    }
    if (!endVal) {
      this._toastService.show(this._i18nService.translate('routes.device.monitor.pickEndEmptyTip'));
      return;
    }



    if (this._pickKind === 'conveyor') {
      await this._dialogService.open(MonitorInstructComponent, {
        data: {
          type: 'conveyor',
          pickTask: true,
          instructions: this._instruction.instruction.conveyor,
          devices: Object.keys(this._devices),
          // device: this._pickStart,
          // forward: this._pickStart,
          // original: this._pickStart,
          // destination: this._pickEnd
          device: startVal,
          forward: startVal,
          original: startVal, // 清洗后无空/空格
          destination: endVal
        }
      });
    }
    else {
      await this._dialogService.open(VehicleTaskEditComponent, {
        data: {
          // original: this._pickStart,
          // destination: this._pickEnd
          original: startVal,
          destination: endVal
        }
      });
    }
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

  private async connect(): Promise<void> {
    if (this._alive) {
      this._hub = await this._signalrService.connect('monitor', {
        broadcast: (data: any) => {
          data = JSON.parse(data);
          if (!this._visual || this._loading) {
            // 加载期间的推送合并暂存，不能只留最后一次（否则前面推送里的车状态会丢）
            this._pendingBroadcast = this._pendingBroadcast || {};
            for (const key in data) {
              this._pendingBroadcast[key] = this._mergeDeviceData(this._pendingBroadcast[key], data[key]);
            }
            return;
          }
          this._applyBroadcast(data, true);
        }
      }).catch(e => {
        if (e) {
          setTimeout(async () => await this.connect(), 5000);
        }
      });
    }
  }

  private _applyBroadcast(data: any, tween: boolean): void {
    for (const key in data) {
      data[key].state = data[key]?.state?.toLowerCase?.() ?? data[key]?.state;

      if (/^10\d{2}$/.test(key) && !this._devices[key]) {
        this._devices[key] = { type: 'Rgv' };
      }

      if ('enabled' in data[key]) {
        const enabledStr = data[key].enabled;
        if (typeof enabledStr === 'string') {
          if (enabledStr === 'disable') {
            data[key].enabled = false;
          } else if (enabledStr === 'enable') {
            data[key].enabled = true;
          }
        }
      }

      if (data[key].state === 'error' && this._devices[key]?.type === 'Rgv' && data[key].raw?.ErrorList) {
        data[key].error = data[key].raw.ErrorList.split(';');
      }

      if (this._devices[key]?.type === 'Rgv') {
        // yzc - 推送里没有 enabled 等字段，首次推送要在已有车辆数据上合并，否则 enabled 丢失、详情面板按钮全部隐藏
        this._rgvLive[key] = this._mergeDeviceData(this._rgvLive[key] ?? this._vehicles[key], data[key]);
        this._vehicles[key] = this._rgvLive[key];
      }
    }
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

    this._visual.refresh(data, tween);
    this._visual.visible(this._layer.selected);
  }

  // yzc - 从 RCS_VEHICLES 补充四向车坐标（格式：Tier-Bay-Row，如 01-01-01）
  private async _applyVehiclePositions(): Promise<void> {
    const res: any = await this._httpService.get('vehiclesview');
    if (!res?.items?.length) {
      return;
    }

    const vehicleData: any = {};
    for (const vehicle of res.items) {
      const id = String(vehicle.rmsId);
      if (!this._devices[id]) {
        this._devices[id] = { type: 'Rgv' };
      }

      // 收到过推送的车以推送数据为准（实时位置和状态），车表只补推送里没有的字段
      const live = this._rgvLive[id];
      const coords = this._parseVehicleCoordinate(vehicle);
      if (!coords) {
        if (live) {
          vehicleData[id] = cloneDeep(live);
          this._vehicles[id] = vehicleData[id];
        }
        continue;
      }

      const base: any = {
        raw: {
          Tier: coords.tier,
          Bay: coords.bay,
          Row: coords.row,
          BatteryStatus: vehicle.battey,
          ChargeStatus: vehicle.batteing,
          currentCell: vehicle.currentCell,
          realCell: vehicle.realCell
        },
        loaded: 0,
        state: 'offline',
        error: 0,
        instruction: vehicle.taskNo || 0,
        enabled: vehicle.auto !== 0
      };
      vehicleData[id] = live ? this._mergeDeviceData(base, live) : base;
      this._vehicles[id] = vehicleData[id];
    }

    if (Object.keys(vehicleData).length > 0) {
      this._visual.refresh(vehicleData, false);
    }
  }

  /**
   * yzc - 大屏指标：进行中任务取 control，设备故障取 state=Error 的 devices
   */
  private _loadDashboardData(): void {
    // yzc - 大屏常开，面板数据每 30 秒刷新一次；重复调用只保留一个定时器
    clearTimeout(this._dashboardTimer);
    if (!this._alive) {
      return;
    }
    this._dashboardTimer = setTimeout(() => this._loadDashboardData(), 30000);

    this._httpService.get('control', { sort: '~beginTime', offset: '0', limit: '50' })
      .then((res: any) => {
        const items = Array.isArray(res?.items) ? res.items : [];
        // yzc - 进行中 = 0 等待 / 7 任务获取 / 10 输送机运行 / 11 四向车运行；12 送货完成不算
        this._tasks = items
          .filter((item: any) => ['0', '7', '10', '11'].includes(String(item?.status)))
          .slice(0, 8);
      })
      .catch(() => this._tasks = []);

    this._httpService.get('devices', { state: 'Error', sort: 'timestamp', offset: '0', limit: '1' })
      .then((res: any) => {
        const items = Array.isArray(res?.items) ? res.items : [];
        // yzc - 底部列表已移除，只保留指标卡需要的故障总数
        this._alarmTotal = Number(res?.total) || items.length;
      })
      .catch(() => this._alarmTotal = 0);
  }

  // 合并同一设备的两次数据：后者覆盖前者，raw 按字段合并（离线推送只带 state，保留上次位置）
  private _mergeDeviceData(prev: any, next: any): any {
    const merged = Object.assign({}, prev, cloneDeep(next));
    if (prev?.raw && next?.raw) {
      merged.raw = Object.assign({}, prev.raw, cloneDeep(next.raw));
    }
    return merged;
  }

  private _parseVehicleCoordinate(vehicle: any): { tier: number, bay: number, row: number } | null {
    const cell = String(vehicle.realCell || vehicle.currentCell || '');
    const parts = cell.split('-');
    if (parts.length === 3) {
      const tier = Number(parts[0]);
      const bay = Number(parts[1]);
      const row = Number(parts[2]);
      if ([tier, bay, row].every(value => Number.isFinite(value))) {
        return { tier, bay, row };
      }
    }
    const tier = Number(vehicle.currentLayer);
    if (Number.isFinite(tier) && tier > 0) {
      return { tier, bay: 0, row: 0 };
    }
    return null;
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




  public forbid = async (value: boolean) => {
    if (await this._dialogService.confirm(this._i18nService.translate('shared.notification.confirm'))) {
      const res: any = await this._httpService.put('forbidden', { loaded: value }).catch(e => {
        this._toastService.show(e.error?.errorMessage ?
          `${this._i18nService.translate(`server.${e.error.errorMessage}`)} (${e.error.errorMessage})` :
          this._i18nService.translate('shared.notification.unknown'));
      });
      if (res !== undefined) {
        this._forbidden = res;
      }
    }
  }
}
