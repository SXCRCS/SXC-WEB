import { PercentPipe } from '@angular/common';
import { AfterViewInit, ChangeDetectionStrategy, ElementRef, NgZone, ViewChild, ChangeDetectorRef, Component, EventEmitter, Input, OnChanges, OnDestroy, Output, SimpleChanges } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { HttpService } from '@app/core/services/http.service';
import { FloorCell, FloorConveyorFrame, FloorEquipment, FloorMap, FloorRailCar, FloorScanner, FloorVehicle, KernelRouteData, PickTarget, carFont, kernelRoute, pitch } from './floor-map';
import { BlockArrow, FloorBlock, FloorTraffic, VehicleRoute, blockArrows, trafficBlocks, trafficRoutes } from './floor-traffic';
import { FloorWindow, PlanDetail, PlanPoint, PlanSize, clamp, planDetail, planProjection } from './floor-viewport';
import { MapKeyComponent } from './map-key.component';
import { NzButtonModule } from 'ng-zorro-antd/button';
import { NzIconModule } from 'ng-zorro-antd/icon';
import { SegmentComponent, SegmentItemDirective } from '@app/shared/components/segment/segment.component';

export interface ConveyorArrowSpec {
  railSpan: number;
  compact: boolean;
  positions: number[];
  loadedEnds: number[] | null;
}

@Component({
  selector: 'app-monitor-floor',
  standalone: true,
  imports: [PercentPipe, TranslatePipe, MapKeyComponent, NzButtonModule, NzIconModule, SegmentComponent, SegmentItemDirective],
  templateUrl: './floor.component.html',
  styleUrls: ['./floor.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class FloorComponent implements AfterViewInit, OnChanges, OnDestroy {
  @Input() map: FloorMap;
  @Input() vehicles: FloorVehicle[] = [];
  @Input() loaded: Set<string>;
  @Input() disabledChargers: string[] = [];
  @Input() selected: string;
  @Input() pickMode: boolean;
  @Input() pickType: PickTarget['kind'] = 'conveyor';
  @Input() mode: 'full' | 'embedded' = 'full';
  @Input() paused = false;
  @Input() highlightCells: { start?: string | null; end?: string | null } | null = null;
  moveSlots: FloorCell[] = [];
  readonly slotPitch = pitch;
  @Input() start: string;
  @Output() inspect = new EventEmitter<string>();
  @Output() inspectCharger = new EventEmitter<string>();
  @Output() pickCell = new EventEmitter<PickTarget>();
  @Output() editCell = new EventEmitter<string>();

  @ViewChild('surface') private surface: ElementRef<HTMLDivElement>;
  @ViewChild('plan') private plan: ElementRef<SVGSVGElement>;
  window: FloorWindow;
  detail: PlanDetail;
  cssPitch = 0;
  private size: PlanSize;
  private resize?: ResizeObserver;
  private frameId = 0;
  private readonly pointers = new Map<number, PlanPoint>();
  coveredCells: FloorCell[] = [];
  routeMode: 'single' | 'all' | 'off' = 'single';
  /** 货架与设备画法：默认简洁，true 为详尽。只影响外观，按浏览器记住 */
  rich = localStorage.getItem('floor-rich') === '1';
  routes: VehicleRoute[] = [];
  blocks: FloorBlock[] = [];
  arrows: BlockArrow[] = [];
  routeState = '';
  zoom = 1;
  dx = 0;
  dy = 0;
  readonly font = carFont;
  readonly chevronMd = 'M-3.5 -4.1L-.4 -4.1L3.7 0L-.4 4.1L-3.5 4.1L.6 0Z';
  readonly chevronSm = 'M-2.9 -3.4L-.3 -3.4L3.1 0L-.3 3.4L-2.9 3.4L.5 0Z';
  private readonly arrowCache = new Map<number, ConveyorArrowSpec>();
  private readonly _railCarLastDir = new Map<string, -1 | 1>();
  private dragged = false;
  private timer: ReturnType<typeof setTimeout>;
  private request = 0;
  private key = '';
  private routeData: KernelRouteData | null = null;
  private traffic: FloorTraffic | null = null;

  constructor(private http: HttpService, private change: ChangeDetectorRef, private zone: NgZone) {}

  ngOnChanges(changes: SimpleChanges): void {
    if (changes.map) {
      const previous: FloorMap = changes.map.previousValue;
      this.window = new FloorWindow(this.map);
      const { x, y, width, height } = this.map.view, last = previous?.view;
      if (!previous || previous.original !== this.map.original || last.x !== x || last.y !== y ||
          last.width !== width || last.height !== height) this.reset();
      else this.reproject(this.zoom, this.dx, this.dy);
    } else if (this.detail === 'far' && (changes.loaded || changes.vehicles)) {
      this.window.refreshCargo(this.loaded);
    }
    if (changes.map || changes.vehicles) {
      // 只在当前楼层实际绘制车辆的位置保留角标，同一格最多一个。
      const covered = new Set<FloorCell>();
      for (const car of this.vehicles) {
        const cell = this.map.cells.get(car.cell);
        if (cell && car.x === cell.x && car.y === cell.y) covered.add(cell);
      }
      this.coveredCells = [...covered];
    }
    if (changes.map || changes.pickMode || changes.pickType) this.refreshMoveSlots();
    if (changes.paused) {
      if (this.paused) {
        clearTimeout(this.timer);
        this.request++;
        return;
      }
      this.key = '';
      this.updateRoute(true);
      return;
    }
    this.updateRoute(!!changes.map);
  }

  get projection() {
    return planProjection(this.map, this.size ?? this.map.view);
  }

  get active(): FloorVehicle {
    return this.vehicles.find(v => v.id === this.selected);
  }

  /** 供父组件在原地更新单叉轨道车坐标/状态后触发 OnPush 重绘 */
  refreshView(): void {
    this.change.markForCheck();
  }

  toggleRich(): void {
    this.rich = !this.rich;
    localStorage.setItem('floor-rich', this.rich ? '1' : '0');
  }

  toggleRoute(mode: 'single' | 'all'): void {
    this.routeMode = this.routeMode === mode ? 'off' : mode;
    this.updateRoute();
  }

  private updateRoute(mapChanged = false): void {
    if (this.paused) {
      clearTimeout(this.timer);
      this.request++;
      return;
    }
    const car = this.active;
    const layer = this.map?.tier;
    if (!layer) return;
    const key = this.routeMode === 'all' ? layer + '/all' :
      this.routeMode === 'single' && car && !['disabled', 'offline'].includes(car.state) ? layer + '/' + car.id : '';
    if (this.key !== key) {
      this.key = key;
      clearTimeout(this.timer);
      this.routeData = null;
      this.traffic = null;
      this.routes = [];
      this.blocks = [];
      this.arrows = [];
      this.request++;
      this.routeState = key ? 'waiting' : '';
      if (key) this.loadRoute(layer, this.routeMode === 'all' ? null : car.id, this.request);
    } else if (mapChanged) {
      this.projectRoutes();
    } else if (this.blocks.length) {
      this.arrows = blockArrows(this.map, this.vehicles, this.blocks);
    }
  }

  private projectRoutes(): void {
    if (this.traffic) {
      this.routes = trafficRoutes(this.map, this.traffic.routes);
      this.blocks = trafficBlocks(this.map, this.traffic.blocks);
    } else {
      const route = kernelRoute(this.map, this.active, this.routeData);
      this.routes = route ? [{ ...route, id: this.active.id, color: 'var(--map-path)', offset: 0 }] : [];
      this.blocks = [];
    }
    this.arrows = blockArrows(this.map, this.vehicles, this.blocks);
  }

  // 全层一次取齐，不跟随选中车重新请求。串行刷新，切换模式、换层和销毁均使旧请求失效。
  private async loadRoute(layer: number, id: string | null, request: number): Promise<void> {
    if (this.paused || request !== this.request) return;
    if (!document.hidden) {
      try {
        if (id === null) {
          const data = await this.http.get('kernel/floor-traffic', { layer }) as FloorTraffic;
          if (request !== this.request) return;
          if (data?.layer !== layer || !Array.isArray(data.routes) || !Array.isArray(data.blocks)) {
            throw new Error('Invalid floor traffic');
          }
          this.traffic = data;
        } else {
          const data = await this.http.get('kernel/route', { rmsId: id }) as KernelRouteData;
          if (request !== this.request) return;
          this.routeData = Array.isArray(data?.steps) ? data : null;
        }
        this.projectRoutes();
        this.routeState = this.routes.length ? '' : 'none';
      } catch (error) {
        if (request !== this.request) return;
        this.routeData = null;
        this.traffic = null;
        this.projectRoutes();
        this.routeState = id === null && error?.status === 404 ? 'trafficMissing' : 'unavailable';
      }
      this.change.markForCheck();
    }
    if (this.paused || request !== this.request) return;
    const failed = this.routeState === 'unavailable' || this.routeState === 'trafficMissing';
    this.timer = setTimeout(() => this.loadRoute(layer, id, request), failed ? 15000 : 3000);
  }

  ngAfterViewInit(): void {
    const svg = this.plan.nativeElement;
    this.resize = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      if (width <= 0 || height <= 0) return;
      // 调整窗口、收起侧栏和切全屏后保留屏幕中心对应的库位。
      const ratio = this.size ? planProjection(this.map, { width, height }).scale / this.projection.scale : 1;
      this.size = { width, height };
      this.reproject(this.zoom, this.dx * ratio, this.dy * ratio);
      this.change.markForCheck();
    });
    this.resize.observe(svg);
    // 普通鼠标悬停无需让整张图做 Angular 变更检查。拖动手势一帧只提交一次。
    this.zone.runOutsideAngular(() =>
      this.surface.nativeElement.addEventListener('pointermove', this.move, { passive: true }));
  }

  ngOnDestroy(): void {
    this.request++;
    clearTimeout(this.timer);
    this.resize?.disconnect();
    this.surface?.nativeElement.removeEventListener('pointermove', this.move);
    if (this.frameId) cancelAnimationFrame(this.frameId);
  }

  reset(): void {
    this.pointers.clear();
    this.dragged = false;
    this.detail = undefined;
    this.reproject(1, 0, 0);
    this.change.markForCheck();
  }

  /** 只移动视口和键盘焦点；不触发单击、格位编辑或选点。 */
  focusVehicle(id: string): boolean {
    const car = this.active;
    if (!this.size || !car || car.id !== id || !this.map.cells.has(car.cell) || this.pickMode) return false;
    const p = this.projection;
    const zoom = clamp(Math.max(1, 38 / (p.scale * pitch)), p.minZoom, p.maxZoom);
    this.reproject(zoom, (p.cx - car.x - pitch / 2) * zoom * p.scale,
      (p.cy - car.y - pitch / 2) * zoom * p.scale);
    this.change.markForCheck();
    const el = this.plan.nativeElement.querySelector<SVGGElement>('g.car.selected');
    el?.focus({preventScroll:true});
    this.surface.nativeElement.scrollIntoView({block:'nearest',inline:'nearest'});
    return true;
  }

  private reproject(zoom: number, dx: number, dy: number): void {
    if (!this.size) return;
    const p = this.projection;
    this.zoom = clamp(zoom, p.minZoom, p.maxZoom);
    // 限制拖动边界，允许在图边缘留出一小段空白，不把整座仓库拖出视口。
    const bound = (n: number, size: number, span: number) => {
      const projected = span * p.scale * this.zoom;
      const limit = (projected + size) / 2 - Math.min(projected, size) * .35;
      return clamp(n * this.zoom / zoom, -limit, limit);
    };
    this.dx = bound(dx, this.size.width, this.map.view.width);
    this.dy = bound(dy, this.size.height, this.map.view.height);
    this.cssPitch = p.scale * this.zoom * pitch;
    this.detail = planDetail(this.cssPitch, this.detail);
    this.window.project(this.size, this.zoom, this.dx, this.dy, this.detail, this.loaded);
  }

  private anchor(clientX: number, clientY: number): PlanPoint {
    const rect = this.surface.nativeElement.getBoundingClientRect();
    // 与 SVG 原始 inset 对齐，缩放严格以指针为锚点。
    const leftInset = this.mode === 'embedded' ? 8 : 12;
    const topInset = this.mode === 'embedded' ? 8 : 46;
    return { x: clientX - rect.left - leftInset - this.size.width / 2, y: clientY - rect.top - topInset - this.size.height / 2 };
  }

  scale(factor: number, anchor = { x: 0, y: 0 }, shiftX = 0, shiftY = 0): void {
    if (!this.size) return;
    const zoom = clamp(this.zoom * factor, this.projection.minZoom, this.projection.maxZoom);
    const ratio = zoom / this.zoom;
    this.reproject(zoom, anchor.x + shiftX - (anchor.x - this.dx) * ratio,
      anchor.y + shiftY - (anchor.y - this.dy) * ratio);
  }

  wheel(e: WheelEvent): void {
    if (!this.size || !e.deltaY || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || this.pointers.size) return;
    if (e.deltaY > 0 ? this.zoom <= this.projection.minZoom : this.zoom >= this.projection.maxZoom) return;
    const delta = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? this.size.height : 1);
    e.preventDefault();
    this.scale(Math.exp(-clamp(delta, -180, 180) * .0016), this.anchor(e.clientX, e.clientY));
  }

  keyboard(e: KeyboardEvent): void {
    if (!this.size || e.target !== e.currentTarget || e.ctrlKey || e.metaKey || e.altKey) return;
    switch (e.key) {
      case '0': case 'Home': this.reset(); break;
      case '+': case '=': this.scale(1.25); break;
      case '-': this.scale(.8); break;
      case 'ArrowLeft': this.reproject(this.zoom, this.dx + 48, this.dy); break;
      case 'ArrowRight': this.reproject(this.zoom, this.dx - 48, this.dy); break;
      case 'ArrowUp': this.reproject(this.zoom, this.dx, this.dy + 48); break;
      case 'ArrowDown': this.reproject(this.zoom, this.dx, this.dy - 48); break;
      default: return;
    }
    e.preventDefault();
  }

  down(e: PointerEvent): void {
    if (!this.size || e.button !== 0 || this.pointers.size >= 2) return;
    const host = this.surface.nativeElement;
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    this.dragged = this.pointers.size > 1;
    if (this.dragged) for (const id of this.pointers.keys()) host.setPointerCapture(id);
  }

  private readonly move = (e: PointerEvent): void => {
    const from = this.pointers.get(e.pointerId);
    if (!from) return;
    if (e.pointerType === 'mouse' && !e.buttons) { this.up(e); return; }
    const dx = e.clientX - from.x, dy = e.clientY - from.y;
    if (!this.dragged && Math.hypot(dx, dy) < 4) return;
    if (!this.dragged) this.surface.nativeElement.setPointerCapture(e.pointerId);
    this.dragged = true;
    if (this.pointers.size === 2) {
      const other = [...this.pointers.values()].find(v => v !== from);
      const span = (x: number, y: number) => Math.max(8, Math.hypot(x - other.x, y - other.y));
      const center = this.anchor((from.x + other.x) / 2, (from.y + other.y) / 2);
      this.scale(span(e.clientX, e.clientY) / span(from.x, from.y), center, dx / 2, dy / 2);
    } else {
      this.reproject(this.zoom, this.dx + dx, this.dy + dy);
    }
    from.x = e.clientX;
    from.y = e.clientY;
    if (!this.frameId) this.frameId = requestAnimationFrame(() => {
      this.frameId = 0;
      this.zone.run(() => this.change.markForCheck());
    });
  };

  up(e: PointerEvent): void {
    if (e.type === 'lostpointercapture' && e.target !== e.currentTarget) return;
    this.pointers.delete(e.pointerId);
  }

  overviewClick(e: MouseEvent): void {
    if (this.dragged || (!this.pickMode && e.detail !== 2)) return;
    const svg = this.plan.nativeElement;
    const matrix = svg.getScreenCTM();
    if (!matrix) return;
    const point = svg.createSVGPoint();
    point.x = e.clientX;
    point.y = e.clientY;
    const hit = point.matrixTransform(matrix.inverse());
    const cell = this.window.at(hit.x, hit.y);
    if (cell) this.cellClick(cell, e);
  }


  // 仅在移车模式中，把配置允许穿透的输送线分解为原有地图目标格；不新增货位。
  private refreshMoveSlots(): void {
    const slots = new Set<FloorCell>();
    if (this.pickMode && this.pickType === 'bin') {
      for (const unit of this.map.equipment) {
        if (!unit.pickByCell || unit.kind !== 'conveyor') continue;
        for (let x = pitch / 2; x < unit.width; x += pitch) {
          for (let y = pitch / 2; y < unit.height; y += pitch) {
            const cell = this.window.at(unit.x + x, unit.y + y);
            if (cell) slots.add(cell);
          }
        }
      }
    }
    this.moveSlots = [...slots];
  }

  chargerClick(cell: string, e?: MouseEvent): void {
    if (this.pickMode || (e && (this.dragged || e.detail > 1))) return;
    this.inspectCharger.emit(cell);
  }

  chargerGridKey(cell: FloorCell): void {
    if (this.pickMode) this.pickMoveCell(cell);
    else if (!cell.track) this.editCell.emit(cell.id);
  }

  chargerGridSpace(cell: FloorCell, e: Event): void {
    if (!cell.charging) return;
    e.preventDefault();
    this.chargerGridKey(cell);
  }

  pickMoveCell(cell: FloorCell): void {
    if (this.pickMode && this.pickType === 'bin') this.pickCell.emit({ kind: 'bin', id: cell.id });
  }

  cellClick(cell: FloorCell, e: MouseEvent): void {
    if (this.dragged) return;
    if (e.detail <= 1) this.pickMoveCell(cell);
    if (!this.pickMode && e.detail === 2 && !cell.track) this.editCell.emit(cell.id);
  }

  // 输送线平时天蓝；运行或真故障（有故障码）整块换状态色，与透视图一致
  frame(item: FloorEquipment, rim = false): string {
    const data = item.data?.data;
    const state = data?.enabled === false ? 'disabled' : data?.state;
    if (state === 'running' || (state === 'error' && Number(data?.error) > 0)) return `var(--state-${state})`;
    return rim ? 'var(--map-conveyor-rim)' : 'var(--map-conveyor)';
  }

  /** 设备状态，locked 在业务上就是空闲 */
  unitState(item: FloorEquipment): string {
    const data = item.data?.data;
    const state = data?.enabled === false ? 'disabled' : data?.state || 'offline';
    return state === 'locked' ? 'idle' : state;
  }

  private static readonly joinedOrder: Record<string, number> = {
    error: 0, running: 1, hand: 2, idle: 3, finished: 4, disabled: 5, offline: 6
  };

  /** 嵌入式移栽组合外框的汇总状态（error > running > hand > idle > finished > disabled > offline） */
  joinedState(frame: FloorConveyorFrame): string {
    const s1 = this.unitState(frame.roller), s2 = this.unitState(frame.transfer);
    const order = FloorComponent.joinedOrder;
    return (order[s1] ?? 9) <= (order[s2] ?? 9) ? s1 : s2;
  }

  /** 嵌入式移栽组合任一段存在真故障码时整体告警闪烁 */
  joinedAlarm(frame: FloorConveyorFrame): boolean {
    return [frame.roller, frame.transfer].some(u => this.unitState(u) === 'error' && Number(u.data?.data?.error) > 0);
  }

  /** 详尽画法组合外框底色：任一段运行或真故障取对应状态色，否则沿用输送线蓝 */
  joinedFrameColor(frame: FloorConveyorFrame, rim = false): string {
    for (const item of [frame.roller, frame.transfer]) {
      const data = item.data?.data;
      const state = data?.enabled === false ? 'disabled' : data?.state;
      if (state === 'running' || (state === 'error' && Number(data?.error) > 0)) return `var(--state-${state})`;
    }
    return rim ? 'var(--map-conveyor-rim)' : 'var(--map-conveyor)';
  }

  /** 选中、悬停用的四角定位框 */
  corners(w: number, h: number): string {
    const x = w + 2.5, y = h + 2.5;
    return `M-2.5 9V.5Q-2.5 -2.5 .5 -2.5H9M${w - 9} -2.5H${w - .5}Q${x} -2.5 ${x} .5V9` +
      `M${x} ${h - 9}V${h - .5}Q${x} ${y} ${w - .5} ${y}H${w - 9}M9 ${y}H.5Q-2.5 ${y} -2.5 ${h - .5}V${h - 9}`;
  }

  /** 切角矩形路径，c 为切角，r 为切角两端的圆滑过渡 */
  chamfer(x: number, y: number, w: number, h: number, c: number, r = 1.4): string {
    const k = r * .707, d = c - 2 * k, across = w - 2 * c - 2 * r, along = h - 2 * c - 2 * r;
    return `M${x + c + r} ${y}h${across}q${r} 0 ${r + k} ${k}l${d} ${d}q${k} ${k} ${k} ${k + r}` +
      `v${along}q0 ${r} ${-k} ${r + k}l${-d} ${d}q${-k} ${k} ${-k - r} ${k}` +
      `h${-across}q${-r} 0 ${-r - k} ${-k}l${-d} ${-d}q${-k} ${-k} ${-k} ${-k - r}` +
      `v${-along}q0 ${-r} ${k} ${-r - k}l${d} ${-d}q${k} ${-k} ${k + r} ${-k}Z`;
  }

  /** 单叉轨道车状态（与输送线/提升机等产线设备同口径，独立于四向车 rgv） */
  railCarState(car: FloorRailCar | FloorScanner): string {
    const data = car.data?.data;
    const state = data?.enabled === false ? 'disabled' : data?.state || 'offline';
    return state === 'locked' ? 'idle' : state;
  }

  /** 轨道车详尽画法外壳色：运行/真故障切状态色，平时沿用输送线蓝以与周边产线协调 */
  railCarFrame(car: FloorRailCar, rim = false): string {
    const data = car.data?.data;
    const state = this.railCarState(car);
    if (state === 'running' || (state === 'error' && Number(data?.error) > 0)) return `var(--state-${state})`;
    return rim ? 'var(--map-conveyor-rim)' : 'var(--map-conveyor)';
  }

  /** 单叉轨道车两条钢轨中心距外沿的偏移量（与轨道宽自适应，确保车轮精确落轨） */
  railOffset(wid: number): number {
    return Math.round(Math.max(8, Math.min(13.2, wid * 0.214)) * 10) / 10;
  }

  /** 生成精工螺栓枕木路径（横向局部坐标系，严格扣在双钢轨之间及外侧紧固缘） */
  railTies(len: number, wid: number): string {
    const ry = this.railOffset(wid);
    const y0 = Math.round((ry - 3.6) * 10) / 10;
    const y1 = Math.round((wid - ry + 3.6) * 10) / 10;
    const segs: string[] = [];
    const span = Math.max(0, len - 28);
    const count = Math.max(2, Math.round(span / 22));
    const step = count > 1 ? span / (count - 1) : 0;
    for (let i = 0; i < count; i++) {
      const x = Math.round((14 + i * step) * 10) / 10;
      segs.push(`M${x} ${y0}V${y1}`);
    }
    return segs.join('');
  }

  /** 生成枕木与钢轨交点处的双侧扣件压板路径 */
  railClips(len: number, wid: number): string {
    const ry = this.railOffset(wid);
    const segs: string[] = [];
    const span = Math.max(0, len - 28);
    const count = Math.max(2, Math.round(span / 22));
    const step = count > 1 ? span / (count - 1) : 0;
    const ys = [ry - 3.1, ry + 3.1, wid - ry - 3.1, wid - ry + 3.1].map(v => Math.round(v * 10) / 10);
    for (let i = 0; i < count; i++) {
      const x = Math.round((14 + i * step) * 10) / 10;
      for (const y of ys) segs.push(`M${x - 1.5} ${y}H${x + 1.5}`);
    }
    return segs.join('');
  }

  /** 生成两端倒角削尖的伸缩货叉齿多边形路径（沿局部 Y 轴横跨车宽） */
  forkTinePath(cx: number, wid: number, halfW = 2.75, pad = 0.5): string {
    const tip = Math.round(halfW * 0.54 * 100) / 100;
    const y0 = pad, y1 = Math.round((pad + 3.8) * 100) / 100;
    const y2 = Math.round((wid - pad - 3.8) * 100) / 100, y3 = Math.round((wid - pad) * 100) / 100;
    return `M${cx - tip} ${y0}L${cx + tip} ${y0}L${cx + halfW} ${y1}V${y2}` +
      `L${cx + tip} ${y3}L${cx - tip} ${y3}L${cx - halfW} ${y2}V${y1}Z`;
  }

  /** 计算单叉轨道车当前 2D 货叉沿局部 Y 轴的伸缩位移（px；中位为 0） */
  railCarForkShift(car: FloorRailCar): number {
    const state = this.railCarState(car);
    const data = car.data?.data;
    if (state === 'offline' || state === 'disabled' || data?.raw?.fork1Middle !== false) return 0;
    const turn = car.turn;
    // 车体局部 +Y 轴在屏幕上的单位方向向量
    const lyx = !turn ? 0 : turn.includes('rotate(90)') ? -1 : turn.includes('rotate(180)') ? 0 : 1;
    const lyy = !turn ? 1 : turn.includes('rotate(90)') ? 0 : turn.includes('rotate(180)') ? -1 : 0;
    const tx = -lyy, ty = lyx;
    const cx = car.x + car.width / 2, cy = car.y + car.height / 2;
    let dir: -1 | 1 | null = null;
    const targetId = data?.forkTarget ? String(data.forkTarget) : '';
    const equip = this.map?.equipment ?? [];
    if (targetId) {
      const target = equip.find(e => e.id === targetId);
      if (target) {
        const dx = target.x + target.width / 2 - cx;
        const dy = target.y + target.height / 2 - cy;
        dir = (dx * lyx + dy * lyy) >= 0 ? 1 : -1;
      }
    }
    if (dir === null) {
      const maxAlong = Math.max(car.along * 0.65, 36);
      const maxSide = car.across * 2.2;
      let posHit: FloorEquipment | null = null, posDist = Infinity;
      let negHit: FloorEquipment | null = null, negDist = Infinity;
      for (const e of equip) {
        if (e.kind !== 'conveyor') continue;
        const dx = e.x + e.width / 2 - cx;
        const dy = e.y + e.height / 2 - cy;
        if (Math.abs(dx * tx + dy * ty) > maxAlong) continue;
        const side = dx * lyx + dy * lyy;
        const dist = Math.abs(side);
        if (dist < 1 || dist > maxSide) continue;
        if (side > 0 && dist < posDist) { posHit = e; posDist = dist; }
        else if (side < 0 && dist < negDist) { negHit = e; negDist = dist; }
      }
      if (posHit && !negHit) dir = 1;
      else if (negHit && !posHit) dir = -1;
      else if (posHit && negHit) {
        const carLoaded = !!data?.loaded;
        const posLoaded = !!posHit.data?.data?.loaded;
        const negLoaded = !!negHit.data?.data?.loaded;
        if (!carLoaded && posLoaded !== negLoaded) dir = posLoaded ? 1 : -1;
        else if (carLoaded && posLoaded !== negLoaded) dir = posLoaded ? -1 : 1;
      }
    }
    const finalDir: -1 | 1 = dir ?? this._railCarLastDir.get(car.id) ?? 1;
    this._railCarLastDir.set(car.id, finalDir);
    return Math.round(finalDir * car.across * 0.52 * 10) / 10;
  }

  /** 将局部 Y 轴货叉位移映射为外层 SVG 屏幕坐标系位移（供随动货物使用） */
  railCarCargoShift(car: FloorRailCar, shift: number): PlanPoint {
    if (!shift) return { x: 0, y: 0 };
    const turn = car.turn;
    if (!turn) return { x: 0, y: shift };
    if (turn.includes('rotate(90)')) return { x: -shift, y: 0 };
    if (turn.includes('rotate(180)')) return { x: 0, y: -shift };
    return { x: shift, y: 0 };
  }

  /** 计算单叉轨道车正立车号牌的屏幕中心（精确落在双叉齿之间的中空舱内，绝不压挡货叉或电柜） */
  railCarTagCenter(car: FloorRailCar): PlanPoint {
    const fx1 = 11.8, fx2 = Math.max(fx1 + 16, car.along - 19.8);
    const bx = (fx1 + fx2) / 2, by = car.across / 2;
    const turn = car.turn;
    if (!turn) return { x: bx, y: by };
    if (turn.includes('rotate(90)')) return { x: car.width - by, y: bx };
    if (turn.includes('rotate(180)')) return { x: car.width - bx, y: car.height - by };
    return { x: by, y: car.height - bx };
  }

  /** 根据输送线长度计算导流箭头阵列与载货端头指示参数（按整数长度缓存，保持引用稳定） */
  conveyorArrows(len: number): ConveyorArrowSpec {
    const key = Math.round(len);
    const cached = this.arrowCache.get(key);
    if (cached) return cached;
    let spec: ConveyorArrowSpec;
    if (len < 56) {
      spec = { railSpan: 18, compact: true, positions: [-6.4, 0, 6.4], loadedEnds: null };
    } else if (len < 74) {
      spec = { railSpan: 28, compact: false, positions: [-9.2, 0, 9.2], loadedEnds: null };
    } else if (len < 104) {
      const end = Math.round((len / 2 - 15.5) * 10) / 10;
      spec = { railSpan: 40, compact: false, positions: [-14.1, -4.7, 4.7, 14.1], loadedEnds: [-end, end] };
    } else {
      spec = { railSpan: 56, compact: false, positions: [-21.6, -10.8, 0, 10.8, 21.6], loadedEnds: [-34, 34] };
    }
    this.arrowCache.set(key, spec);
    return spec;
  }

  deviceClick(item: FloorEquipment, e?: MouseEvent): void {
    if (e && (this.dragged || e.detail > 1)) return;
    if (!this.pickMode) this.inspect.emit(item.id);
    else if (item.kind === this.pickType) this.pickCell.emit({ kind: item.kind, id: item.id });
  }

  railCarClick(car: FloorRailCar | FloorScanner, e?: MouseEvent): void {
    if (e && (this.dragged || e.detail > 1)) return;
    if (!this.pickMode) this.inspect.emit(car.id);
  }

  carClick(id: string, keyboard = false): void {
    if ((keyboard || !this.dragged) && !this.pickMode) this.inspect.emit(id);
  }
}
