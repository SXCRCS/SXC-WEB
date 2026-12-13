import { ChangeDetectionStrategy, ChangeDetectorRef, Component, EventEmitter, Input, OnChanges, OnDestroy, Output, SimpleChanges } from '@angular/core';
import { HttpService } from '@app/core/services/http.service';
import { FloorCell, FloorEquipment, FloorMap, FloorVehicle, KernelRouteData, PickTarget, carFont, kernelRoute, pitch } from './floor-map';
import { BlockArrow, FloorBlock, FloorTraffic, VehicleRoute, blockArrows, trafficBlocks, trafficRoutes } from './floor-traffic';

@Component({
  selector: 'app-monitor-floor',
  standalone: false,
  templateUrl: './floor.component.html',
  styleUrls: ['./floor.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class FloorComponent implements OnChanges, OnDestroy {
  @Input() map: FloorMap;
  @Input() vehicles: FloorVehicle[] = [];
  @Input() loaded: Set<string>;
  @Input() selected: string;
  @Input() pickMode: boolean;
  @Input() start: string;
  @Output() inspect = new EventEmitter<string>();
  @Output() pickCell = new EventEmitter<PickTarget>();
  @Output() editCell = new EventEmitter<string>();

  cells: FloorCell[] = [];
  columns: string[] = [];
  bays: string[] = [];
  routeMode: 'single' | 'all' | 'off' = 'single';
  routes: VehicleRoute[] = [];
  blocks: FloorBlock[] = [];
  arrows: BlockArrow[] = [];
  routeState = '';
  zoom = 1;
  dx = 0;
  dy = 0;
  readonly font = carFont;
  private drag: { x: number; y: number; dx: number; dy: number; id: number };
  private dragged = false;
  private timer: ReturnType<typeof setTimeout>;
  private request = 0;
  private key = '';
  private routeData: KernelRouteData | null = null;
  private traffic: FloorTraffic | null = null;

  constructor(private http: HttpService, private change: ChangeDetectorRef) {}

  ngOnChanges(changes: SimpleChanges): void {
    if (changes.map) {
      const previous: FloorMap = changes.map.previousValue;
      if (!previous || previous.original !== this.map.original || previous.width !== this.map.width || previous.height !== this.map.height) this.reset();
      this.cells = [...this.map.cells.values()];
      this.columns = this.axis(this.map.width);
      this.bays = this.axis(this.map.height);
      if (!this.map.original) this.bays.reverse();
    }
    this.updateRoute(!!changes.map);
  }

  private axis(size: number): string[] {
    return Array.from({ length: size / pitch }, (_, i) => String(i + 1).padStart(2, '0'));
  }

  get viewBox(): string {
    return '-30 -29 ' + (this.map.width + 40) + ' ' + (this.map.height + 39);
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

  ngOnDestroy(): void {
    this.request++;
    clearTimeout(this.timer);
  }

  reset(): void {
    this.zoom = 1;
    this.dx = this.dy = 0;
    this.drag = null;
    this.dragged = false;
  }

  scale(factor: number, x = 0, y = 0): void {
    const next = Math.max(1, Math.min(5, this.zoom * factor));
    this.dx = x - (x - this.dx) * next / this.zoom;
    this.dy = y - (y - this.dy) * next / this.zoom;
    this.zoom = next;
    if (next === 1) this.reset();
  }

  wheel(e: WheelEvent): void {
    e.preventDefault();
    const rect = (e.currentTarget as Element).getBoundingClientRect();
    this.scale(e.deltaY < 0 ? 1.15 : 1 / 1.15, e.clientX - rect.left - rect.width / 2, e.clientY - rect.top - rect.height / 2);
  }

  down(e: PointerEvent): void {
    if (e.button !== 0) return;
    this.dragged = false;
    this.drag = { x: e.clientX, y: e.clientY, dx: this.dx, dy: this.dy, id: e.pointerId };
  }

  move(e: PointerEvent): void {
    const d = this.drag;
    if (!d || d.id !== e.pointerId || !e.buttons) return;
    const x = e.clientX - d.x, y = e.clientY - d.y;
    if (Math.hypot(x, y) < 4 && !this.dragged) return;
    const host = e.currentTarget as HTMLElement;
    if (!this.dragged) host.setPointerCapture(e.pointerId);
    this.dragged = true;
    const limit = (n: number, size: number) => Math.max(-size * this.zoom / 2, Math.min(size * this.zoom / 2, n));
    this.dx = limit(d.dx + x, host.clientWidth);
    this.dy = limit(d.dy + y, host.clientHeight);
  }

  up(): void { this.drag = null; }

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

  carClick(id: string): void {
    if (!this.dragged && !this.pickMode) this.inspect.emit(id);
  }
}
