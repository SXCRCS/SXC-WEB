import { ChangeDetectionStrategy, Component, Input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { batteryToneOf } from '../../../vehicle/vehicles/vehicles.model';
import { calcElapsedSeconds, formatDuration } from '../../models/duration.util';

/** 充电作业的主信息：车辆实时电量与作业用时。 */
@Component({
  selector: 'app-charge-panel',
  standalone: true,
  imports: [TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="charge-root" [attr.data-tone]="tone(battery)">
      <div class="metric">
        <span class="label">{{ 'routes.device.kernelFlow.inspector.battery' | translate }}</span>
        <strong class="ws-mono soc">{{ battery == null ? '--' : battery + '%' }}</strong>
        <div class="track"><div class="fill" [style.transform]="'scaleX(' + (battery ?? 0) / 100 + ')'"></div></div>
      </div>
      <span class="sep" aria-hidden="true"></span>
      <div class="metric">
        <span class="label">{{ 'routes.device.kernelFlow.inspector.elapsed' | translate }}</span>
        <strong class="ws-mono">{{ elapsed(startedAt) }}</strong>
      </div>
    </div>
  `,
  styles: [`
    :host { display: block; }
    .charge-root { --soc: var(--app-text-3); display: flex; align-items: center; flex-wrap: wrap; gap: 8px 16px; }
    .charge-root[data-tone='high'] { --soc: var(--app-success); }
    .charge-root[data-tone='mid'] { --soc: var(--app-orange); }
    .charge-root[data-tone='low'] { --soc: var(--app-error); }
    .metric { display: inline-flex; align-items: center; gap: 8px; font-size: 12px; }
    .label { color: var(--app-text-3); white-space: nowrap; }
    .metric strong { font-size: 15px; line-height: 1.2; font-weight: 700; color: var(--app-text); white-space: nowrap; }
    .metric .soc { color: var(--soc); }
    .track { width: 112px; height: 6px; border-radius: 99px; overflow: hidden; background: var(--app-border-split); flex: none; }
    .fill { height: 100%; border-radius: 99px; background: var(--soc); transform-origin: 0 50%; transition: transform var(--app-dur-base) var(--app-ease-out); }
    .sep { width: 1px; height: 14px; background: var(--app-border-split); flex: none; }
  `]
})
export class ChargePanelComponent {
  /** 电量百分比；没有实时数据时为空 */
  @Input() battery: number | null = null;
  @Input() startedAt: string | null = null;

  readonly tone = batteryToneOf;

  elapsed(startedAt: string | null): string {
    return formatDuration(calcElapsedSeconds(startedAt));
  }
}
