import { ChangeDetectionStrategy, Component, Input, computed, signal } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import type { ShuttleTaskBlocker } from '../../models/task-center.models';

@Component({
  selector: 'app-route-permit-strip',
  standalone: true,
  imports: [TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="permit-root">
      @if (total() > 0) {
        <div class="permit-row">
          <div class="metric is-confirmed"><span>{{ key + 'confirmed' | translate }}</span><strong class="ws-mono">{{ confirmed() }}</strong></div>
          <div class="metric is-granted"><span>{{ key + 'granted' | translate }}</span><strong class="ws-mono">{{ granted() }}</strong></div>
          <div class="metric is-total"><span>{{ key + 'total' | translate }}</span><strong class="ws-mono">{{ total() }}</strong></div>
          <div class="track">
            <div class="bar-granted" [style.transform]="'scaleX(' + grantedPct() / 100 + ')'"></div>
            <div class="bar-confirmed" [style.transform]="'scaleX(' + confirmedPct() / 100 + ')'"></div>
          </div>
        </div>
      }

      @if (blockerSig(); as b) {
        <div class="app-tag tone-orange">
          <span class="ws-kpi-dot"></span>
          <span>
            {{ b.blockerIds.length ? '被 ' + b.blockerIds.join('、') + ' 号车阻挡' : b.reason || '前方通道受阻' }}
            @if (b.cellCode) { · {{ b.cellCode }} }
          </span>
        </div>
      }
    </div>
  `,
  styles: [`
    :host { display: block; }
    .permit-root { display: flex; flex-direction: column; gap: 6px; }
    .permit-row { display: flex; align-items: center; flex-wrap: wrap; gap: 8px 14px; }
    .metric { display: inline-flex; align-items: center; gap: 5px; font-size: 12px; color: var(--app-text-2); white-space: nowrap; }
    .metric span::before { content: ''; display: inline-block; width: 7px; height: 7px; margin-right: 4px; border-radius: 2px; background: var(--mark); vertical-align: middle; }
    .metric strong { font-size: 13px; line-height: 1.2; font-weight: 700; color: var(--app-text); }
    .is-confirmed { --mark: var(--app-primary); }
    .is-granted { --mark: color-mix(in srgb, var(--app-primary) 34%, transparent); }
    .is-total { --mark: var(--app-border); }
    .track {
      position: relative;
      width: 120px;
      height: 6px;
      flex: none;
      border-radius: 999px;
      background: var(--app-border-split);
      overflow: hidden;
    }
    .bar-granted {
      position: absolute;
      inset: 0;
      border-radius: 999px;
      background: color-mix(in srgb, var(--app-primary) 34%, transparent);
      transform-origin: 0 50%;
      transition: transform var(--app-dur-base) var(--app-ease-out);
    }
    .bar-confirmed {
      position: absolute;
      inset: 0;
      border-radius: 999px;
      background: var(--app-primary);
      transform-origin: 0 50%;
      transition: transform var(--app-dur-base) var(--app-ease-out);
    }
  `]
})
export class RoutePermitStripComponent {
  readonly key = 'routes.device.kernelFlow.inspector.';
  private readonly confirmedSig = signal(0);
  private readonly grantedSig = signal(0);
  private readonly totalSig = signal(0);
  readonly blockerSig = signal<ShuttleTaskBlocker | null>(null);

  @Input() set confirmedStep(v: number | null | undefined) { this.confirmedSig.set(Math.max(0, Number(v) || 0)); }
  @Input() set grantedStep(v: number | null | undefined) { this.grantedSig.set(Math.max(0, Number(v) || 0)); }
  @Input() set lastStep(v: number | null | undefined) { this.totalSig.set(Math.max(0, Number(v) || 0)); }
  @Input() set blocker(v: ShuttleTaskBlocker | null | undefined) { this.blockerSig.set(v ?? null); }

  readonly confirmed = this.confirmedSig;
  readonly granted = this.grantedSig;
  readonly total = this.totalSig;

  readonly grantedPct = computed(() => {
    const t = this.totalSig();
    return t > 0 ? Math.min(100, Math.round((this.grantedSig() / t) * 100)) : 0;
  });

  readonly confirmedPct = computed(() => {
    const t = this.totalSig();
    return t > 0 ? Math.min(100, Math.round((this.confirmedSig() / t) * 100)) : 0;
  });
}
