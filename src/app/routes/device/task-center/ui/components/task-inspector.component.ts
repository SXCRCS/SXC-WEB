import { ChangeDetectionStrategy, Component, EventEmitter, Input, Output } from '@angular/core';
import { NzSpinModule } from 'ng-zorro-antd/spin';
import { TranslatePipe } from '@ngx-translate/core';
import { formatClockTime, formatDuration } from '../../models/duration.util';
import { FlowStep, eventTypeLabel, stamp, stepClock, stepSeconds } from '../../models/flow.model';
import { TASK_WAIT_KEY, TransportStep, canChangeEnd, cancelConfirmText, completeConfirmText, isOutbound, resendAsk, stepText, transportSteps, vehicleText } from '../../models/status-meta';
import type {
  KernelDeviceTaskItem,
  KernelUserOpItem,
  ManualActionType,
  ShuttleDetailTab,
  ShuttleTaskView
} from '../../models/task-center.models';
import { InlineConfirmBtnComponent } from '../controls/inline-confirm-btn.component';
import { LockedGuardBtnComponent } from '../controls/locked-guard-btn.component';
import { SmartActionBtnComponent } from '../controls/smart-action-btn.component';
import { RoutePermitStripComponent } from './route-permit-strip.component';

export interface InspectorActionEvent {
  /** CompleteStep 完成本段 / CompleteOrder 完成整单：走固定设备指令接口，不是内核命令 */
  action: ManualActionType | 'RecoverFlow' | 'CompleteStep' | 'CompleteOrder';
  task: ShuttleTaskView;
  /** 重发时人确认的货物位置：true 在车上 */
  loaded?: boolean;
  /** 改终点时填的格码 */
  cell?: string;
}

/** 分段耗时剖析的配色（按节点顺序轮换）。 */
const SEGMENT_COLORS = ['var(--app-purple)', 'var(--app-cyan)', 'var(--app-primary)', 'var(--app-success)', 'var(--app-orange)'];

const TABS: { key: ShuttleDetailTab; label: string }[] = [
  { key: 'route', label: '路线与耗时' },
  { key: 'chain', label: '链路与物理帧' },
  { key: 'audit', label: '操作审计' }
];

/** 调度台右栏下半区：唯一操作焦点（作业头 + 处置提示框）+ 3 个子页签。 */
@Component({
  selector: 'app-task-inspector',
  standalone: true,
  imports: [NzSpinModule, SmartActionBtnComponent, InlineConfirmBtnComponent, LockedGuardBtnComponent, RoutePermitStripComponent, TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (task; as t) {
      <div class="detail-head">
        <div class="detail-top">
          <div class="title-l">
            <h2 class="mono">{{ t.jobId || t.flowId }}</h2>
            <span class="sub mono">
              {{ t.tier != null ? t.tier + 'F' : '--' }} · {{ vehicleText(t) }} · {{ t.kindLabel }}
            </span>
          </div>
          <span [class]="'app-status tone-' + t.tone">
            <span class="app-status-dot" [class.pulse]="t.severity === 'active'"></span>{{ t.statusLabel }}
          </span>
        </div>

        <div class="action-bar" [class.alert]="t.severity === 'error'" [class.warn]="t.severity === 'blocked'">
          <div class="action-desc">{{ summary(t) }}</div>
          @if (t.ticket?.wait; as wait) { <div class="action-desc wait-line">{{ waitKey + wait.code | translate: wait }}</div> }
          <div class="action-row">
            @if (t.canRecoverFlow) {
              <app-smart-action-btn label="恢复中断流程" tone="primary" size="sm"
                [state]="btnState('recover:' + t.flowId)" (clicked)="emitAction('RecoverFlow', t)" />
            }
            @if (t.severity === 'error' && t.assignedVehicle != null) {
              <app-inline-confirm-btn label="复位车辆 (Reset)" confirmText="确认复位该车？" tone="primary" size="sm"
                [loading]="isBusy('Reset:' + t.id)" (confirmed)="emitAction('Reset', t)" />
            }
            @if (held(t)) {
              @if (t.assignedVehicle != null) {
                @if (askingId === t.id) {
                  @let ask = resendAsk(t);
                  <div class="resend-ask">
                    <span>{{ ask.question }}</span>
                    <app-smart-action-btn [label]="ask.onCar" tone="primary" size="sm" (clicked)="resend(t, true)" />
                    <app-smart-action-btn [label]="ask.offCar" tone="primary" size="sm" (clicked)="resend(t, false)" />
                    <app-smart-action-btn label="取消" size="sm" (clicked)="askingId = null" />
                  </div>
                } @else {
                  <app-smart-action-btn label="重发" tone="primary" size="sm"
                    [state]="btnState('ResendJob:' + t.id)" (clicked)="askingId = t.id" />
                }
                <app-inline-confirm-btn label="确认解绑" confirmText="确认货已从车上搬走，或车要长期维修？解绑后车可以接新任务，作业要另外取消或完成。" size="sm"
                  [loading]="isBusy('UnbindJob:' + t.id)" (confirmed)="emitAction('UnbindJob', t)" />
              } @else {
                <app-inline-confirm-btn label="重新绑定车辆" confirmText="绑回原来做这单的车。确认车上就是本单的托盘？绑定后再点重发。" tone="primary" size="sm"
                  [loading]="isBusy('RebindJob:' + t.id)" (confirmed)="emitAction('RebindJob', t)" />
                @if (t.controlId && t.ticket?.taskNo) {
                  <app-inline-confirm-btn [label]="isOutbound(t) ? '完成本段' : '完成'" [confirmText]="completeConfirmText(t, false)" tone="primary" size="sm"
                    [loading]="isBusy('CompleteStep:' + t.id)" (confirmed)="emitAction('CompleteStep', t)" />
                  @if (isOutbound(t)) {
                    <app-inline-confirm-btn label="完成整单" [confirmText]="completeConfirmText(t, true)" tone="primary" size="sm"
                      [loading]="isBusy('CompleteOrder:' + t.id)" (confirmed)="emitAction('CompleteOrder', t)" />
                  }
                }
              }
            }
            @if (canChangeEnd(t)) {
              <input #end class="end-input" placeholder="新终点，如 11-10-14" aria-label="新终点格码" />
              <app-inline-confirm-btn label="改终点" [confirmText]="'终点改为 ' + (end.value.trim() || '（未填写）') + '？WMS 控制单的终点会一起改。'" tone="primary" size="sm"
                [loading]="isBusy('ChangeEnd:' + t.id)" (confirmed)="changeEnd(t, end.value)" />
            }
            @if (held(t) && t.assignedVehicle != null) {
              <!-- 还绑着车的待人工作业不能取消，先确认解绑 -->
            } @else if (t.canCancelJob) {
              <app-inline-confirm-btn label="安全取消作业" [confirmText]="cancelConfirmText(t)" size="sm"
                [loading]="isBusy('CancelJob:' + t.id)" (confirmed)="emitAction('CancelJob', t)" />
            } @else if (t.canCancelRoute) {
              <app-inline-confirm-btn label="取消路线" confirmText="中止该车路线？" size="sm"
                [loading]="isBusy('CancelRoute:' + t.id)" (confirmed)="emitAction('CancelRoute', t)" />
            } @else if (t.cancelBlockedReason) {
              <app-locked-guard-btn label="取消受限" [locked]="true" [reason]="t.cancelBlockedReason" />
            }
            @if (t.controlId) {
              <app-smart-action-btn [label]="'业务单 #' + t.controlId + ' ↗'" size="sm" (clicked)="jumpOrder.emit(t.controlId!)" />
            }
          </div>
        </div>
      </div>

      <nav class="sub-tabs" role="tablist">
        @for (tab of tabs; track tab.key) {
          <button type="button" role="tab" [class.active]="activeTab === tab.key" (click)="tabChange.emit(tab.key)">
            {{ tab.label }}
          </button>
        }
        <span class="tab-indicator" [style.transform]="'translateX(' + indicatorOffset() + 'px)'"></span>
      </nav>

      <div class="detail-body">
        @switch (activeTab) {
          @case ('route') {
            @if (steps(t); as list) {
              @if (list.length) {
                <section class="panel-box fade-swap">
                  <div class="panel-box-head"><span>搬运步骤</span><span class="sub">{{ stepText(t) }}</span></div>
                  @for (s of list; track s.no) {
                    <div class="step-row">
                      <div class="step-rail"><div [class]="'step-dot ' + stepDot(s)"></div><div class="step-line"></div></div>
                      <div>
                        <div class="step-title">
                          <span>{{ s.no }}. {{ s.label }}</span>
                          <span class="sub mono">{{ s.beganAt ? clockStr(s.beganAt) : '' }}{{ s.endedAt ? ' ~ ' + clockStr(s.endedAt) : '' }}</span>
                        </div>
                        @for (f of s.frames; track f.taskId) {
                          <div class="sub mono">
                            {{ 'routes.device.kernelFlow.deviceTasks.kinds.' + f.kind | translate }} {{ f.fromCell || '--' }} → {{ f.toCell || '--' }}
                            · {{ 'routes.device.kernelFlow.deviceTasks.states.' + f.state | translate }}
                          </div>
                        }
                      </div>
                    </div>
                  }
                </section>
              }
            }
            <section class="panel-box fade-swap">
              <div class="panel-box-head">
                <span class="mono">L4' 路线段许可</span>
                <span class="sub mono">
                  确认 {{ t.confirmedStep ?? 0 }} / 许可 {{ t.grantedStep ?? 0 }} / 总 {{ t.lastStep ?? 0 }}
                </span>
              </div>
              <div class="node-row mono">
                <span class="node" [class.passed]="!!t.sourceCell">{{ t.sourceCell || '--' }}</span>
                @if (t.currentCell && t.currentCell !== t.sourceCell && t.currentCell !== t.destCell) {
                  <span class="arrow">→</span><span class="node cur">{{ t.currentCell }}</span>
                }
                <span class="arrow">→</span>
                <span class="node" [class.blk]="!!t.blocker">{{ t.destCell || '--' }}</span>
              </div>
              <app-route-permit-strip [confirmedStep]="t.confirmedStep" [grantedStep]="t.grantedStep"
                [lastStep]="t.lastStep" [blocker]="t.blocker" />
            </section>

            @if (segments(t.steps); as segs) {
              @if (segs.length) {
                <section class="panel-box fade-swap">
                  <div class="panel-box-head">
                    <span>分段耗时剖析</span>
                    <span class="mono">{{ totalText(segs) }}</span>
                  </div>
                  <div class="dur-bar">
                    @for (sg of segs; track sg.label) {
                      <div class="dur-seg" [style.flex-grow]="sg.seconds" [style.background]="sg.color"></div>
                    }
                  </div>
                  <div class="dur-leg">
                    @for (sg of segs; track sg.label) {
                      <span><i [style.background]="sg.color"></i>{{ sg.label }} <b class="mono">{{ sg.text }}</b></span>
                    }
                  </div>
                </section>
              }
            }
          }
          @case ('chain') {
            <section class="panel-box fade-swap">
              <div class="panel-box-head"><span>全链路阶段</span></div>
              @if (t.steps.length) {
                <div>
                  @for (s of t.steps; track s.id) {
                    <div class="step-row">
                      <div class="step-rail"><div [class]="'step-dot ' + dotClass(s)"></div><div class="step-line"></div></div>
                      <div>
                        <div class="step-title"><span>{{ s.title }}</span><span class="sub mono">{{ clock(s) || '' }}</span></div>
                        <div class="sub">{{ s.reason || s.evidence }}</div>
                      </div>
                    </div>
                  }
                </div>
              } @else {
                <div class="sub">该记录来自内核作业快照，暂无扩展链路节点。</div>
              }
            </section>

            <section class="panel-box fade-swap">
              <div class="panel-box-head"><span>L5' 物理指令帧</span></div>
              @if (deviceTasksError) {
                <div class="error-line">{{ 'routes.device.kernelFlow.deviceTasksLoadFailed' | translate }}{{ deviceTasksError }}</div>
              }
              @if (deviceTasksLoading) {
                <div class="sub"><nz-spin nzSimple nzSize="small" /> 正在读取物理帧…</div>
              } @else if (!deviceTasksSupported) {
                <div class="sub">后端暂未提供物理帧查询接口。</div>
              } @else if (!deviceTasks.length && !deviceTasksError) {
                <div class="sub">当前任务暂无物理帧记录。</div>
              }
              @for (f of deviceTasks; track f.taskId) {
                <div class="frame-item">
                  <div>
                    <strong class="mono">{{ f.kind }}</strong>
                    <span class="sub mono"> seq {{ f.seq }} · {{ f.fromCell || '--' }} → {{ f.toCell || '--' }} · {{ clockStr(f.createdAt) }}</span>
                  </div>
                  <span [class]="'app-status small tone-' + (f.active ? 'blue' : 'green')">{{ f.state }}</span>
                </div>
              }
            </section>

            @if (t.events.length) {
              <section class="panel-box fade-swap">
                <div class="panel-box-head"><span>事件轨迹</span></div>
                @for (ev of t.events; track $index) {
                  <div class="event-row">
                    <span class="sub mono">{{ stampFn(ev.atUtc, false) }}</span>
                    <strong>{{ evTypeLabel(ev.type) }}</strong>
                    <span class="ev-msg">{{ ev.message }}</span>
                  </div>
                }
              </section>
            }
          }
          @case ('audit') {
            <div class="fade-swap audit-list">
              @if (userOpsError) {
                <div class="error-line">{{ userOpsError }}</div>
              }
              @for (op of userOps; track op.id) {
                <div class="frame-item">
                  <div>
                    <div class="mono op-title">{{ op.actionLabel }} · {{ op.cell || op.jobId || (op.vehicleId != null ? op.vehicleId + ' 车' : '--') }}</div>
                    <div class="sub">{{ op.reason || '--' }}（{{ op.operatorId || '系统' }} · {{ clockStr(op.createdAt) }}）</div>
                  </div>
                  <span [class]="'app-status small tone-' + (op.done ? 'green' : 'red')">
                    {{ (op.done ? 'routes.device.kernelFlow.userOp.done' : 'routes.device.kernelFlow.userOp.rejected') | translate }}
                  </span>
                </div>
              } @empty {
                @if (!userOpsError) { <div class="sub">该作业 / 车辆暂无人工操作留痕。</div> }
              }
            </div>
          }
        }
      </div>
    } @else {
      <div class="empty-detail">请在左侧选择一条作业或一辆车查看详情</div>
    }
  `,
  styles: [`
    :host { display: flex; flex-direction: column; flex: 1; min-height: 0; }
    .mono { font-family: 'SFMono-Regular', Consolas, 'Liberation Mono', monospace; font-variant-numeric: tabular-nums; }
    .sub { font-size: 11.5px; color: var(--app-text-3); }
    .detail-head {
      flex: none;
      padding: 11px 14px 10px;
      border-bottom: 1px solid var(--app-border-split);
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .detail-top { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
    .title-l { display: flex; align-items: center; gap: 8px; min-width: 0; }
    .title-l h2 { margin: 0; font-size: 15.5px; font-weight: 800; color: var(--app-text); white-space: nowrap; }
    .action-bar {
      padding: 9px 11px;
      border-radius: 10px;
      background: var(--app-bg-table-header);
      border: 1px solid var(--app-border-split);
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .action-bar.alert { background: var(--app-error-bg); border-color: color-mix(in srgb, var(--app-error) 32%, transparent); }
    .action-bar.warn { background: var(--app-warning-bg); border-color: color-mix(in srgb, var(--app-orange, #fa8c16) 35%, transparent); }
    .action-desc { font-size: 12px; line-height: 1.5; color: var(--app-text); }
    .action-row { display: flex; align-items: center; gap: 7px; flex-wrap: wrap; }
    .wait-line { color: var(--app-orange, #fa8c16); font-weight: 600; }
    .resend-ask { display: flex; align-items: center; gap: 7px; flex-wrap: wrap; width: 100%; font-size: 12px; font-weight: 700; color: var(--app-text); }
    .end-input { width: 150px; height: 27px; padding: 0 6px; border: 1px solid var(--app-border); border-radius: 6px; background: var(--app-bg-card); color: var(--app-text); font-size: 12px; }
    .sub-tabs {
      flex: none;
      position: relative;
      display: flex;
      gap: 18px;
      padding: 0 14px;
      border-bottom: 1px solid var(--app-border-split);
      background: var(--app-bg-table-header);
    }
    .sub-tabs button {
      width: 72px;
      padding: 8px 0;
      border: 0;
      background: transparent;
      font-size: 12.5px;
      font-weight: 600;
      color: var(--app-text-3);
      cursor: pointer;
      white-space: nowrap;
      transition: color .16s;
    }
    .sub-tabs button.active { color: var(--app-primary); }
    .tab-indicator {
      position: absolute;
      left: 14px;
      bottom: 0;
      width: 72px;
      height: 2px;
      border-radius: 2px;
      background: var(--app-primary);
      transition: transform .22s cubic-bezier(.22, 1, .36, 1);
    }
    .detail-body {
      flex: 1;
      min-height: 0;
      overflow-y: auto;
      padding: 12px 14px 16px;
      display: flex;
      flex-direction: column;
      gap: 11px;
    }
    .detail-body > * { flex: none; }
    .fade-swap { animation: fadeSlide .18s cubic-bezier(.22, 1, .36, 1); }
    @keyframes fadeSlide { from { opacity: 0; transform: translateY(4px); } to { opacity: 1; transform: translateY(0); } }
    .panel-box {
      padding: 10px 12px;
      border-radius: 10px;
      border: 1px solid var(--app-border-split);
      background: var(--app-bg-table-header);
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .panel-box-head { display: flex; align-items: center; justify-content: space-between; font-size: 12px; font-weight: 700; color: var(--app-text); }
    .node-row { display: flex; flex-wrap: wrap; gap: 5px; align-items: center; }
    .node {
      font-size: 11px;
      padding: 2px 7px;
      border-radius: 6px;
      font-weight: 600;
      background: var(--app-bg-card);
      border: 1px solid var(--app-border);
      color: var(--app-text);
    }
    .node.passed { background: var(--app-success-bg); border-color: var(--app-success); }
    .node.cur { background: var(--app-primary-bg); border-color: var(--app-primary); }
    .node.blk { background: var(--app-error-bg); border-color: var(--app-error); }
    .arrow { color: var(--app-text-3); }
    .dur-bar { height: 8px; border-radius: 99px; overflow: hidden; display: flex; gap: 2px; background: var(--app-border-split); }
    .dur-seg { height: 100%; flex-basis: 0; min-width: 6px; border-radius: 3px; }
    .dur-leg { display: flex; gap: 12px; flex-wrap: wrap; font-size: 11px; color: var(--app-text-2); }
    .dur-leg span { display: inline-flex; align-items: center; gap: 4px; }
    .dur-leg i { width: 7px; height: 7px; border-radius: 2px; display: inline-block; }
    .step-row { display: grid; grid-template-columns: 18px 1fr; gap: 8px; padding-bottom: 9px; }
    .step-row:last-child { padding-bottom: 0; }
    .step-rail { display: flex; flex-direction: column; align-items: center; }
    .step-dot { width: 10px; height: 10px; border-radius: 50%; margin-top: 4px; border: 2px solid var(--app-border); background: var(--app-bg-card); flex: none; }
    .step-dot.done { background: var(--app-success); border-color: var(--app-success); }
    .step-dot.cur { background: var(--app-primary); border-color: var(--app-primary); box-shadow: 0 0 0 3px var(--app-primary-bg); }
    .step-dot.err { background: var(--app-error); border-color: var(--app-error); }
    .step-dot.wait { background: var(--app-orange, #fa8c16); border-color: var(--app-orange, #fa8c16); }
    .step-line { width: 2px; flex: 1; background: var(--app-border-split); margin-top: 3px; }
    .step-row:last-child .step-line { display: none; }
    .step-title { display: flex; justify-content: space-between; gap: 8px; font-weight: 700; font-size: 12px; color: var(--app-text); }
    .frame-item {
      padding: 7px 10px;
      border-radius: 8px;
      border: 1px solid var(--app-border-split);
      background: var(--app-bg-card);
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }
    .frame-item strong, .op-title { font-weight: 700; color: var(--app-text); font-size: 12px; }
    .app-status.small { padding: 1px 8px; font-size: 11px; }
    .event-row { display: grid; grid-template-columns: 64px auto 1fr; gap: 6px; font-size: 12px; align-items: baseline; color: var(--app-text); }
    .ev-msg { color: var(--app-text-2); word-break: break-word; }
    .audit-list { display: flex; flex-direction: column; gap: 8px; }
    .error-line { font-size: 12px; color: var(--app-error); }
    .empty-detail { flex: 1; display: flex; align-items: center; justify-content: center; padding: 24px; font-size: 12.5px; color: var(--app-text-3); }
  `]
})
export class TaskInspectorComponent {
  @Input() task: ShuttleTaskView | null = null;
  @Input() activeTab: ShuttleDetailTab = 'route';
  @Input() deviceTasks: KernelDeviceTaskItem[] = [];
  @Input() deviceTasksLoading = false;
  @Input() deviceTasksSupported = true;
  @Input() deviceTasksError = '';
  @Input() userOps: KernelUserOpItem[] = [];
  @Input() userOpsError = '';
  @Input() inFlightKeys: ReadonlySet<string> = new Set();
  @Input() actionDoneKeys: ReadonlySet<string> = new Set();

  @Output() tabChange = new EventEmitter<ShuttleDetailTab>();
  @Output() action = new EventEmitter<InspectorActionEvent>();
  @Output() jumpOrder = new EventEmitter<string>();

  readonly tabs = TABS;
  readonly clock = stepClock;
  readonly clockStr = formatClockTime;
  readonly stampFn = stamp;
  readonly evTypeLabel = eventTypeLabel;
  readonly vehicleText = vehicleText;
  readonly cancelConfirmText = cancelConfirmText;
  readonly completeConfirmText = completeConfirmText;
  readonly isOutbound = isOutbound;
  readonly resendAsk = resendAsk;
  readonly stepText = stepText;
  readonly canChangeEnd = canChangeEnd;
  readonly waitKey = TASK_WAIT_KEY;
  /** 点了重发、正在问货在哪的作业 */
  askingId: string | null = null;

  changeEnd(task: ShuttleTaskView, cell: string): void {
    if (cell.trim()) this.action.emit({ action: 'ChangeEnd', task, cell: cell.trim() });
  }

  /** 待人工的搬运作业：停在当前步骤，由人处理。 */
  held(t: ShuttleTaskView): boolean {
    return t.status === 'ManualRequired' && t.kind === 'Transport' && !t.isManual && !!t.jobId;
  }

  steps(t: ShuttleTaskView): TransportStep[] {
    return transportSteps(t, this.deviceTasks);
  }

  stepDot(s: TransportStep): string {
    return { done: 'done', current: 'cur', held: 'err', todo: '' }[s.state];
  }

  resend(task: ShuttleTaskView, loaded: boolean): void {
    this.askingId = null;
    this.action.emit({ action: 'ResendJob', task, loaded });
  }

  /** 子页签按钮等宽 72px、间距 18px，滑动底线按序号平移。 */
  indicatorOffset(): number {
    return TABS.findIndex(t => t.key === this.activeTab) * (72 + 18);
  }

  summary(t: ShuttleTaskView): string {
    if (t.blocker?.reason) return t.blocker.reason;
    if (t.errorText) return t.errorText;
    if (t.ticket?.wait?.code === 'pickup.no_goods') {
      return `${t.assignedVehicle} 号车取完货，有货开关报无货，托板保持升着、停在原地。开关处理好、报有货后会自动出发；确实没取到货，就用遥控放下托板，再点确认与车解绑。`;
    }
    if (t.status === 'ManualRequired' && !t.isManual) {
      return t.assignedVehicle == null
        ? '作业已与车解绑，内核不会再派车。请核对货物位置：货还在原来的车上就重新绑定车辆；人工已处理好就点完成；不做了就取消作业。'
        : `${t.assignedVehicle} 号车停在${stepText(t)}，系统不会自动继续。请到现场处理好并复位，再点重发。`;
    }
    if (t.assignedVehicle == null) return '作业已入池，等待内核派车。';
    if (t.ticket?.wait && t.status === 'PickedUp') return `${t.assignedVehicle} 号车已取货，终点还不能放，正在等待；能放了会自动接着送。`;
    return `当前由 ${t.assignedVehicle} 号车执行「${t.kindLabel}」，轨迹与设备状态正常。${t.etaText ? '预计 ' + t.etaText + '。' : ''}`;
  }

  dotClass(s: FlowStep): string {
    switch (s.state) {
      case 'Done': return 'done';
      case 'Current': return 'cur';
      case 'Error': return 'err';
      case 'Waiting': return 'wait';
      default: return '';
    }
  }

  segments(steps: FlowStep[]): { label: string; seconds: number; text: string; color: string }[] {
    return steps
      .map(s => ({ step: s, seconds: stepSeconds(s) }))
      .filter((x): x is { step: FlowStep; seconds: number } => x.seconds != null)
      .map((x, i) => ({
        label: x.step.title,
        seconds: x.seconds,
        text: formatDuration(Math.round(x.seconds)),
        color: SEGMENT_COLORS[i % SEGMENT_COLORS.length]
      }));
  }

  totalText(segs: { seconds: number }[]): string {
    return formatDuration(Math.round(segs.reduce((sum, s) => sum + s.seconds, 0)));
  }

  isBusy(key: string): boolean {
    return this.inFlightKeys.has(key);
  }

  btnState(key: string): 'idle' | 'loading' | 'done' {
    if (this.inFlightKeys.has(key)) return 'loading';
    if (this.actionDoneKeys.has(key)) return 'done';
    return 'idle';
  }

  emitAction(act: InspectorActionEvent['action'], task: ShuttleTaskView): void {
    this.action.emit({ action: act, task });
  }
}
