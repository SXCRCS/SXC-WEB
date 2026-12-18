import { ChangeDetectionStrategy, Component } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';

/** 地图图元图例：单层平面图与透视图共用，颜色取 --map-* */
@Component({
  selector: 'app-monitor-map-key',
  standalone: true,
  imports: [TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @for (item of items; track item.name) {
      <span><i [style.background]="'var(--' + item.color + ')'" [style.borderColor]="'var(--' + item.rim + ')'"></i>{{ item.name | translate }}</span>
    }
  `,
  styles: [`
    :host { display: flex; align-items: center; flex-wrap: wrap; gap: 5px 11px; color: var(--app-text-2); font-size: 12px; }
    span { display: inline-flex; align-items: center; gap: 5px; white-space: nowrap; }
    i { width: 12px; height: 12px; border: 1px solid; border-radius: 3px; }
  `]
})
export class MapKeyComponent {
  items = [
    { name: 'routes.device.monitor.floor.shelf', color: 'map-shelf', rim: 'map-shelf-rim' },
    { name: 'routes.device.monitor.load', color: 'state-loaded', rim: 'map-goods-rim' },
    { name: 'routes.device.monitor.floor.rail', color: 'map-track', rim: 'map-track-rim' },
    { name: 'routes.device.monitor.floor.charger', color: 'map-charger', rim: 'map-charger' },
    { name: 'routes.device.types.conveyor.name', color: 'map-conveyor', rim: 'map-conveyor-rim' },
    { name: 'routes.device.types.elevator.name', color: 'map-lift', rim: 'map-lift' }
  ];
}
