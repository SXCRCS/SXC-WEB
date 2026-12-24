import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { NzEmptyModule } from 'ng-zorro-antd/empty';
import { displaySteps } from '../../models/flow.model';
import type { Flow } from '../../models/flow.model';
import { StepListComponent } from './step-list.component';

/** 一张业务单从扫码到回执的留痕步骤：历史任务页的详情，以及业务任务页还没拆出子任务时 */
@Component({
  selector: 'app-trace-steps',
  standalone: true,
  imports: [NzEmptyModule, StepListComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (errorText()) { <div class="ws-alert-error">{{ errorText() }}</div> }
    <div class="sec-title">业务留痕链路</div>
    @if (loading()) {
      <div class="ws-sub">正在读取留痕…</div>
    } @else if (steps().length) {
      <app-step-list [steps]="steps()" />
    } @else {
      <nz-empty nzNotFoundContent="暂未匹配到留痕轨迹" />
    }
  `,
  styles: [`
    :host { display: block; min-width: 0; }
    :host > .ws-alert-error { margin: 0 0 10px; }
    .sec-title { margin-bottom: 8px; font-size: 12px; font-weight: 700; color: var(--app-text-2); }
  `]
})
export class TraceStepsComponent {
  readonly flow = input<Flow | null | undefined>(null);
  readonly errorText = input<string | null | undefined>('');
  readonly loading = input(false);

  protected readonly steps = computed(() => {
    const flow = this.flow();
    return flow ? displaySteps(flow) : [];
  });
}
