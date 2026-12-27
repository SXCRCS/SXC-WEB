import { ChangeDetectionStrategy, Component, EventEmitter, Input, OnChanges, Output, SimpleChanges, inject } from '@angular/core';
import { NzSpinModule } from 'ng-zorro-antd/spin';
import { NzTooltipModule } from 'ng-zorro-antd/tooltip';
import { TranslatePipe } from '@ngx-translate/core';
import { formatClockTime, formatDuration } from '../../models/duration.util';
import { FlowStep, eventTypeLabel, stamp, stepClock, stepSeconds } from '../../models/flow.model';
import { TASK_WAIT_KEY, TransportStep, canChangeEnd, cancelConfirmText, completeConfirmText, isCharge, isOutbound, resendAsk, stepNo, stepText, transportSteps, vehicleText } from '../../models/status-meta';
import type {
  KernelDeviceTaskItem,
  KernelUserOpItem,
  ManualActionType,
  ShuttleTaskView
} from '../../models/task-center.models';
import { DialogService } from '@app/core/services/dialog.service';
import { ActionButtonComponent, ActionResult } from '@app/shared/components/action-button/action-button.component';
import { SegmentComponent, SegmentItemDirective } from '@app/shared/components/segment/segment.component';
import { NzButtonModule } from 'ng-zorro-antd/button';
import { NzIconModule } from 'ng-zorro-antd/icon';
import { NzInputModule } from 'ng-zorro-antd/input';
import { ChargePanelComponent } from './charge-panel.component';
import { RoutePermitStripComponent } from './route-permit-strip.component';

type InspectorTab = 'execution' | 'trace' | 'audit';

export interface InspectorActionEvent {
  /** CompleteStep 完成本段 / CompleteOrder 完成整单：走固定设备指令接口，不是内核命令 */
  action: ManualActionType | 'RecoverFlow' | 'CompleteStep' | 'CompleteOrder';
  task: ShuttleTaskView;
  /** 重发时人确认的货物位置：true 在车上 */
  loaded?: boolean;
  /** 改终点时填的格码 */
  cell?: string;
  /** 解绑时：true 重新派一台车去取货 */
  redispatch?: boolean;
  /** 完成、取消时：作业还绑着车，先解绑再做 */
  unbindFirst?: boolean;
}

type ActionExtra = Omit<InspectorActionEvent, 'action' | 'task'>;

/** 分段耗时剖析的配色（按节点顺序轮换）。 */
const SEGMENT_COLORS = ['var(--app-purple)', 'var(--app-cyan)', 'var(--app-primary)', 'var(--app-success)', 'var(--app-orange)'];

/** 调度台右栏下半区：作业头与操作 + 横向全链路阶段 + 核心状态卡 + 统一明细页签。 */
@Component({
  selector: 'app-task-inspector',
  standalone: true,
  imports: [NzButtonModule, NzInputModule, NzSpinModule, NzTooltipModule, ActionButtonComponent, SegmentComponent, SegmentItemDirective, RoutePermitStripComponent, TranslatePipe, NzIconModule, ChargePanelComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (task; as t) {
      <div class="detail-head">
        <div class="title-l">
          <h2 class="ws-mono">{{ t.jobId || t.flowId }}</h2>
          <span class="sub ws-mono">
            {{ t.tier != null ? t.tier + 'F' : '--' }} · {{ vehicleText(t) }} · {{ t.kindLabel }}@if (t.etaText) { · {{ t.etaText }} }
          </span>
          <span #status [class]="'app-status tone-' + t.tone">
            <span class="app-status-dot" [class.pulse]="t.severity === 'active'"></span>{{ t.statusLabel }}
          </span>
        </div>
        <div class="action-row">
          @if (t.canRecoverFlow) {
            <app-action-button label="恢复中断流程" size="sm" [key]="t.id" [traceTo]="status" tone="primary" [run]="() => act('RecoverFlow', t)" />
          }
          @if (t.severity === 'error' && t.assignedVehicle != null) {
            <app-action-button label="复位车辆" size="sm" [key]="t.id" [traceTo]="status" [confirm]="'复位 ' + t.assignedVehicle + ' 号车？'" [run]="() => act('Reset', t)" />
          }
          @if (held(t)) {
            @if (t.assignedVehicle != null) {
              @if (askingId === t.id) {
                @let ask = resendAsk(t);
                <div class="resend-ask">
                  <span>{{ ask.question }}</span>
                  <app-action-button [label]="ask.onCar" size="sm" [key]="t.id" [traceTo]="status" tone="primary" [run]="() => resend(t, true)" />
                  <app-action-button [label]="ask.offCar" size="sm" [key]="t.id" [traceTo]="status" tone="primary" [run]="() => resend(t, false)" />
                  <button nz-button nzSize="small" type="button" (click)="askingId = null">返回</button>
                </div>
              } @else {
                <button nz-button nzType="primary" nzSize="small" type="button" (click)="askingId = t.id">重发</button>
              }
              @if (heldAtPickup(t)) {
                <app-action-button label="解绑，重新派车" size="sm" [key]="t.id" [traceTo]="status" tone="danger" [run]="() => ask('UnbindJob', t, '解绑，重新派车', '车马上释放，可以接别的任务；这张单会重新派一台车去取货。\n请先确认货还在起点。', { redispatch: true })" />
              } @else {
                <app-action-button label="确认解绑" size="sm" [key]="t.id" [traceTo]="status" tone="danger" [run]="() => ask('UnbindJob', t, '解绑车辆', '货已经取走，解绑后不会重新派车，请核对货物后完成或取消。', { redispatch: false })" />
              }
            } @else {
              <app-action-button label="重新绑定车辆" size="sm" [key]="t.id" [traceTo]="status" confirm="绑回原来做这单的车。先确认车上就是本单的托盘，绑定后再点重发。" [run]="() => act('RebindJob', t)" />
            }
            @if ((t.assignedVehicle == null || heldAtPickup(t)) && t.controlId && t.ticket?.taskNo) {
              <app-action-button [label]="isOutbound(t) ? '完成本段' : '完成'" size="sm" [key]="t.id" [traceTo]="status" tone="danger" [run]="() => endJob('CompleteStep', t, isOutbound(t) ? '完成本段' : '完成', completeConfirmText(t, false))" />
              @if (isOutbound(t)) {
                <app-action-button label="完成整单" size="sm" [key]="t.id" [traceTo]="status" tone="danger" [run]="() => endJob('CompleteOrder', t, '完成整单', completeConfirmText(t, true))" />
              }
            }
          }
          @if (canChangeEnd(t)) {
            <input #end nz-input nzSize="small" class="end-input" (input)="(0)" placeholder="新终点，如 11-10-14" aria-label="新终点格码" />
            <app-action-button label="改终点" size="sm" [key]="t.id" [traceTo]="status" tone="danger" [disabled]="!end.value.trim()" [run]="() => ask('ChangeEnd', t, '改终点', '终点改为 ' + end.value.trim() + '，WMS 控制单的终点会一起改。', { cell: end.value.trim() })" />
          }
          @if (held(t) && t.assignedVehicle != null && !heldAtPickup(t)) {
            <!-- 货已取走、还绑着车的待人工作业不能取消，先确认解绑 -->
          } @else if (t.canCancelJob) {
            <app-action-button label="安全取消作业" size="sm" [key]="t.id" [traceTo]="status" tone="danger" [run]="() => endJob('CancelJob', t, '安全取消作业', cancelConfirmText(t))" />
          } @else if (t.canCancelRoute) {
            <app-action-button label="取消路线" size="sm" [key]="t.id" [traceTo]="status" tone="danger" [hold]="true" [hint]="t.kind === 'Transport' && !t.isManual ? '取消后系统会重新给这张单发路线；不想做这张单请用取消作业。' : '中止该车路线。'" [run]="() => act('CancelRoute', t)" />
          } @else if (t.cancelBlockedReason) {
            <app-action-button label="取消受限" size="sm" [locked]="t.cancelBlockedReason" />
          }
          @if (t.controlId) {
            <button nz-button nzSize="small" type="button" (click)="jumpOrder.emit(t.controlId!)">业务单 #{{ t.controlId }} ↗</button>
          }
        </div>
        @if (notice(t) || t.ticket?.wait) {
          <div class="notice" [class.alert]="t.severity === 'error'" [class.warn]="t.severity === 'blocked'">
            @if (notice(t); as text) { <div>{{ text }}</div> }
            @if (t.ticket?.wait; as wait) { <div class="wait-line">{{ waitKey + wait.code | translate: wait }}</div> }
          </div>
        }
      </div>

      <div class="summary-strip fade-swap">
        @if (isCharge(t)) {
          <app-charge-panel [battery]="battery" [startedAt]="t.startedAt" />
        }
        @if (!isCharge(t) || t.lastStep || t.blocker) {
          <div class="route-row">
            <div class="node-row ws-mono">
              <span class="route-label">{{ key + 'route' | translate }}</span>
              <span class="node" [class.passed]="!!t.sourceCell">{{ t.sourceCell || '--' }}</span>
              @if (t.currentCell && t.currentCell !== t.sourceCell && t.currentCell !== t.destCell) {
                <span class="arrow">→</span><span class="node cur">{{ t.currentCell }}</span>
              }
              <span class="arrow">→</span>
              <span class="node" [class.blk]="!!t.blocker">{{ t.destCell || '--' }}</span>
            </div>
            <app-route-permit-strip [confirmedStep]="t.confirmedStep" [grantedStep]="t.grantedStep"
              [lastStep]="t.lastStep" [blocker]="t.blocker" />
          </div>
        }
      </div>

      @if (t.steps.length) {
        <div class="stage-bar fade-swap" role="list">
          @for (s of t.steps; track s.id; let i = $index; let last = $last) {
            <button
              type="button"
              role="listitem"
              class="app-plain stage-node"
              nz-tooltip
              [nzTooltipTitle]="stepTooltip(s)"
              (click)="selectTab('trace')">
              <span [class]="'step-dot ' + dotClass(s)"></span>
              <span class="stage-label">{{ s.title }}</span>
              @if (clock(s); as tm) {
                <span class="stage-time ws-mono">{{ tm }}</span>
              }
            </button>
            @if (!last) {
              <span class="stage-conn" [class.is-reached]="isStepReached(s) && isStepReached(t.steps[i + 1])" aria-hidden="true"></span>
            }
          }
        </div>
      }

      @let stepList = steps(t);
      <div class="tabs-bar">
        <app-segment kind="tabs" size="sm" [value]="activeTab" (valueChange)="selectTab($event)">
          <button appSegmentItem="execution">
            <span>{{ stepList.length ? '步骤与指令' : '物理指令' }}</span>
            <span class="tab-count ws-mono">{{ deviceTasks.length }}</span>
          </button>
          <button appSegmentItem="trace">
            <span>链路与事件</span>
            <span class="tab-count ws-mono">{{ t.steps.length + t.events.length }}</span>
          </button>
          <button appSegmentItem="audit">
            <span>{{ key + 'audit' | translate }}</span>
            @if (auditOpen || userOps.length) {
              <span class="tab-count ws-mono">{{ userOps.length }}</span>
            }
          </button>
        </app-segment>
      </div>

      <div class="tab-pane">
        @switch (activeTab) {
          @case ('execution') {
            @if (stepList.length) {
              <div class="tab-subhead">
                <span>搬运步骤</span>
                <span class="sub">{{ stepText(t) }}</span>
              </div>
              <div class="step-list">
                @for (s of stepList; track s.no) {
                  <div class="step-row">
                    <div class="step-rail"><div [class]="'step-dot ' + stepDot(s)"></div><div class="step-line"></div></div>
                    <div>
                      <div class="step-title">
                        <span>{{ s.no }}. {{ s.label }}</span>
                        <span class="sub ws-mono">{{ s.beganAt ? clockStr(s.beganAt) : '' }}{{ s.endedAt ? ' ~ ' + clockStr(s.endedAt) : '' }}</span>
                      </div>
                      @for (f of s.frames; track f.taskId) {
                        <div class="sub ws-mono">
                          {{ 'routes.device.kernelFlow.deviceTasks.kinds.' + f.kind | translate }} {{ f.fromCell || '--' }} → {{ f.toCell || '--' }}
                          · {{ 'routes.device.kernelFlow.deviceTasks.states.' + f.state | translate }}
                        </div>
                      }
                    </div>
                  </div>
                }
              </div>
              <div class="tab-divider"></div>
              <div class="tab-subhead"><span>物理指令帧</span></div>
            }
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
            @for (f of newestFrames(); track f.taskId) {
              <div class="frame-item">
                <div>
                  <strong class="ws-mono">{{ 'routes.device.kernelFlow.deviceTasks.kinds.' + f.kind | translate }}</strong>
                  <span class="sub ws-mono"> seq {{ f.seq }} · {{ f.fromCell || '--' }} → {{ f.toCell || '--' }} · {{ clockStr(f.createdAt) }}</span>
                </div>
                <span [class]="'app-status small tone-' + (f.active ? 'blue' : 'green')">{{ 'routes.device.kernelFlow.deviceTasks.states.' + f.state | translate }}</span>
              </div>
            }
          }

          @case ('trace') {
            @if (segments(t.steps); as segs) {
              @if (segs.length) {
                <div class="tab-subhead">
                  <span>分段耗时剖析</span>
                  <span class="sub ws-mono">{{ totalText(segs) }}</span>
                </div>
                <div class="dur-bar">
                  @for (sg of segs; track sg.label) {
                    <div class="dur-seg" [style.flex-grow]="sg.seconds" [style.background]="sg.color"></div>
                  }
                </div>
                <div class="dur-leg">
                  @for (sg of segs; track sg.label) {
                    <span><i [style.background]="sg.color"></i>{{ sg.label }} <b class="ws-mono">{{ sg.text }}</b></span>
                  }
                </div>
                <div class="tab-divider"></div>
              }
            }
            <div class="tab-subhead"><span>全链路阶段</span></div>
            @if (t.steps.length) {
              <div class="step-list">
                @for (s of t.steps; track s.id) {
                  <div class="step-row">
                    <div class="step-rail"><div [class]="'step-dot ' + dotClass(s)"></div><div class="step-line"></div></div>
                    <div>
                      <div class="step-title"><span>{{ s.title }}</span><span class="sub ws-mono">{{ clock(s) || '' }}</span></div>
                      <div class="sub trace-evidence" [class.ws-mono]="!s.reason && !!s.evidence">{{ s.reason || s.evidence }}</div>
                    </div>
                  </div>
                }
              </div>
            } @else {
              <div class="sub">暂无链路节点</div>
            }
            @if (t.events.length) {
              <div class="tab-divider"></div>
              <div class="tab-subhead"><span>事件轨迹</span></div>
              @for (ev of newestEvents(t); track $index) {
                <div class="event-row">
                  <span class="sub ws-mono">{{ stampFn(ev.atUtc, false) }}</span>
                  <strong>{{ evTypeLabel(ev.type) }}</strong>
                  <span class="ev-msg">{{ ev.message }}</span>
                </div>
              }
            }
          }

          @case ('audit') {
            @if (userOpsError) {
              <div class="error-line">{{ userOpsError }}</div>
            }
            @for (op of userOps; track op.id) {
              <div class="frame-item">
                <div>
                  <div class="ws-mono op-title">{{ op.actionLabel }} · {{ op.cell || op.jobId || (op.vehicleId != null ? op.vehicleId + ' 车' : '--') }}</div>
                  <div class="sub">{{ op.reason || '--' }}（{{ op.operatorId || '系统' }} · {{ clockStr(op.createdAt) }}）</div>
                </div>
                <span [class]="'app-status small tone-' + (op.done ? 'green' : 'red')">
                  {{ (op.done ? 'routes.device.kernelFlow.userOp.done' : 'routes.device.kernelFlow.userOp.rejected') | translate }}
                </span>
              </div>
            } @empty {
              @if (!userOpsError) { <div class="sub">该作业 / 车辆暂无人工操作留痕。</div> }
            }
          }
        }
      </div>
    } @else {
      <div class="empty-detail">请在左侧选择一条作业或一辆车查看详情</div>
    }
  `,
  styles: [`
    :host { display: flex; flex-direction: column; flex: 1; min-height: 0; }
    .sub { font-size: 12px; color: var(--app-text-3); }
    .detail-head {
      flex: none;
      padding: 10px 14px;
      border-bottom: 1px solid var(--app-border-split);
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 8px 12px;
    }
    .title-l { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 10px; min-width: 0; }
    .title-l h2 { margin: 0; font-size: 15.5px; font-weight: 800; color: var(--app-text); white-space: nowrap; }
    .notice {
      width: 100%;
      padding: 8px 11px;
      border-radius: var(--app-shape);
      corner-shape: var(--app-corner);
      background: var(--app-bg-table-header);
      border: 1px solid var(--app-border-split);
      font-size: 12.5px;
      line-height: 1.5;
      color: var(--app-text);
    }
    .notice.alert { background: var(--app-error-bg); border-color: color-mix(in srgb, var(--app-error) 32%, transparent); }
    .notice.warn { background: var(--app-warning-bg); border-color: color-mix(in srgb, var(--app-orange, #fa8c16) 35%, transparent); }
    .action-row { display: flex; align-items: center; gap: 7px; flex-wrap: wrap; }
    .wait-line { color: var(--app-orange, #fa8c16); font-weight: 600; }
    .resend-ask { display: flex; align-items: center; gap: 7px; flex-wrap: wrap; width: 100%; font-size: 12px; font-weight: 700; color: var(--app-text); }
    .end-input { width: 150px; }
    .summary-strip {
      flex: none;
      padding: 8px 14px;
      border-bottom: 1px solid var(--app-border-split);
      background: var(--app-bg-table-header);
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .route-row { display: flex; flex-direction: column; gap: 6px; }
    .route-label { font-size: 12px; color: var(--app-text-3); margin-right: 4px; font-family: inherit; }
    .stage-bar {
      flex: none;
      padding: 6px 14px;
      border-bottom: 1px solid var(--app-border-split);
      display: flex;
      align-items: center;
      gap: 8px;
      overflow-x: auto;
      scrollbar-width: none;
    }
    .stage-node {
      flex: none;
      display: inline-flex;
      align-items: center;
      gap: 5px;
      padding: 3px 2px;
      cursor: pointer;
      white-space: nowrap;
    }
    .stage-node .step-dot { margin-top: 0; }
    .stage-node:hover .stage-label { color: var(--app-primary-text); }
    .stage-conn {
      flex: 1 0 14px;
      min-width: 14px;
      height: 2px;
      border-radius: 99px;
      background: var(--app-border-split);
      transition: background var(--app-dur-fast);
    }
    .stage-conn.is-reached { background: var(--app-success); }
    .stage-label {
      font-size: 12px;
      font-weight: 600;
      line-height: 1.3;
      color: var(--app-text);
      transition: color var(--app-dur-fast);
    }
    .stage-time {
      font-size: 11px;
      line-height: 1.2;
      color: var(--app-text-3);
    }
    .tabs-bar {
      flex: none;
      padding: 0 14px;
    }
    .tab-count {
      font-size: 11px;
      color: var(--app-text-3);
      font-weight: 500;
    }
    .tab-pane {
      flex: 1;
      min-height: 0;
      overflow-y: auto;
      padding: 10px 14px 14px;
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .tab-subhead {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      font-size: 12px;
      font-weight: 700;
      color: var(--app-text-2);
    }
    .tab-divider {
      height: 1px;
      background: var(--app-border-split);
      margin: 2px 0;
    }
    .step-list { display: flex; flex-direction: column; }
    .trace-evidence { word-break: break-word; }
    .fade-swap { animation: fadeSlide var(--app-dur-base) var(--app-ease-out); }
    @keyframes fadeSlide { from { opacity: 0; transform: translateY(4px); } to { opacity: 1; transform: translateY(0); } }
    .node-row { display: flex; flex-wrap: wrap; gap: 5px; align-items: center; }
    .node {
      font-size: 12px;
      padding: 2px 8px;
      border-radius: var(--app-shape);
      corner-shape: var(--app-corner);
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
      border-radius: var(--app-shape);
      corner-shape: var(--app-corner);
      border: 1px solid var(--app-border-split);
      background: var(--app-bg-card);
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }
    .frame-item strong, .op-title { font-weight: 700; color: var(--app-text); font-size: 12px; }
    .event-row { display: grid; grid-template-columns: 64px auto 1fr; gap: 6px; font-size: 12px; align-items: baseline; color: var(--app-text); }
    .ev-msg { color: var(--app-text-2); word-break: break-word; }
    .error-line { font-size: 12px; color: var(--app-error); }
    .empty-detail { flex: 1; display: flex; align-items: center; justify-content: center; padding: 24px; font-size: 12.5px; color: var(--app-text-3); }
  `]
})
export class TaskInspectorComponent implements OnChanges {
  @Input() task: ShuttleTaskView | null = null;
  /** 执行车辆的实时电量（%） */
  @Input() battery: number | null = null;
  @Input() auditOpen = false;
  @Input() deviceTasks: KernelDeviceTaskItem[] = [];
  @Input() deviceTasksLoading = false;
  @Input() deviceTasksSupported = true;
  @Input() deviceTasksError = '';
  @Input() userOps: KernelUserOpItem[] = [];
  @Input() userOpsError = '';
  @Input({ required: true }) execute: (event: InspectorActionEvent) => Promise<ActionResult>;

  @Output() auditOpenChange = new EventEmitter<boolean>();
  @Output() jumpOrder = new EventEmitter<string>();

  private readonly dialog = inject(DialogService);
  readonly key = 'routes.device.kernelFlow.inspector.';
  readonly isCharge = isCharge;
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
  activeTab: InspectorTab = 'execution';

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['auditOpen']) {
      if (this.auditOpen) this.activeTab = 'audit';
      else if (this.activeTab === 'audit') this.activeTab = 'execution';
    }
  }

  selectTab(tab: InspectorTab): void {
    this.activeTab = tab;
    const wantAudit = tab === 'audit';
    if (wantAudit !== this.auditOpen) {
      this.auditOpenChange.emit(wantAudit);
    }
  }

  isStepReached(s: FlowStep): boolean {
    return s.state === 'Done' || s.state === 'Current' || s.state === 'Waiting' || s.state === 'Error';
  }

  stepTooltip(s: FlowStep): string {
    const time = stepClock(s);
    const detail = s.reason || s.evidence || '';
    const head = time ? `${s.title} · ${time}` : s.title;
    return detail ? `${head}\n${detail}` : head;
  }

  /** 待人工的搬运作业：停在当前步骤，由人处理。 */
  held(t: ShuttleTaskView): boolean {
    return t.status === 'ManualRequired' && t.kind === 'Transport' && !t.isManual && !!t.jobId;
  }

  /** 停在取货、还绑着车：可以解绑重新派车，也可以直接完成或取消。 */
  heldAtPickup(t: ShuttleTaskView): boolean {
    return this.held(t) && t.assignedVehicle != null && stepNo(t) === 2;
  }

  steps(t: ShuttleTaskView): TransportStep[] {
    return transportSteps(t, this.deviceTasks);
  }

  stepDot(s: TransportStep): string {
    return { done: 'done', current: 'cur', held: 'err', todo: '' }[s.state];
  }

  async resend(task: ShuttleTaskView, loaded: boolean): Promise<ActionResult> {
    const result = await this.execute({ action: 'ResendJob', task, loaded });
    if (result === 'done' && this.askingId === task.id) this.askingId = null;
    return result;
  }

  /** 作业头下的提示：只在受阻、异常、待人工、等待放货时有内容，正常执行由状态胶囊表达。 */
  notice(t: ShuttleTaskView): string {
    if (t.blocker?.reason) return t.blocker.reason;
    if (t.errorText) return t.errorText;
    if (t.ticket?.wait?.code === 'pickup.no_goods') {
      return `${t.assignedVehicle} 号车取完货，有货开关报无货，托板保持升着、停在原地。开关处理好、报有货后会自动出发；确实没取到货，就用遥控放下托板，再点完成或取消作业；要换一台车来取，就点解绑，重新派车。`;
    }
    if (t.status === 'ManualRequired' && !t.isManual) {
      return t.assignedVehicle == null
        ? '作业已与车解绑，内核不会再派车。请核对货物位置：货还在原来的车上就重新绑定车辆；人工已处理好就点完成；不做了就取消作业。'
        : `${t.assignedVehicle} 号车停在${stepText(t)}，系统不会自动继续。请到现场处理好并复位，再点重发。`;
    }
    // 车没停在终点、车故障或在手动、提升机被占、数据没写完，都不是终点放不了，原因看下一行
    if (t.ticket?.wait && t.status === 'PickedUp' && t.assignedVehicle != null
      && !['dropoff.not_at_end', 'lift.group_open', 'vehicle.saving', 'vehicle.not_ready'].includes(t.ticket.wait.code)) {
      return `${t.assignedVehicle} 号车已取货，终点还不能放，正在等待；能放了会自动接着送。`;
    }
    return '';
  }

  newestFrames(): KernelDeviceTaskItem[] {
    return [...this.deviceTasks].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  newestEvents(t: ShuttleTaskView): ShuttleTaskView['events'] {
    return [...t.events].sort((a, b) => b.atUtc.localeCompare(a.atUtc));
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

  act(action: InspectorActionEvent['action'], task: ShuttleTaskView, extra?: ActionExtra): Promise<ActionResult> {
    return this.execute({ action, task, ...extra });
  }

  /** 要先看清对象和后果的操作：弹窗写明，再按住执行 */
  async ask(action: InspectorActionEvent['action'], task: ShuttleTaskView, title: string, content: string, extra?: ActionExtra): Promise<ActionResult> {
    return await this.dialog.confirm(content, { title: `${title}：${task.jobId || task.flowId}`, okText: title, danger: true })
      ? this.act(action, task, extra) : 'cancelled';
  }

  /** 完成或取消作业：停在取货、还绑着车的会先解绑，确认文字写明车同时释放 */
  endJob(action: 'CompleteStep' | 'CompleteOrder' | 'CancelJob', task: ShuttleTaskView, title: string, content: string): Promise<ActionResult> {
    if (!this.heldAtPickup(task)) return this.ask(action, task, title, content);
    const what = action === 'CompleteStep' && isOutbound(task) ? '四向车这一段' : '单子';
    return this.ask(action, task, title, `${what}结束、不再派车，${task.assignedVehicle} 号车同时释放。\n${content}`, { unbindFirst: true });
  }
}
