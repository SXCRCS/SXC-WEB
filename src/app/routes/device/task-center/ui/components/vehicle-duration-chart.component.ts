import { ChangeDetectionStrategy, Component, EventEmitter, Input, Output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { formatDuration } from '../../models/duration.util';
import type { CommandDurationPeriod, VehicleDurationChartModel, VehicleDurationSeries } from '../../models/command-history-stats.model';
import { resolveCommandPeriodRange } from '../../models/command-history-stats.model';

/** 四向车累计作业时长多折线图（按日 / 按月 / 按年，每台车一条折线）。纯展示组件，不访问 api/ 或 stores/。 */
@Component({
  selector: 'app-vehicle-duration-chart',
  standalone: true,
  imports: [TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="chart-card" [attr.aria-busy]="loading">
      <div class="chart-head">
        <div class="title-block">
          <h3>{{ key + 'chartTitle' | translate }}</h3>
          @if (model; as m) {
            <small>
              {{ m.label }} · {{ key + 'chartTotal' | translate: { time: duration(m.totalSeconds), count: m.activeVehicleCount } }}
            </small>
          }
        </div>
        <div class="head-controls">
          <div class="seg" role="group" [attr.aria-label]="key + 'chartTitle' | translate">
            @for (p of periods; track p) {
              <button type="button" [attr.aria-pressed]="period === p" (click)="periodChange.emit(p)">
                {{ key + 'chartPeriod.' + p | translate }}
              </button>
            }
          </div>
          <div class="date-nav">
            <button type="button" class="nav-arrow" (click)="anchorChange.emit(rangeInfo.prevAnchor)">‹</button>
            <input type="date" [value]="anchor" [max]="today" (change)="anchorChange.emit($any($event.target).value)">
            <button type="button" class="nav-arrow" [disabled]="!rangeInfo.hasNext" (click)="anchorChange.emit(rangeInfo.nextAnchor)">›</button>
            <button type="button" (click)="anchorChange.emit(today)">{{ key + 'today' | translate }}</button>
          </div>
          <button type="button" class="ctl-btn" [disabled]="loading" (click)="refresh.emit()">{{ key + 'refresh' | translate }}</button>
          <button type="button" class="ctl-btn" (click)="collapsed = !collapsed">{{ key + (collapsed ? 'expandChart' : 'collapseChart') | translate }}</button>
        </div>
      </div>

      @if (!collapsed) {
        @if (error) {
          <div class="note warn">{{ error }}</div>
        }
        @if (model?.sourceFallback) {
          <div class="note info">{{ key + 'chartFallbackNote' | translate }}</div>
        }
        @if (model?.truncated) {
          <div class="note warn">{{ key + 'chartTruncated' | translate }}</div>
        }

        @if (loading) {
          <div class="empty-box">{{ key + 'chartLoading' | translate }}</div>
        } @else if (model && model.series.length; as _) {
          <div class="legend-bar">
            @for (s of model.series; track s.rmsId) {
              @let hidden = isHidden(s.rmsId);
              <button
                type="button"
                class="veh-chip"
                [class.hidden]="hidden"
                [class.focused]="hoveredRmsId === s.rmsId"
                [class.picked]="selectedVehicle === s.label"
                (pointerenter)="hoveredRmsId = s.rmsId"
                (pointerleave)="hoveredRmsId = null"
                (click)="toggleVehicle(s.rmsId)"
                [attr.title]="key + 'legendHint' | translate">
                <span class="dot" [style.background]="s.color"></span>
                <b>{{ key + 'vehicleTag' | translate: { no: s.label } }}</b>
                <span class="dur">{{ duration(s.totalSeconds) }}</span>
                <span class="filter-link" role="button" tabindex="0"
                  [attr.title]="key + 'filterThisVehicle' | translate"
                  (click)="$event.stopPropagation(); pickVehicle.emit(s.label)"
                  (keydown.enter)="$event.stopPropagation(); pickVehicle.emit(s.label)">⌖</span>
              </button>
            }
            @if (hiddenIds.size > 0) {
              <button type="button" class="show-all" (click)="showAll()">{{ key + 'showAllLines' | translate }}</button>
            }
          </div>

          <div class="plot-area">
            <div class="plot-header">
              <span class="unit-tag">{{ key + 'chartUnit' | translate: { unit: model.unitLabel } }}</span>
              @if (cursorReadout; as cr) {
                <output>
                  <strong>{{ cr.label }}</strong>
                  @for (row of cr.rows; track row.rmsId) {
                    <span class="rd-item">
                      <i [style.background]="row.color"></i>
                      {{ row.label }}: <b>{{ duration(row.seconds) }}</b>
                    </span>
                  }
                  @if (!cr.rows.length) {
                    <span class="rd-empty">{{ key + 'noBucketWork' | translate }}</span>
                  }
                </output>
              }
            </div>

            <div class="svg-plot" tabindex="0" role="slider"
              aria-valuemin="0" [attr.aria-valuemax]="model.bucketLabels.length - 1" [attr.aria-valuenow]="cursor"
              (pointermove)="inspect($event)" (pointerdown)="inspect($event)" (keydown)="moveCursor($event)">
              @for (tick of model.ticks; track tick.topPercent) {
                <div class="grid-rule" [style.top.%]="tick.topPercent">
                  <span>{{ tick.label }}</span>
                </div>
              }

              <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
                @for (s of visibleSeries; track s.rmsId) {
                  @if (s.polyline) {
                    <polyline
                      [attr.points]="s.polyline"
                      fill="none"
                      [attr.stroke]="s.color"
                      [attr.stroke-width]="hoveredRmsId === s.rmsId ? 3.2 : 2.1"
                      [attr.opacity]="hoveredRmsId !== null && hoveredRmsId !== s.rmsId ? 0.2 : 0.95"
                      stroke-linejoin="round"
                      stroke-linecap="round"
                      vector-effect="non-scaling-stroke"/>
                  }
                }
              </svg>

              @for (s of visibleSeries; track s.rmsId) {
                @let pt = s.points[cursorIndex];
                @if (pt && !model.bucketFutures[cursorIndex] && pt.seconds > 0) {
                  <i class="active-dot" [style.left.%]="pt.x" [style.top.%]="pt.y" [style.background]="s.color"></i>
                }
              }

              @if (cursorPercent !== null) {
                <span class="cursor-line" [style.left.%]="cursorPercent"></span>
              }

              @for (lbl of model.bucketLabels; track $index; let i = $index) {
                @if (showXAxis(i, model.bucketLabels.length)) {
                  <span class="x-axis" [class.future]="model.bucketFutures[i]" [style.left.%]="xPos(i, model.bucketLabels.length)">{{ lbl }}</span>
                }
              }
            </div>
          </div>
        } @else {
          <div class="empty-box">{{ key + 'chartEmpty' | translate }}</div>
        }
      }
    </section>
  `,
  styles: [`
    :host { display: block; flex: none; }
    .chart-card {
      background: var(--app-bg-card);
      border: 1px solid var(--app-border-split);
      border-radius: var(--app-radius-lg, 8px);
      box-shadow: var(--app-shadow);
      padding: 14px 18px;
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .chart-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      flex-wrap: wrap;
    }
    .title-block {
      display: flex;
      align-items: baseline;
      gap: 10px;
      flex-wrap: wrap;
      h3 { margin: 0; font-size: 15px; font-weight: 650; color: var(--app-text); }
      small { font-size: 12px; color: var(--app-text-2); }
    }
    .head-controls { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
    .seg {
      display: inline-flex;
      padding: 2px;
      border-radius: 8px;
      background: var(--app-bg);
      border: 1px solid var(--app-border-split);
      button {
        border: 0;
        background: transparent;
        color: var(--app-text-2);
        height: 26px;
        padding: 0 11px;
        border-radius: 6px;
        font-size: 12px;
        font-weight: 550;
        cursor: pointer;
        &[aria-pressed=true] {
          background: var(--app-bg-card);
          color: var(--app-primary);
          box-shadow: var(--app-shadow);
          font-weight: 650;
        }
      }
    }
    .date-nav {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      button, input {
        height: 28px;
        border-radius: 6px;
        border: 1px solid var(--app-border);
        background: var(--app-bg-card);
        color: var(--app-text);
        font-size: 12px;
      }
      button { padding: 0 8px; cursor: pointer; }
      button:disabled { color: var(--app-text-disabled); cursor: default; }
      .nav-arrow { width: 28px; padding: 0; font-size: 16px; line-height: 1; }
      input[type=date] { width: 126px; padding: 0 6px; }
    }
    :host-context(.theme-dark) input[type=date] { color-scheme: dark; }
    .ctl-btn {
      height: 28px;
      padding: 0 10px;
      border-radius: 6px;
      border: 1px solid var(--app-border);
      background: var(--app-bg-card);
      color: var(--app-text-2);
      font-size: 12px;
      font-weight: 550;
      cursor: pointer;
      &:not(:disabled):hover { border-color: var(--app-primary); color: var(--app-primary); }
      &:disabled { color: var(--app-text-disabled); cursor: default; }
    }
    .note {
      padding: 5px 10px;
      border-radius: 6px;
      font-size: 12px;
      &.warn { background: var(--app-warning-bg); color: var(--app-orange-text, var(--app-orange)); }
      &.info { background: var(--app-primary-bg); color: var(--app-link); }
    }
    .legend-bar {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 6px;
    }
    .veh-chip {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      height: 28px;
      padding: 0 6px 0 9px;
      border-radius: 999px;
      border: 1px solid var(--app-border-split);
      background: var(--app-bg-table-header);
      color: var(--app-text);
      font-size: 12px;
      cursor: pointer;
      transition: opacity .14s, border-color .14s, background .14s;
      &:hover, &.focused { border-color: var(--app-primary); background: var(--app-bg-hover); }
      &.picked { border-color: var(--app-primary); background: var(--app-primary-bg); }
      &.hidden { opacity: .4; text-decoration: line-through; }
      .dot { width: 8px; height: 8px; border-radius: 50%; flex: none; }
      b { font-weight: 600; }
      .dur { font-variant-numeric: tabular-nums; color: var(--app-text-2); font-size: 11px; }
      .filter-link {
        display: inline-grid;
        place-items: center;
        width: 18px;
        height: 18px;
        border-radius: 50%;
        font-size: 12px;
        color: var(--app-text-3);
        &:hover { background: var(--app-primary-bg); color: var(--app-primary); }
      }
    }
    .show-all {
      height: 26px;
      padding: 0 9px;
      border: 1px dashed var(--app-border);
      border-radius: 999px;
      background: transparent;
      color: var(--app-link);
      font-size: 11px;
      cursor: pointer;
    }
    .plot-area { display: flex; flex-direction: column; gap: 6px; }
    .plot-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
      min-height: 26px;
      .unit-tag { font-size: 11px; color: var(--app-text-3); }
      output {
        display: inline-flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 6px 12px;
        padding: 3px 10px;
        border-radius: 6px;
        background: var(--app-primary-bg);
        color: var(--app-text);
        font-size: 12px;
        font-variant-numeric: tabular-nums;
      }
      .rd-item {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        i { width: 7px; height: 7px; border-radius: 50%; }
      }
      .rd-empty { color: var(--app-text-3); }
    }
    .svg-plot {
      position: relative;
      margin: 4px 16px 24px 44px;
      height: 170px;
      cursor: crosshair;
      touch-action: pan-y;
      &:focus-visible { outline: 2px solid var(--app-primary); outline-offset: 2px; border-radius: 4px; }
      svg { position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; pointer-events: none; }
    }
    .grid-rule {
      position: absolute;
      width: 100%;
      border-top: 1px dashed var(--app-border-split);
      pointer-events: none;
      span {
        position: absolute;
        right: calc(100% + 8px);
        transform: translateY(-55%);
        font-size: 11px;
        color: var(--app-text-3);
        font-variant-numeric: tabular-nums;
      }
    }
    .cursor-line {
      position: absolute;
      inset-block: 0;
      border-left: 1px dashed var(--app-primary);
      opacity: .55;
      pointer-events: none;
    }
    .active-dot {
      position: absolute;
      width: 8px;
      height: 8px;
      border-radius: 50%;
      border: 2px solid var(--app-bg-card);
      transform: translate(-50%, -50%);
      pointer-events: none;
      z-index: 2;
    }
    .x-axis {
      position: absolute;
      top: calc(100% + 7px);
      transform: translateX(-50%);
      font-size: 11px;
      color: var(--app-text-2);
      font-variant-numeric: tabular-nums;
      pointer-events: none;
      &.future { color: var(--app-text-3); }
    }
    .empty-box {
      display: grid;
      place-items: center;
      min-height: 130px;
      color: var(--app-text-3);
      font-size: 13px;
    }
  `]
})
export class VehicleDurationChartComponent {
  @Input() model: VehicleDurationChartModel | null = null;
  @Input() period: CommandDurationPeriod = 'month';
  @Input() anchor = '';
  @Input() today = '';
  @Input() loading = false;
  @Input() error = '';
  @Input() selectedVehicle = '';

  @Output() periodChange = new EventEmitter<CommandDurationPeriod>();
  @Output() anchorChange = new EventEmitter<string>();
  @Output() refresh = new EventEmitter<void>();
  @Output() pickVehicle = new EventEmitter<string>();

  readonly key = 'shuttleCommandHistory.';
  readonly periods: CommandDurationPeriod[] = ['day', 'month', 'year'];
  collapsed = false;
  hoveredRmsId: number | null = null;
  hiddenIds = new Set<number>();
  cursor: number | null = null;

  get rangeInfo() {
    return resolveCommandPeriodRange(this.period, this.anchor || this.today, this.today);
  }

  get cursorIndex(): number {
    if (!this.model?.bucketLabels.length) return 0;
    const raw = this.cursor ?? this.model.peakBucketIndex;
    return Math.min(this.model.bucketLabels.length - 1, Math.max(0, raw));
  }

  get cursorPercent(): number | null {
    if (!this.model?.bucketLabels.length) return null;
    return this.xPos(this.cursorIndex, this.model.bucketLabels.length);
  }

  get visibleSeries(): VehicleDurationSeries[] {
    if (!this.model) return [];
    return this.model.series.filter(s => !this.hiddenIds.has(s.rmsId));
  }

  get cursorReadout() {
    if (!this.model?.bucketLabels.length) return null;
    const idx = this.cursorIndex;
    const rows = this.visibleSeries
      .map(s => ({ rmsId: s.rmsId, label: s.label, color: s.color, seconds: s.values[idx] ?? 0 }))
      .filter(r => r.seconds > 0)
      .sort((a, b) => b.seconds - a.seconds);
    return { label: this.model.bucketLabels[idx], rows: rows.slice(0, 8) };
  }

  isHidden(rmsId: number): boolean {
    return this.hiddenIds.has(rmsId);
  }

  toggleVehicle(rmsId: number): void {
    const next = new Set(this.hiddenIds);
    if (next.has(rmsId)) next.delete(rmsId);
    else next.add(rmsId);
    this.hiddenIds = next;
  }

  showAll(): void {
    this.hiddenIds = new Set<number>();
  }

  duration(sec: number): string {
    return formatDuration(sec);
  }

  xPos(i: number, total: number): number {
    return total <= 1 ? 0 : (i * 100) / (total - 1);
  }

  showXAxis(i: number, total: number): boolean {
    if (i === 0 || i === total - 1 || this.period === 'year') return true;
    return this.period === 'day' ? i % 3 === 0 : i % 5 === 0;
  }

  inspect(event: PointerEvent): void {
    if (!this.model?.bucketLabels.length) return;
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
    if (rect.width <= 0) return;
    const last = this.model.bucketLabels.length - 1;
    this.cursor = Math.min(last, Math.max(0, Math.round(((event.clientX - rect.left) / rect.width) * last)));
  }

  moveCursor(event: KeyboardEvent): void {
    if (!this.model?.bucketLabels.length || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const last = this.model.bucketLabels.length - 1;
    const cur = this.cursorIndex;
    this.cursor = event.key === 'Home' ? 0
      : event.key === 'End' ? last
        : Math.min(last, Math.max(0, cur + (event.key === 'ArrowLeft' ? -1 : 1)));
  }
}
