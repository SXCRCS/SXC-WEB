import { AfterViewInit, ChangeDetectionStrategy, ElementRef, NgZone, ViewChild, ChangeDetectorRef, Component, EventEmitter, Input, OnChanges, OnDestroy, Output, SimpleChanges } from '@angular/core';
import { HttpService } from '@app/core/services/http.service';
import { FloorCell, FloorEquipment, FloorMap, FloorVehicle, KernelRouteData, PickTarget, carFont, kernelRoute, pitch } from './floor-map';
import { BlockArrow, FloorBlock, FloorTraffic, VehicleRoute, blockArrows, trafficBlocks, trafficRoutes } from './floor-traffic';
import { FloorWindow, PlanDetail, PlanPoint, PlanSize, clamp, planDetail, planProjection } from './floor-viewport';

@Component({
  selector: 'app-monitor-floor',
  standalone: false,
  templateUrl: './floor.component.html',
  styleUrls: ['./floor.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class FloorComponent implements AfterViewInit, OnChanges, OnDestroy {
  @Input() map: FloorMap;
  @Input() vehicles: FloorVehicle[] = [];
  @Input() loaded: Set<string>;
  @Input() selected: string;
  @Input() pickMode: boolean;
  @Input() start: string;
  @Output() inspect = new EventEmitter<string>();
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
  routes: VehicleRoute[] = [];
  blocks: FloorBlock[] = [];
  arrows: BlockArrow[] = [];
  routeState = '';
  zoom = 1;
  dx = 0;
  dy = 0;
  readonly font = carFont;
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
      if (!previous || previous.original !== this.map.original || previous.width !== this.map.width ||
          previous.height !== this.map.height) this.reset();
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
    this.updateRoute(!!changes.map);
  }

  get projection() {
    return planProjection(this.map, this.size ?? this.map);
  }

  get active(): FloorVehicle {
    return this.vehicles.find(v => v.id === this.selected);
  }

  toggleRoute(mode: 'single' | 'all'): void {
    this.routeMode = this.routeMode === mode ? 'off' : mode;
    this.updateRoute();
  }

  private updateRoute(mapChanged = false): void {
    const car = this.active;
    const layer = this.map.tier;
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
    if (request !== this.request) return;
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
    this.dx = bound(dx, this.size.width, this.map.width);
    this.dy = bound(dy, this.size.height, this.map.height);
    this.cssPitch = p.scale * this.zoom * pitch;
    this.detail = planDetail(this.cssPitch, this.detail);
    this.window.project(this.size, this.zoom, this.dx, this.dy, this.detail, this.loaded);
  }

  private anchor(clientX: number, clientY: number): PlanPoint {
    const rect = this.surface.nativeElement.getBoundingClientRect();
    // 与 SVG 原始 inset（top 46px / left 12px）对齐，缩放严格以指针为锚点。
    return { x: clientX - rect.left - 12 - this.size.width / 2, y: clientY - rect.top - 46 - this.size.height / 2 };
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


  cellClick(cell: FloorCell, e: MouseEvent): void {
    if (this.dragged) return;
    if (this.pickMode && e.detail <= 1) this.pickCell.emit({ kind: 'bin', id: cell.id });
    if (!this.pickMode && e.detail === 2 && !cell.track) this.editCell.emit(cell.id);
  }

  // 输送线平时天蓝；运行或真故障（有故障码）整块换状态色，与透视图一致
  frame(item: FloorEquipment, rim = false): string {
    const data = item.data?.data;
    const state = data?.enabled === false ? 'disabled' : data?.state;
    if (state === 'running' || (state === 'error' && Number(data?.error) > 0)) return `var(--state-${state})`;
    return rim ? 'var(--map-conveyor-rim)' : 'var(--map-conveyor)';
  }

  deviceClick(item: FloorEquipment, e?: MouseEvent): void {
    if (e && (this.dragged || e.detail > 1)) return;
    if (!this.pickMode) this.inspect.emit(item.id);
    else if (!item.pickByCell) this.pickCell.emit({ kind: item.kind, id: item.id });
  }

  carClick(id: string, keyboard = false): void {
    if ((keyboard || !this.dragged) && !this.pickMode) this.inspect.emit(id);
  }
}
