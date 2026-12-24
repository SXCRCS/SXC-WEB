import { ElementRef, NgZone } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { EventEmitter } from 'events';
import { firstValueFrom, Subject, takeUntil, timeout } from 'rxjs';
import { debounce } from 'lodash-es';
import { BoxGeometry, BufferGeometry, Color, DoubleSide, ExtrudeGeometry, LineBasicMaterial, LineSegments, Material, Matrix4, Mesh, MeshBasicMaterial, MOUSE, Shape, ShapeGeometry, Spherical, TOUCH, Vector2, Vector3 } from 'three';
import { TextGeometry } from 'three/examples/jsm/geometries/TextGeometry.js';
import { FontLoader } from 'three/examples/jsm/loaders/FontLoader.js';
import { CSS2DObject } from 'three/examples/jsm/renderers/CSS2DRenderer.js';
import { CSG } from 'three-csg-ts';
import { Easing, Tween, getAll as getAllTweens, update } from '@tweenjs/tween.js';
import { Three } from '../../../shared/utilities/three';
import { CameraDrag, verticalShift } from './camera-drag';
import { FloorMap, FloorRoute, cellId } from './floor-map';
import type { VisualEquipment } from './equipment-telemetry';
import { PlanNavigation, type LevelI18n } from './plan-navigation';
import { MonitorPlan3D, PlanTheme } from './monitor.plan3d';
import { monitorEquipment } from './monitor-fleet';

/** 监控画布主题色，由组件从 --map-* / --state-* 读取后传入 */
export interface MonitorCanvasTheme extends PlanTheme {
  font: string;
  line: string;
  infra: string;
  tooltipBg: string;
  tooltipText: string;
}

/** 3d.json 的 view 可选配置，不写则按地图长宽、层数自动计算 */
interface ViewConfig {
  /** 画布铺满时四周留白 px，默认 24 */
  fitPadding?: number;
  /** 默认镜头；elevation/azimuth 单位为度，distance 为相机到中心的距离 */
  panoramic?: {
    elevation?: number;
    azimuth?: number;
    distance?: number;
  };
}

interface Device {
  id: string;
  type: string;
  model?: 'transfer' | 'dispenser';
  pickByCell: boolean;
  layer: number;
  data?: any;
}

/** 相机视场角：窄视角接近轴测图，远近格子大小一致 */
const FOV = 24;

/**
 * 监控透视图：负责地图加载、镜头操作、点选与提示；图形由 MonitorPlan3D 绘制
 */
export class MonitorCanvas extends EventEmitter {
  private readonly _dispose = new Subject<void>();
  private _disposed = false;
  private _paused = false;
  private _three: Three;
  private _drag: CameraDrag;
  private _plan: MonitorPlan3D;
  private _equipment?: Readonly<Record<string, VisualEquipment>>;
  private _theme: MonitorCanvasTheme;
  private _layout: any;
  private _scope: number;
  private _fleetOf: any;
  private _fleet: any[] = [];
  private _host: HTMLElement;
  private _hostSize = '';
  private _material: { infra: MeshBasicMaterial, line: LineBasicMaterial, font: MeshBasicMaterial };
  private _infrastructure: Mesh[] = [];
  private _device: { [id: string]: Device } = {};
  // 货格载货状态，切换主题重建图形时回放
  private _cells = new Map<string, any>();
  private _tooltip: CSS2DObject;
  private _hoverTip: HTMLDivElement;
  private _spread = false;
  private _activeLayer = -1;
  private _perspectiveLayer = -1;
  private _shaft = '';
  private _navigation?: PlanNavigation;
  private _nextBadges = 0;
  // 默认镜头
  private _home = { position: new Vector3(), target: new Vector3() };
  private _cameraTween: Tween<any>;
  // 用户动过视角后，窗口尺寸变化、数据刷新都不再重置镜头，直到点“复位”或切换视图
  private _viewMoved = false;
  private _press = { x: 0, y: 0 };

  constructor(private _httpClient: HttpClient, private _zone: NgZone, private _language?: LevelI18n) {
    super();
  }

  public get has3D(): boolean { return !!this._three; }

  /** 区域范围 */
  public get scope(): any[] {
    return this._layout?.map((item: any) => item.scope) ?? [];
  }

  /** 楼层名称 */
  public get layer(): any[] {
    return this._layout?.[this._scope]?.layer ?? [];
  }

  public get layout(): any {
    return this._layout?.[this._scope];
  }

  public deviceInfo(id: string): Device {
    return this._device[id];
  }

  /** 当前区域的四向车，按编号排序。模板每次变更检测都会读，只在区域变化时重算 */
  public get rgvDevices(): any[] {
    if (this._fleetOf !== this.layout) {
      this._fleetOf = this.layout;
      this._fleet = (this.layout?.device ?? [])
        .filter((item: any) => item.type === 'rgv')
        .sort((a: any, b: any) => String(a.id).localeCompare(String(b.id), undefined, { numeric: true }));
    }
    return this._fleet;
  }

  // ---------------------------------------------------------------- 生命周期

  public async init(canvas: ElementRef, theme: MonitorCanvasTheme): Promise<void> {
    const data = await firstValueFrom(this._httpClient.get<any[]>(`assets/settings/3d.json?timestamp=${Date.now()}`)
      .pipe(timeout(15_000), takeUntil(this._dispose)));
    if (this._disposed) return;
    if (!Array.isArray(data) || !data.length || data.some(area =>
      !area || ![area.layer, area.stock, area.track].some(rows => Array.isArray(rows) && rows.length)
      || (area.layer != null && !Array.isArray(area.layer)) || (area.device != null && !Array.isArray(area.device)))) {
      throw new Error('Invalid map layout');
    }
    this._theme = theme;
    this._material = {
      infra: new MeshBasicMaterial({ color: theme.infra, transparent: true, opacity: .25, depthWrite: false, side: DoubleSide }),
      line: new LineBasicMaterial({ color: theme.line }),
      font: new MeshBasicMaterial({ color: theme.font })
    };
    this._layout = data.map(area => ({ ...area, device: monitorEquipment(area.device) }));
    this._host = canvas.nativeElement;
    try {
      // 画布的鼠标事件放到 zone 外，否则每次移动都会触发整页变更检测
      this._three = this._zone.runOutsideAngular(() => new Three(this._host, FOV));
    } catch {
      // Keep the layout and device model usable when the browser has no WebGL.
      return;
    }
    // 按像素预算超采样，空闲时低帧率，照顾现场核显
    this._three.pixelBudget = 1.6e6;
    this._three.maxPixelRatio = Math.min(2, (window.devicePixelRatio || 1) * 1.5);
    this._three.idleFps = 10;
    this._three.isBusy = () => getAllTweens().length > 0;
    this._three.applyPixelBudget();
    this._three.onrender.subscribe(update);
    this._three.onrender.subscribe(() => this._tick());
    // 加载途中可能已离开页面
    if (this._paused) this._three.pause();
    else this._run();
    this._createHoverTip();
    this._applyTooltipTheme();
    this._zone.runOutsideAngular(() => this._bindEvents(this._three.surface));
  }

  /** 渲染循环放到 zone 外，否则每画一帧都会触发整页变更检测 */
  private _run(): void {
    this._zone.runOutsideAngular(() => this._three.resume());
  }

  /** 页面离开后停止渲染；数据仍可继续刷新到场景里 */
  public pause(): void {
    this._paused = true;
    this._hideHoverTip();
    this._three?.pause();
  }

  public resume(): void {
    this._paused = false;
    if (!this._three) return;
    // 离开期间窗口可能变过大小，先对齐尺寸再画
    this._tick();
    this._run();
  }

  private _bindEvents(surface: HTMLElement): void {
    surface.onmousemove = debounce((e: MouseEvent) => this._updateHoverTip(e), 25);
    surface.onmouseleave = () => this._hideHoverTip();
    surface.onselectstart = () => false;
    surface.onclick = e => this._click(e);
    surface.ondblclick = e => this._dblclick(e);
    surface.addEventListener('pointerdown', e => {
      this._press = { x: e.clientX, y: e.clientY };
      this._interruptCamera();
      this._hideHoverTip();
    });
    // 注册在上面的打断动画之后
    this._drag = new CameraDrag(this._three, raycaster => this._plan?.hover(raycaster) ?? null);
    // 先于 OrbitControls 处理：平移视角使鼠标所指的点保持不动，再由它缩放距离
    surface.addEventListener('wheel', e => this._zoomToCursor(e), { capture: true, passive: false });
    let touch = 0;
    surface.ontouchstart = e => {
      touch++;
      setTimeout(() => touch = 0, 500);
      if (touch > 1) {
        this._dblclick(e);
        touch = 0;
      }
    };
  }

  public dispose(): void {
    this._disposed = true;
    this._dispose.next();
    this._dispose.complete();
    this._cameraTween?.stop();
    this._navigation?.dispose();
    this._hoverTip?.remove();
    this._plan?.dispose();
    this._three?.onrender.unsubscribe();
    this._three?.dispose();
  }

  /** 绘制区域 */
  public async draw(scope: number): Promise<void> {
    if (this._scope !== scope) this._equipment = undefined;
    this._scope = scope;
    // Yield to layout without losing exceptions thrown by the deferred draw.
    await new Promise<void>(resolve => setTimeout(resolve));
    if (this._disposed || scope !== this._scope) return;
    this._clearInfra();
    this._cells.clear();
    this._device = {};
    for (const item of this.layout.device ?? []) {
      this._device[item.id] = { id: item.id, type: item.type, model: item.model, pickByCell: item.pickByCell === true, layer: item.layer ?? 0 };
    }
    if (!this._three) return;
    this._activeLayer = this._perspectiveLayer = -1;
    this._shaft = '';
    this._spread = false;
    this._buildPlan();
    this._buildInfra();
    this._viewMoved = false;
    this._setupControls();
    this._jumpHome();
  }

  private _buildPlan(): void {
    this._plan?.dispose();
    this._plan = new MonitorPlan3D(this.layout, this._theme, () => this._three?.markActive(600));
    if (this._equipment) this._plan.refreshEquipment(this._equipment);
    this._three.scene.onBeforeRender = (_renderer, _scene, camera) => {
      // Three updates matrixWorld before this hook and builds the frustum after it.
      // Use the same inverse for event picking, CSS pins and renderer, including resize.
      const projection = camera.projectionMatrix, p = projection.elements;
      const k = this._drag.shift;
      if (Math.abs(p[7] - k) > 1e-10) {
        p[7] = k;
        p[6] = -k * p[10];
        camera.projectionMatrixInverse.copy(projection).invert();
      }
      this._plan.updateDensity(camera, this._host.clientHeight);
    };
    this._navigation?.dispose();
    const lifts = (this.layout.device || []).filter((d: any) => d.type === 'elevator').map((d: any) => String(d.id));
    this._navigation = this._plan.floors > 1 ? new PlanNavigation(this._host, this._plan.floors, this.layer, lifts,
      (index, id) => this.focus(index, id),
      index => this.emit('floorclick', index), this._language) : undefined;
    this._navigation?.mode(this._perspectiveLayer, this._shaft);
    this._nextBadges = 0;
    this._three.scene.add(this._plan.root);
  }

  /** 逐帧：核对画布尺寸；有车在跑或有路线在流动时 30 帧，静止时回到空闲帧率 */
  private _tick(): void {
    if (!this._plan) {
      return;
    }
    const { clientWidth, clientHeight } = this._host;
    const size = `${clientWidth}x${clientHeight}`;
    if (clientWidth && clientHeight && size !== this._hostSize) {
      this._hostSize = size;
      this._three.resize(clientWidth, clientHeight);
      if (!this._viewMoved && !this._cameraTween?.isPlaying()) {
        this._jumpHome();
      }
    }
    this._three.idleFps = this._plan.animated ? 30 : 10;
    this._plan.tick(performance.now());
    this._plan.arrangePins(this._three.camera, clientWidth, clientHeight);
    const now = performance.now();
    if (this._navigation && this._activeLayer < 0 && now >= this._nextBadges) {
      this._navigation.update(this._plan.badges(), this._plan.shaftLabel(this._shaft));
      this._nextBadges = now + 250;
    }
  }

  // ---------------------------------------------------------------- 构筑物（3d.json 的 infra）

  private _clearInfra(): void {
    for (const mesh of this._infrastructure) {
      mesh.traverse((item: any) => item.geometry?.dispose());
      if (mesh.userData.ownMaterial) {
        (mesh.material as Material).dispose();
      }
      this._three.scene.remove(mesh);
    }
    this._infrastructure = [];
  }

  private _addInfra(mesh: Mesh, item: any, kind: string, ownMaterial = false): void {
    mesh.userData = { layer: item.layer, kind, ownMaterial };
    this._three.scene.add(mesh);
    this._infrastructure.push(mesh);
  }

  private _buildInfra(): void {
    const layout = this.layout, texts: any[] = [];
    for (const item of layout.infra ?? []) {
      switch (item.type) {
        case 'flat': {
          // 无色的是地面，由立体平面图自己画；充电位图案同理
          if (!item.color || this._onCharging(item)) {
            break;
          }
          const points = item.size.xy ?? [[0, 0], [item.size.x, 0], [item.size.x, item.size.y], [0, item.size.y]];
          const mesh = new Mesh(new ShapeGeometry(this._shape(points)), new MeshBasicMaterial({ color: item.color, side: DoubleSide }));
          mesh.position.set(item.pos.x, item.pos.z, item.pos.y);
          mesh.rotateX(Math.PI / 2);
          this._addInfra(mesh, item, 'mark', true);
          break;
        }
        case 'cube':
          this._addInfra(this._buildCube(item), item, 'cube');
          break;
        case 'path': {
          const points = item.point.map(([x, y]: number[]) => new Vector3(item.pos.x + x, item.pos.z, item.pos.y + y));
          const mesh = new Mesh();
          mesh.add(new LineSegments(new BufferGeometry().setFromPoints(points), this._material.line));
          this._addInfra(mesh, item, 'path');
          break;
        }
        case 'text':
          texts.push(item);
          break;
      }
    }
    this._arrangeInfra();
    if (texts.length) {
      new FontLoader().load('/assets/fonts/arial.json', font => {
        // 字体加载期间可能已切换区域
        if (layout !== this.layout) {
          return;
        }
        for (const item of texts) {
          const mesh = new Mesh(new TextGeometry(item.content, { font, height: 0, size: item.size }), this._material.font);
          mesh.position.set(item.pos.x, item.pos.z, item.pos.y);
          mesh.rotateX(-Math.PI / 2);
          this._addInfra(mesh, item, 'text');
        }
        this._arrangeInfra();
      });
    }
  }

  private _shape(points: number[][], dx = 0, dy = 0): Shape {
    return new Shape(points.map(([x, y]) => new Vector2(dx + x, dy + y)));
  }

  /** 立方体或沿某一轴拉伸的截面（size.xy / yz / xz），sub 为要挖掉的部分 */
  private _buildCube(item: any): Mesh {
    const { pos, size } = item;
    const extrude = (shape: Shape, depth: number) => new Mesh(new ExtrudeGeometry(shape, { depth, bevelEnabled: false }));
    const box = (p: any, s: any) => {
      const mesh = new Mesh(new BoxGeometry(s.x, s.z, s.y));
      mesh.position.set(p.x + s.x / 2, p.z + s.z / 2, p.y + s.y / 2);
      return mesh;
    };
    let mesh: Mesh;
    if (size.xy) {
      mesh = extrude(this._shape(size.xy, pos.x, pos.y), size.z);
      mesh.position.setY(pos.z + size.z);
      mesh.rotateX(Math.PI / 2);
    }
    else if (size.yz) {
      mesh = extrude(this._shape(size.yz, pos.y, pos.z), size.x);
      mesh.position.setX(pos.x + size.x);
      mesh.rotateY(-Math.PI / 2);
    }
    else if (size.xz) {
      mesh = extrude(this._shape(size.xz, pos.x, pos.z), size.y);
      mesh.position.setZ(pos.y);
    }
    else {
      mesh = box(pos, size);
    }
    if (item.sub) {
      mesh.updateMatrix();
      let csg = CSG.fromMesh(mesh);
      for (const sub of item.sub) {
        const cut = box(sub.pos, sub.size);
        cut.updateMatrix();
        csg = csg.subtract(CSG.fromMesh(cut));
      }
      mesh = csg.toMesh(mesh.matrix as Matrix4);
    }
    mesh.material = this._material.infra;
    return mesh;
  }

  private _onCharging(item: any): boolean {
    const step = Number(this.layout.axis?.step) || 11;
    const index = Math.round(Math.log2(Number(item.layer) || 1));
    return !!this._plan.map(index)?.cells.get(cellId(index + 1, Math.round(item.pos.x / step), Math.round(item.pos.y / step)))?.charging;
  }

  /** 构筑物随楼层展开；轨道线只在该层没有配 track 时显示 */
  private _arrangeInfra(): void {
    const tracks = this.layout.track ?? [];
    for (const mesh of this._infrastructure) {
      const { kind, layer = 0 } = mesh.userData;
      const replaced = kind === 'path' && tracks.some((ranges: any, i: number) => ranges?.length && (layer & (1 << i)));
      this._plan.placeInfra(mesh);
      const shown = this._activeLayer >= 0 ? this._activeLayer : this._perspectiveLayer;
      mesh.visible = !this._shaft && !replaced && (shown < 0 || ((1 << shown) & layer) > 0);
    }
  }

  // ---------------------------------------------------------------- 镜头

  /** 排比列多：平面图需旋转成横向，透视图也按此朝向 */
  public get wide(): boolean {
    return this._plan?.wide ?? true;
  }

  /** 只读：三维单层观察使用 1 基楼层号；总览、井道没有当前层。 */
  public get perspectiveTier(): number | null {
    return this._perspectiveLayer < 0 ? null : this._perspectiveLayer + 1;
  }

  public get spread(): boolean {
    return this._spread;
  }

  /** 展开/叠放楼层 */
  public set spread(value: boolean) {
    if (!this._plan) return;
    if (this._shaft || this._perspectiveLayer >= 0) this.focus(-1);
    this._spread = value;
    this.panoramic();
  }

  /** A local cutaway never toggles the 2D route or the operational scope. Track a shaft, not
   * a guessed car trajectory: the camera stays fixed while real position feedback moves its deck. */
  public focus(index: number, shaft = ''): void {
    if (!this._plan || this._activeLayer >= 0 || !Number.isInteger(index) || index < -1 ||
        index >= this._plan.floors || (shaft && this._device[shaft]?.type !== 'elevator')) return;
    this._spread = false;
    this._perspectiveLayer = shaft ? -1 : index;
    this._shaft = shaft;
    this._plan.solo(this._perspectiveLayer, shaft);
    this._navigation?.mode(this._perspectiveLayer, shaft);
    this._nextBadges = 0;
    this._hideHoverTip();
    if (this._tooltip) { this._three.scene.remove(this._tooltip); this._tooltip = null; }
    this.panoramic();
  }

  /** 镜头和层间距平滑回到默认位置。过渡中随时可以拖动或滚轮打断，控制器不会被锁住 */
  public panoramic(): void {
    if (!this._plan) {
      return;
    }
    this._viewMoved = false;
    this._cameraTween?.stop();
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      this._jumpHome();
      return;
    }
    this._drag.cancel();
    const plan = this._plan, from = plan.gap, upright = this._drag.upright;
    const { camera, controls } = this._three;
    const target = controls.target.clone();
    const start = new Spherical().setFromVector3(camera.position.clone().sub(target));
    const end = new Spherical(), offset = new Vector3();
    this._three.markActive(500, true);
    this._cameraTween = new Tween({ val: 0 }).to({ val: 1 }, 450).easing(Easing.Quadratic.InOut)
      .onUpdate(({ val }) => {
        if (plan !== this._plan) {
          return;
        }
        this._setGap(from + (this._gap() - from) * val);
        this._computeHome();
        // 绕着目标点走弧线、取较近的转向，转过大半圈再复位时也不会从货架中间穿过
        end.setFromVector3(offset.subVectors(this._home.position, this._home.target));
        const turn = end.theta - start.theta;
        offset.setFromSphericalCoords(
          start.radius + (end.radius - start.radius) * val,
          start.phi + (end.phi - start.phi) * val,
          start.theta + Math.atan2(Math.sin(turn), Math.cos(turn)) * val);
        controls.target.lerpVectors(target, this._home.target, val);
        camera.position.copy(controls.target).add(offset);
        this._drag.upright = upright + (1 - upright) * val;
        camera.lookAt(controls.target);
      })
      .start();
  }

  /** 数据就绪后重新铺满，用户已调过视角则不动 */
  public fit(): void {
    if (this._plan && !this._viewMoved) {
      this._jumpHome();
    }
  }

  private _jumpHome(): void {
    const { camera, controls } = this._three;
    this._drag.cancel();
    this._drag.upright = 1;
    this._setGap(this._gap());
    this._computeHome();
    camera.position.copy(this._home.position);
    controls.target.copy(this._home.target);
    controls.update();
  }

  private _setGap(gap: number): void {
    this._plan.setGap(gap);
    this._arrangeInfra();
  }

  private get _view(): ViewConfig {
    return this.layout?.view ?? {};
  }

  private get _aspect(): number {
    return this._host.clientWidth / Math.max(1, this._host.clientHeight);
  }

  private _gap(): number {
    return this._plan.gapFor(this._spread, this._angles().elevation, this._aspect);
  }

  /** 默认朝向与平面图一致；3d.json 的 view.panoramic 可覆盖 */
  private _angles(): { elevation: number, azimuth: number } {
    const rad = Math.PI / 180, config = this._view.panoramic;
    const yaw = this._shaft ? 40 : this._perspectiveLayer >= 0 ? 8 : this._spread ? 16 : this._plan.floors > 4 ? 37 : 28;
    return {
      elevation: (config?.elevation ?? this._plan.elevationFor(this._spread, this._aspect)) * rad,
      azimuth: (config?.azimuth ?? (this._plan.wide ? -90 - yaw : -yaw)) * rad
    };
  }

  /** 按包围点精确计算相机距离和中心，任何地图尺寸、层数都刚好铺满 */
  private _computeHome(): void {
    const width = this._host.clientWidth, height = this._host.clientHeight;
    if (!width || !height) {
      return;
    }
    const { elevation, azimuth } = this._angles();
    const back = new Vector3(Math.sin(azimuth) * Math.cos(elevation), Math.sin(elevation), Math.cos(azimuth) * Math.cos(elevation));
    const right = new Vector3(0, 1, 0).cross(back).normalize(), up = back.clone().cross(right);
    const tanY = Math.tan(FOV * Math.PI / 360), tanX = tanY * width / height;
    const padding = Number(this._view.fitPadding ?? 24);
    // 左侧多留一点给楼层牌
    const padX = Math.max(.5, 1 - 2 * (padding + (this._navigation ? 48 : 34)) / width), padY = Math.max(.5, 1 - 2 * padding / height);
    const corners = this._plan.corners();
    const center = corners.reduce((sum, p) => sum.add(p), new Vector3()).divideScalar(corners.length);
    const k = verticalShift(back.y);
    let distance = 1;
    for (let round = 0; round < 4; round++) {
      const local = corners.map(p => p.clone().sub(center)).map(p => ({ x: p.dot(right), y: p.dot(up), z: p.dot(back) - k * p.dot(up) }));
      distance = Math.max(...local.map(p => p.z + Math.max(Math.abs(p.x) / tanX / padX, Math.abs(p.y) / tanY / padY)));
      const xs = local.map(p => p.x / (distance - p.z)), ys = local.map(p => p.y / (distance - p.z));
      center.addScaledVector(right, (Math.min(...xs) + Math.max(...xs)) / 2 * distance)
        .addScaledVector(up, (Math.min(...ys) + Math.max(...ys)) / 2 * distance);
    }
    distance = Number(this._view.panoramic?.distance) || distance;
    this._three.controls.maxDistance = 2.5 * distance;
    this._home.target.copy(center);
    this._home.position.copy(center).addScaledVector(back, distance);
  }

  /** 鼠标拖动由 CameraDrag 处理；这里管滚轮缩放、方向键和触屏（单指平移，双指缩放旋转） */
  private _setupControls(): void {
    const controls = this._three.controls;
    controls.mouseButtons = { LEFT: null, MIDDLE: MOUSE.DOLLY, RIGHT: null };
    controls.touches = { ONE: TOUCH.PAN, TWO: TOUCH.DOLLY_ROTATE };
    controls.rotateSpeed = .8;
    controls.zoomSpeed = 2.4;
    controls.screenSpacePanning = true;
    controls.minDistance = 60;
    // 没有底面，不允许转到地面以下
    controls.maxPolarAngle = .49 * Math.PI;
  }

  private _interruptCamera(): void {
    this._viewMoved = true;
    if (this._cameraTween?.isPlaying()) {
      this._cameraTween.stop();
      this._setGap(this._gap());
    }
  }

  private _zoomToCursor(e: WheelEvent): void {
    if (!this._plan) {
      return;
    }
    this._interruptCamera();
    const { camera, controls, raycaster } = this._three;
    const scale = Math.pow(.95, controls.zoomSpeed), factor = e.deltaY < 0 ? scale : 1 / scale;
    const distance = camera.position.distanceTo(controls.target), next = distance * factor;
    if (next < controls.minDistance || next > controls.maxDistance) {
      return;
    }
    this._three.aim(e);
    const point = this._plan.hover(raycaster) ?? raycaster.ray.at(distance, new Vector3());
    const shift = point.sub(controls.target).multiplyScalar(1 - factor);
    camera.position.add(shift);
    controls.target.add(shift);
  }

  // ---------------------------------------------------------------- 数据

  /** 显示楼层，-1 为全部 */
  public visible(layer: number): void {
    this._activeLayer = layer;
    this._plan?.solo(layer >= 0 ? layer : this._perspectiveLayer, layer >= 0 ? '' : this._shaft);
    if (layer < 0) this._navigation?.mode(this._perspectiveLayer, this._shaft);
    if (this._plan) {
      this._arrangeInfra();
    }
  }

  public select(id: string): void {
    this._plan?.select(id);
  }

  public route(layer: number, route: FloorRoute | null): void {
    this._plan?.route(layer, route);
    this._three?.markActive(300);
  }

  public planMap(layer: number): FloorMap | null {
    return this._plan?.map(layer) ?? null;
  }

  /** V1 is deliberately limited to the verified 4 × 3 test map. */
  public supportsV1Equipment(): boolean {
    const devices = (this.layout?.device || []).filter((d: any) => ['elevator', 'conveyor'].includes(d.type));
    if (this.layer.length !== 3 || devices.length !== 16) return false;
    for (let col = 1; col <= 4; col++) {
      const lift = devices.find((d: any) => d.type === 'elevator' && String(d.id) === '1500' + col);
      if (!lift || lift.layer !== 7 || lift.pos?.l?.join(',') !== '5,15,25') return false;
      for (let n = 1; n <= 3; n++) {
        const line = devices.find((d: any) => d.type === 'conveyor' && String(d.id) === n + '200' + col);
        if (!line || line.layer !== (1 << (n - 1)) || line.pos.x !== lift.pos.x) return false;
      }
    }
    return true;
  }

  /** 仿真设备只读投影。空快照 = 无遥测；与业务状态、权限和货位库存隔离。 */
  public refreshEquipment(snapshot: Readonly<Record<string, VisualEquipment>>): void {
    this._equipment = snapshot;
    this._plan?.refreshEquipment(snapshot);
  }

  /** 刷新设备与货格状态 */
  public refresh(data: { [key: string]: any }, tween: boolean): void {
    this._three?.markActive(300);
    for (const key in data) {
      const device = this._device[key];
      if (device) {
        device.data = device.data ? Object.assign(device.data, data[key]) : data[key];
        this._plan?.refresh(key, device.data, data[key], tween);
      }
      else if (/^\d{2}-\d{2}-\d{2}$/.test(key)) {
        this._cells.set(key, data[key].loaded);
        this._plan?.refreshCell(key, data[key].loaded);
      }
    }
  }

  /** 更换主题：颜色烘在顶点和贴图里，重建图形后回放当前数据 */
  public theme(theme: MonitorCanvasTheme): void {
    this._theme = theme;
    this._material.infra.color = new Color(theme.infra);
    this._material.line.color = new Color(theme.line);
    this._material.font.color = new Color(theme.font);
    this._applyTooltipTheme();
    if (!this._plan) {
      return;
    }
    const { gap, selected } = this._plan;
    this._buildPlan();
    this._setGap(gap);
    for (const key in this._device) {
      const { data } = this._device[key];
      if (data) {
        this._plan.refresh(key, data, data, false);
      }
    }
    this._cells.forEach((loaded, id) => this._plan.refreshCell(id, loaded));
    this._plan.select(selected);
    this._plan.solo(this._activeLayer >= 0 ? this._activeLayer : this._perspectiveLayer, this._activeLayer >= 0 ? '' : this._shaft);
  }

  // ---------------------------------------------------------------- 点选与提示

  private _pick(e: MouseEvent | TouchEvent): { id?: string, cell?: string, charger?: string } {
    if (!this._plan) {
      return {};
    }
    this._three.aim(e);
    return this._plan.pick(this._three.raycaster);
  }

  /** 画布事件在 zone 外，通知组件时回到 zone 内 */
  private _notify(event: string, data: unknown): void {
    this._zone.run(() => this.emit(event, data));
  }

  /** 单击设备看详情；拖动视角后松手不算点击 */
  private _click(e: MouseEvent): void {
    if (Math.hypot(e.clientX - this._press.x, e.clientY - this._press.y) < 5) {
      const { id, charger } = this._pick(e);
      if (charger) this._notify('charger', charger);
      else if (id) {
        this._notify('inspect', this._device[id]);
      }
    }
  }

  /** 双击货位改载货状态 */
  private _dblclick(e: MouseEvent | TouchEvent): void {
    const { cell } = this._pick(e);
    const target = cell && this._plan.map(Number(cell.slice(0, 2)) - 1)?.cells.get(cell);
    if (target && !target.track) {
      this._notify('inspect', { logicType: 'bin', data: { id: cell } });
    } else if (target?.charging) {
      this._notify('floorclick', Number(cell.slice(0,2)) - 1);
    }
  }

  private _createHoverTip(): void {
    const tip = this._hoverTip = document.createElement('div');
    Object.assign(tip.style, {
      position: 'absolute', zIndex: '10', display: 'none', pointerEvents: 'none',
      padding: '6px 8px', borderRadius: '4px', whiteSpace: 'nowrap'
    });
    this._host.appendChild(tip);
  }

  /** 悬浮编号跟随鼠标，靠近边缘时偏移到光标另一侧 */
  private _updateHoverTip(e: MouseEvent): void {
    // 拖动镜头时不拾取
    if (e.buttons) return;
    const { id, cell, charger } = this._pick(e);
    if (!id && !cell && !charger) {
      this._hideHoverTip();
      return;
    }
    const tip = this._hoverTip, rect = this._host.getBoundingClientRect(), gap = 14;
    tip.textContent = id || cell || charger;
    tip.style.display = 'block';
    const place = (at: number, size: number, limit: number) =>
      Math.max(4, Math.min(at + gap + size > limit - 4 ? at - size - gap : at + gap, limit - size - 4));
    tip.style.left = `${place(e.clientX - rect.left, tip.offsetWidth, rect.width)}px`;
    tip.style.top = `${place(e.clientY - rect.top, tip.offsetHeight, rect.height)}px`;
  }

  private _hideHoverTip(): void {
    if (this._hoverTip) {
      this._hoverTip.style.display = 'none';
    }
  }

  /** 搜索定位：在设备处标注编号并选中；找不到或车辆未定位时返回 false */
  public tooltip(id: string): boolean {
    this._hideHoverTip();
    const anchor = this._device[id] && this._plan?.anchor(id);
    if (!anchor) {
      if (this._tooltip) {
        this._three.scene.remove(this._tooltip);
        this._tooltip = null;
      }
      return false;
    }
    if (!this._tooltip) {
      const element = document.createElement('div');
      Object.assign(element.style, { margin: '14px', padding: '0 8px', borderRadius: '4px', pointerEvents: 'none' });
      this._tooltip = new CSS2DObject(element);
      this._applyTooltipTheme();
      this._three.scene.add(this._tooltip);
    }
    this._tooltip.element.textContent = id;
    this._tooltip.position.copy(anchor);
    this.select(id);
    return true;
  }

  private _applyTooltipTheme(): void {
    for (const element of [this._hoverTip, this._tooltip?.element]) {
      if (element) {
        element.style.color = this._theme.tooltipText;
        element.style.background = this._theme.tooltipBg;
      }
    }
  }
}
