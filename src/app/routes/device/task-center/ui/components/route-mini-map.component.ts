import { ChangeDetectionStrategy, Component, ElementRef, afterRenderEffect, computed, inject, input, viewChild } from '@angular/core';
import { MotionService } from '@app/core/services/motion.service';
import { cellCode } from '../../models/cell-code';
import { FloorCell, FloorMap, KernelRouteData, pitch, routeOnFloor } from '../../../monitor/floor-map';

/** 取景至少这么宽、这么高（格），路线再短也看得出在哪一片 */
const MIN_COLUMNS = 26;
const MIN_ROWS = 5;
const MARGIN = 2;

const center = (cell: FloorCell) => ({ x: cell.x + pitch / 2, y: cell.y + pitch / 2 });

/**
 * 一条任务的路线小图：只画路线附近的货架和轨道。已走过实线、已下发实线、计划虚线，都来自内核路线；
 * 没有内核路线（未派车、已结束）时只标起点和终点，不推测中间怎么走。
 */
@Component({
  selector: 'app-route-mini-map',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (view(); as v) {
      <svg [attr.viewBox]="v.box" role="img" [attr.aria-label]="label()">
        @for (cell of v.cells; track cell.id) {
          <rect class="cell" [class.track]="cell.track" [attr.x]="cell.x + 2" [attr.y]="cell.y + 2" [attr.width]="size" [attr.height]="size" rx="5" />
        }
        @if (v.walked) { <polyline class="walked" [attr.points]="v.walked" /> }
        @if (v.planned) { <polyline class="planned" [attr.points]="v.planned" /> }
        @if (v.sent) { <polyline class="sent" [attr.points]="v.sent" /> }
        @if (v.start; as p) { <circle class="start" [attr.cx]="p.x" [attr.cy]="p.y" r="9" /> }
        @if (v.end; as p) { <rect class="end" [attr.x]="p.x - 15" [attr.y]="p.y - 15" width="30" height="30" rx="7" /> }
        @if (v.car; as p) {
          <g #car class="car" [style.transform]="'translate(' + p.x + 'px,' + p.y + 'px)'">
            <rect x="-17" y="-13" width="34" height="26" rx="6" />
            <text dy="5">{{ vehicle() }}</text>
          </g>
        }
      </svg>
      <div class="note">{{ v.tier }} 层@if (!v.hasRoute) { · 没有正在执行的路线，只标出起点和终点 }</div>
    } @else {
      <div class="note">地图里找不到这条任务的货位</div>
    }
  `,
  styles: [`
    :host { display: block; }
    svg { display: block; width: 100%; max-height: 210px; background: var(--app-bg); border-radius: var(--app-shape); corner-shape: var(--app-corner); }
    .cell { fill: var(--app-bg-card); stroke: var(--app-border-split); stroke-width: 1.5; }
    .cell.track { fill: var(--app-primary-bg); stroke: none; }
    polyline { fill: none; stroke: var(--app-primary); stroke-linecap: round; stroke-linejoin: round; }
    .walked { stroke-width: 6; opacity: .35; }
    .sent { stroke-width: 6; }
    .planned { stroke-width: 4; stroke-dasharray: 3 9; }
    .start { fill: var(--app-bg-card); stroke: var(--app-success); stroke-width: 4; }
    .end { fill: none; stroke: var(--app-orange); stroke-width: 4; }
    .car rect { fill: var(--app-primary); stroke: var(--app-bg-card); stroke-width: 2; }
    .car text { fill: #fff; font-size: 14px; font-weight: 700; text-anchor: middle; }
    .note { margin-top: 6px; color: var(--app-text-3); font-size: 12px; }
  `]
})
export class RouteMiniMapComponent {
  /** 任务所在层的地图 */
  readonly floor = input<FloorMap | null>(null);
  readonly route = input<KernelRouteData | null>(null);
  readonly from = input<string | null>(null);
  readonly to = input<string | null>(null);
  readonly current = input<string | null>(null);
  readonly vehicle = input<number | null>(null);

  protected readonly size = pitch - 4;
  protected readonly label = computed(() => `路线：${this.from() || '--'} 到 ${this.to() || '--'}`);

  protected readonly view = computed(() => {
    const floor = this.floor();
    if (!floor) {
      return null;
    }
    const cellOf = (text: string | null | undefined) => floor.cells.get(cellCode(text));
    const [start, end] = [cellOf(this.from()), cellOf(this.to())];
    const route = this.route();
    const steps = (route?.steps ?? []).filter(step => Number(step.layer) === floor.tier)
      .sort((a, b) => a.step - b.step).map(step => ({ step: step.step, cell: cellOf(step.cellCode) })).filter(step => step.cell);
    const car = route ? cellOf(this.current()) : undefined;
    const points = [start, end, car, ...steps.map(step => step.cell)].filter(Boolean);
    if (!points.length) {
      return null;
    }
    const line = route ? routeOnFloor(floor, route) : null;
    const walked = steps.filter(step => step.step <= route.confirmedStep).map(step => center(step.cell));
    const [x, width] = this.span(points.map(p => p.x), MIN_COLUMNS, floor.width);
    const [y, height] = this.span(points.map(p => p.y), MIN_ROWS, floor.height);
    return {
      tier: floor.tier,
      box: `${x} ${y} ${width} ${height}`,
      cells: [...floor.cells.values()].filter(cell => cell.x >= x && cell.x < x + width && cell.y >= y && cell.y < y + height),
      hasRoute: !!line,
      sent: line?.sent,
      planned: line?.planned,
      walked: walked.length > 1 ? walked.map(p => `${p.x},${p.y}`).join(' ') : '',
      start: start && center(start),
      end: end && center(end),
      car: car && center(car)
    };
  });

  private readonly _car = viewChild<ElementRef<SVGGElement>>('car');
  private readonly _motion = inject(MotionService);

  constructor() {
    let previous: { x: number, y: number } | undefined;
    afterRenderEffect(() => {
      const car = this.view()?.car;
      const element = this._car()?.nativeElement;
      if (car && element && previous && (car.x !== previous.x || car.y !== previous.y)) {
        // SVG 元素同样支持 transform 动画，只是类型上不是 HTMLElement
        this._motion.spring(element as unknown as HTMLElement, { ...car }, { from: { ...previous }, stiffness: 60, damping: 16 });
      }
      previous = car;
    });
  }

  /** 一个方向上的取景：包住所有点，太短就补到最小长度，补的部分尽量留在库区里 */
  private span(values: number[], minimum: number, limit: number): [number, number] {
    const low = Math.min(...values) - MARGIN * pitch;
    const high = Math.max(...values) + (MARGIN + 1) * pitch;
    const size = Math.min(limit, Math.max(high - low, minimum * pitch));
    return [Math.min(Math.max(0, low - (size - (high - low)) / 2), limit - size), size];
  }
}
