import { ChangeDetectionStrategy, Component, Input, computed, signal } from '@angular/core';
import type { ShuttleTaskBlocker } from '../../models/task-center.models';

@Component({
  selector: 'app-route-permit-strip',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="permit-root">
      @if (total() > 0) {
        <div class="permit-head">
          <span class="steps-text">
            段许可 <strong>{{ confirmed() }}</strong> / {{ granted() }} / {{ total() }} 步
          </span>
          <span class="pct">{{ grantedPct() }}%</span>
        </div>
        <div class="track">
          <div class="bar-granted" [style.width.%]="grantedPct()"></div>
          <div class="bar-confirmed" [style.width.%]="confirmedPct()"></div>
        </div>
      } @else {
        <div class="permit-head muted">暂无活动路线段许可</div>
      }

      @if (blockerSig(); as b) {
        <div class="blocker-tag">
          <span class="dot"></span>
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
    .permit-root { display: flex; flex-direction: column; gap: 5px; }
    .permit-head {
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-size: 12px;
      font-variant-numeric: tabular-nums;
      color: var(--app-text-2);
    }
    .permit-head.muted { color: var(--app-text-3); }
    .pct { font-weight: 600; color: var(--app-primary); }
    .track {
      position: relative;
      height: 6px;
      border-radius: 999px;
      background: var(--app-border-split);
      overflow: hidden;
    }
    .bar-granted {
      position: absolute;
      inset: 0 auto 0 0;
      border-radius: 999px;
      background: color-mix(in srgb, var(--app-primary) 34%, transparent);
      transition: width .3s ease;
    }
    .bar-confirmed {
      position: absolute;
      inset: 0 auto 0 0;
      border-radius: 999px;
      background: var(--app-primary);
      transition: width .3s ease;
    }
    .blocker-tag {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 2px 8px;
      border-radius: 5px;
      background: var(--app-warning-bg);
      color: var(--app-orange);
      font-size: 11px;
      font-weight: 600;
      width: fit-content;
    }
    .blocker-tag .dot {
      width: 6px;
      height: 6px;
      border-radius: 50%;
      background: currentColor;
    }
  `]
})
export class RoutePermitStripComponent {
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
