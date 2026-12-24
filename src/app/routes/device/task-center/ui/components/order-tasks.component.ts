import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { NzButtonModule } from 'ng-zorro-antd/button';
import { NzIconModule } from 'ng-zorro-antd/icon';
import { stepDuration, stepLabels, stepStartTime } from '../../models/flow.model';
import type { Flow, FlowStep, FlowTask } from '../../models/flow.model';
import { TASK_STATE_TONE } from '../../models/status-meta';
import { instructionTypeKey } from '../../../device-core/instruction.config';
import { StepListComponent } from './step-list.component';

/** 一张业务单拆出来的子任务：固定设备任务和四向车任务按执行顺序排，只看进度，处理去各自页面 */
@Component({
  selector: 'app-order-tasks',
  standalone: true,
  imports: [NzButtonModule, NzIconModule, StepListComponent, TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (errorText()) { <div class="ws-alert-error">{{ errorText() }}</div> }
    @if (before().length) { <app-step-list [steps]="before()" /> }
    <ol class="tasks">
      @for (task of tasks(); track task.id) {
        @let steps = stepsOf().get(task.id) ?? [];
        @let open = openIds().has(task.id);
        <li>
          <span class="no ws-mono">{{ $index + 1 }}</span>
          <div class="body">
            <div class="line">
              <span [class]="'app-tag tone-' + (task.kind === 'Vehicle' ? 'blue' : 'purple')">{{ 'businessOrders.kinds.' + task.kind | translate }}</span>
              @if (task.kind === 'Device' && task.type) { <strong>{{ typeKey(task.type) | translate }}</strong> }
              @if (task.start || task.end) { <span class="ws-mono">{{ task.start || '--' }} → {{ task.end || '--' }}</span> }
              <span [class]="'app-status small state tone-' + tones[task.state]">{{ stateLabels[task.state] }}</span>
            </div>
            @if (task.error && task.state !== 'Done') { <div class="err" [class.is-error]="task.state === 'Error'">{{ task.error }}</div> }
            <div class="line sub">
              @if (task.vehicle) { <span>{{ 'businessOrders.vehicle' | translate: { id: task.vehicle } }}</span> }
              @if (clock(task); as tm) { <span class="ws-mono">{{ tm }}</span> }
              @if (duration(task); as dur) { <span>{{ dur }}</span> }
              <span class="ops">
                @if (task.jobId && steps.length) {
                  <button nz-button nzType="text" nzSize="small" type="button" [attr.aria-expanded]="open" (click)="toggle(task.id)">
                    {{ 'businessOrders.steps' | translate }}<i nz-icon [nzType]="open ? 'up' : 'down'"></i>
                  </button>
                }
                @if (canView()(task)) {
                  <button nz-button nzType="link" nzSize="small" type="button" (click)="view.emit(task)">{{ 'businessOrders.view' | translate }}</button>
                }
              </span>
            </div>
            @if (open) { <app-step-list class="nested" [steps]="steps" /> }
          </div>
        </li>
      }
    </ol>
    @if (after().length) { <app-step-list [steps]="after()" /> }
  `,
  styles: [`
    :host { display: block; min-width: 0; }
    :host > .ws-alert-error { margin: 0 0 10px; }
    .tasks { display: flex; flex-direction: column; gap: 6px; margin: 10px 0; padding: 0; list-style: none; }
    li { display: flex; gap: 10px; padding: 8px 10px; border: 1px solid var(--app-border); border-radius: var(--app-shape); corner-shape: var(--app-corner); }
    .no { flex: none; width: 16px; font-size: 12px; line-height: 22px; color: var(--app-text-3); text-align: center; }
    .body { flex: 1; min-width: 0; }
    .line { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; min-height: 22px; font-size: 12px; color: var(--app-text); }
    .sub { margin-top: 2px; color: var(--app-text-3); }
    .state, .ops { margin-inline-start: auto; }
    .ops { display: inline-flex; gap: 2px; }
    .err { margin-top: 2px; font-size: 12px; color: var(--app-warning-text, var(--app-warning)); }
    .err.is-error { color: var(--app-error-text); }
    .nested { margin-top: 8px; padding-top: 8px; border-top: 1px dashed var(--app-border); }
  `]
})
export class OrderTasksComponent {
  readonly flow = input.required<Flow>();
  readonly errorText = input<string | null | undefined>('');
  /** 子任务能不能跳到所在页面 */
  readonly canView = input.required<(task: FlowTask) => boolean>();
  readonly view = output<FlowTask>();

  protected readonly tasks = computed(() => this.flow().tasks ?? []);
  protected readonly stepsOf = computed(() => {
    const map = new Map<number, FlowStep[]>();
    for (const step of this.flow().steps) {
      if (step.taskId == null) continue;
      const list = map.get(step.taskId);
      if (list) list.push(step);
      else map.set(step.taskId, [step]);
    }
    return map;
  });
  /** 拆分之前：扫码、下发 */
  protected readonly before = computed(() => this.flow().steps.filter(s => s.taskId == null && isOpening(s)));
  /** 全部子任务之后：回执、截断提示 */
  protected readonly after = computed(() => this.flow().steps.filter(s => s.taskId == null && !isOpening(s)));
  protected readonly openIds = signal<ReadonlySet<number>>(new Set());

  protected readonly tones = TASK_STATE_TONE;
  protected readonly stateLabels = stepLabels;
  protected readonly typeKey = instructionTypeKey;
  protected readonly clock = stepStartTime;
  protected readonly duration = stepDuration;

  protected toggle(id: number): void {
    this.openIds.update(ids => {
      const next = new Set(ids);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  }
}

const isOpening = (step: FlowStep) => step.id === 'scan' || step.id === 'management';
