import { DecimalPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, ElementRef, EventEmitter, HostListener, Input, OnChanges, Output, inject } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { CapacityMeter, CapacitySummary } from './capacity';

@Component({
  selector: 'app-monitor-capacity',
  standalone: true,
  imports: [DecimalPipe, TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './capacity.component.html',
  styleUrls: ['./capacity.component.scss']
})
export class CapacityComponent implements OnChanges {
  @Input({required: true}) summary!: CapacitySummary;
  @Input() tier: number | null = null;
  @Output() refresh = new EventEmitter<void>();
  meters: CapacityMeter[] = [];
  expanded = false;
  readonly key = 'routes.device.monitor.capacity.';
  private readonly host = inject(ElementRef<HTMLElement>);

  // 总览的容量预览独立于仓库视角。刷新保留选择；单层巡视始终跟随地图。
  previewTier: number | null = null;

  toggle(): void {
    this.expanded = !this.expanded;
  }

  @HostListener('document:pointerdown', ['$event'])
  onOutsidePointer(e: PointerEvent): void {
    if (this.expanded && !this.host.nativeElement.contains(e.target as Node)) {
      this.expanded = false;
    }
  }

  @HostListener('document:keydown.escape')
  onEscape(): void {
    this.expanded = false;
  }

  preview(tier: number): void {
    if (this.tier || !this.summary.floors.some(row => row.tier === tier)) return;
    this.previewTier = tier;
    this.updateMeters();
  }

  ngOnChanges(): void { this.updateMeters(); }

  private updateMeters(): void {
    const { floors, warehouse } = this.summary;
    const current = floors.find(row => row.tier === this.tier);
    const preview = floors.find(row => row.tier === this.previewTier) ?? floors[0];
    this.previewTier = preview?.tier ?? null;
    this.meters = current ? [current, warehouse] : preview ? [warehouse, preview] : [warehouse];
  }
}
