import { ChangeDetectionStrategy, Component, EventEmitter, Input, OnChanges, Output, SimpleChanges, ViewChild } from '@angular/core';
import { NzButtonModule } from 'ng-zorro-antd/button';
import { NzIconModule } from 'ng-zorro-antd/icon';
import { FloorMap, FloorVehicle } from '../../../monitor/floor-map';
import { FloorComponent } from '../../../monitor/floor.component';

/** 右栏顶部的同层实景窗：同层切任务复用缓存 FloorMap 引用，跨层才换底图；收起时暂停刷新。 */
@Component({
  selector: 'app-embedded-floor-preview',
  standalone: true,
  imports: [FloorComponent, NzButtonModule, NzIconModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { 'data-page-motion': 'off' }, // 楼层图节点多，所在区块不做切页进场动画
  template: `
    <section class="floor-embed map-stage">
      <header class="floor-embed-head">
        <div class="floor-badge">
          <span class="ws-mono">{{ activeTier }}F 实景@if (selectedVehicleId) { · {{ selectedVehicleId }} 车 }</span>
          <span class="app-tag is-pill" [class.tone-blue]="floorSwitchCount > 0">
            同层复用 {{ sameFloorHits }} · 换层 {{ floorSwitchCount }}
          </span>
        </div>
        <div class="head-actions">
          <button nz-button nzSize="small" type="button" (click)="toggleExpand.emit()">{{ expanded ? '收起视图' : '展开视图' }}</button>
          <button nz-button nzType="text" nzSize="small" type="button" (click)="openMonitor.emit()">完整监控<i nz-icon nzType="arrow-right"></i></button>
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
    .head-actions { flex: none; display: flex; align-items: center; gap: 6px; }
    .floor-canvas-box {
      height: 222px;
      position: relative;
      overflow: hidden;
      display: flex;
      flex-direction: column;
      transition: opacity var(--app-dur-base);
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
