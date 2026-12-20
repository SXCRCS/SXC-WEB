import { ChangeDetectionStrategy, Component, EventEmitter, Input, OnChanges, Output, SimpleChanges, ViewChild } from '@angular/core';
import { FloorMap, FloorVehicle } from '../../../monitor/floor-map';
import { FloorComponent } from '../../../monitor/floor.component';

/** 右栏顶部的同层实景窗：同层切任务复用缓存 FloorMap 引用，跨层才换底图；收起时暂停刷新。 */
@Component({
  selector: 'app-embedded-floor-preview',
  standalone: true,
  imports: [FloorComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="floor-embed map-stage">
      <header class="floor-embed-head">
        <div class="floor-badge">
          <span class="mono">{{ activeTier }}F 实景@if (selectedVehicleId) { · {{ selectedVehicleId }} 车 }</span>
          <span class="perf-pill" [class.switched]="floorSwitchCount > 0">
            同层复用 {{ sameFloorHits }} · 换层 {{ floorSwitchCount }}
          </span>
        </div>
        <div class="head-actions">
          <button type="button" class="mini-btn" (click)="toggleExpand.emit()">{{ expanded ? '收起视图' : '展开视图' }}</button>
          <button type="button" class="mini-btn" (click)="openMonitor.emit()">完整监控 ↗</button>
        </div>
      </header>

      <div class="floor-canvas-box" [class.collapsed]="!expanded">
        @if (expanded) {
          @if (floorMap) {
            <app-monitor-floor
              mode="embedded"
              [paused]="paused"
              [map]="floorMap"
              [vehicles]="vehicles"
              [loaded]="loadedCells"
              [disabledChargers]="disabledChargers"
              [selected]="selectedVehicleId || ''"
              [highlightCells]="highlightCells"
              (inspect)="vehicleInspect.emit($event)" />
          } @else {
            <div class="preview-empty">{{ activeTier }}F 平面地图未配置或正在加载…</div>
          }
        }
      </div>
    </section>
  `,
  styles: [`
    :host { display: block; flex: none; }
    .floor-embed {
      border-bottom: 1px solid var(--app-border-split);
      background: var(--stage-bg);
      display: flex;
      flex-direction: column;
    }
    .floor-embed-head {
      padding: 7px 12px;
      background: var(--app-bg-table-header);
      border-bottom: 1px solid var(--app-border-split);
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }
    .floor-badge { display: inline-flex; align-items: center; gap: 6px; min-width: 0; overflow: hidden; font-weight: 700; font-size: 12px; white-space: nowrap; color: var(--app-text); }
    .mono { font-family: 'SFMono-Regular', Consolas, 'Liberation Mono', monospace; font-variant-numeric: tabular-nums; }
    .perf-pill {
      font-size: 11px;
      padding: 1px 8px;
      border-radius: 999px;
      font-weight: 600;
      background: var(--app-success-bg);
      color: var(--app-success);
      border: 1px solid color-mix(in srgb, var(--app-success) 32%, transparent);
      white-space: nowrap;
      transition: all .2s;
    }
    .perf-pill.switched { background: var(--app-primary-bg); color: var(--app-primary); border-color: var(--app-primary-border); }
    .head-actions { flex: none; display: flex; align-items: center; gap: 6px; }
    .mini-btn {
      height: 24px;
      padding: 0 8px;
      border-radius: 6px;
      border: 1px solid var(--app-border);
      background: var(--app-bg-card);
      color: var(--app-text);
      box-shadow: var(--app-shadow);
      font-size: 11.5px;
      font-weight: 600;
      cursor: pointer;
      white-space: nowrap;
      transition: transform .12s cubic-bezier(.22, 1, .36, 1), border-color .18s, color .18s;
    }
    .mini-btn:hover { border-color: var(--app-primary); color: var(--app-primary); }
    .mini-btn:active { transform: scale(.96); }
    .floor-canvas-box {
      height: 222px;
      position: relative;
      overflow: hidden;
      display: flex;
      flex-direction: column;
      transition: height .22s cubic-bezier(.22, 1, .36, 1), opacity .18s;
    }
    .floor-canvas-box.collapsed { height: 0; opacity: 0; }
    .preview-empty { flex: 1; display: flex; align-items: center; justify-content: center; font-size: 12px; color: var(--app-text-3); }
  `]
})
export class EmbeddedFloorPreviewComponent implements OnChanges {
  @ViewChild(FloorComponent) private floorView?: FloorComponent;

  @Input() expanded = true;
  @Input() paused = false;
  @Input() activeTier = 1;
  @Input() floorMap: FloorMap | null = null;
  @Input() vehicles: FloorVehicle[] = [];
  @Input() loadedCells: Set<string> = new Set();
  @Input() disabledChargers: string[] = [];
  @Input() equipmentVersion = 0;
  @Input() selectedVehicleId: string | null = null;
  @Input() highlightCells: { start?: string | null; end?: string | null } | null = null;
  @Input() sameFloorHits = 0;
  @Input() floorSwitchCount = 0;

  @Output() toggleExpand = new EventEmitter<void>();
  @Output() openMonitor = new EventEmitter<void>();
  @Output() vehicleInspect = new EventEmitter<string>();

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['equipmentVersion'] && this.expanded && this.floorView) {
      this.floorView.refreshView();
    }
  }
}
