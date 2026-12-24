import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { stepClock, stepDuration, stepLabels } from '../../models/flow.model';
import type { FlowStep } from '../../models/flow.model';

/** 流程步骤的竖排列表：状态点、名称、时间、说明 */
@Component({
  selector: 'app-step-list',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ol>
      @for (step of steps(); track step.id) {
        <li [class]="'state-' + step.state.toLowerCase()">
          <span class="dot"></span>
          <div class="content">
            <div class="head">
              <strong>{{ step.title }}</strong>
              <span>{{ stepLabels[step.state] }}</span>
            </div>
            <div class="meta">
              @if (clock(step); as tm) { <span>{{ tm }}</span> }
              @if (duration(step); as dur) { <span>· {{ dur }}</span> }
              @if (step.evidence) { <span>· {{ step.evidence }}</span> }
            </div>
            @if (step.reason) { <div class="reason">{{ step.reason }}</div> }
          </div>
        </li>
      }
    </ol>
  `,
  styles: [`
    :host { display: block; min-width: 0; }
    ol { display: flex; flex-direction: column; gap: 10px; margin: 0; padding: 0; list-style: none; }
    li { display: flex; gap: 8px; }
    .dot { flex: none; width: 9px; height: 9px; margin-top: 4px; border-radius: 50%; background: var(--app-text-disabled); }
    .state-done .dot { background: var(--app-success); }
    .state-current .dot { background: var(--app-primary); }
    .state-error .dot { background: var(--app-error); }
    .state-waiting .dot { background: var(--app-warning); }
    .content { flex: 1; min-width: 0; }
    .head { display: flex; justify-content: space-between; font-size: 12px; color: var(--app-text); }
    .meta { margin-top: 2px; font-size: 11px; color: var(--app-text-3); word-break: break-all; }
    .reason { margin-top: 2px; font-size: 12px; color: var(--app-text-2); }
    .state-error .reason { color: var(--app-error-text); }
  `]
})
export class StepListComponent {
  readonly steps = input.required<readonly FlowStep[]>();

  protected readonly stepLabels = stepLabels;
  protected readonly clock = stepClock;
  protected readonly duration = stepDuration;
}
