import { ChangeDetectionStrategy, Component, EventEmitter, Input, Output, inject } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { I18nService } from '@app/core/services/i18n.service';
import { calcElapsedSeconds, formatDuration, formatShortStamp } from '../../models/duration.util';
import { frameText } from '../../models/history-export';
import type { KernelDeviceTaskItem, PillTone } from '../../models/task-center.models';

const STATE_TONES: Record<string, PillTone> = {
  Sent: 'orange',
  Accepted: 'blue',
  Unknown: 'red',
  Completed: 'green',
  Cancelled: 'gray'
};

/** 四向车设备指令（device_task / device_task_his）明细表：未完成的置顶，结果未知的标红。调度台底部面板与四向车指令页共用。 */
@Component({
  selector: 'app-device-task-table',
  standalone: true,
  imports: [TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <table>
      <thead><tr>@for (c of columns; track c) { <th>{{ key + c | translate }}</th> }</tr></thead>
      <tbody>
        @for (f of rows; track f.taskId) {
          <tr [class.active]="f.active" [class.unknown]="f.state === 'Unknown'" [class.selected]="f.jobId != null && f.jobId === selectedJob"
            [class.pickable]="pickable" [attr.title]="pickable ? (key + 'pickHint' | translate) : null" (click)="pickable && pick.emit(f)">
            <td><b>{{ f.rmsId ?? '--' }}</b></td>
            <td class="ids" [attr.title]="f.jobId"><b>{{ f.taskNo || '--' }}</b>@if (f.jobId) { <small>{{ f.jobId }}</small> }</td>
            <td>{{ f.barcode || '--' }}</td>
            <td class="ids" [attr.title]="f.routeId">{{ f.routeId || '--' }}</td>
            <td>{{ f.seq }}</td>
            <td>{{ frameLabel('kinds', f.kind) }}</td>
            <td>{{ f.fromCell || '--' }} → {{ f.toCell || '--' }}</td>
            <td>{{ f.axis != null ? (key + 'axes.' + f.axis | translate) : '--' }}</td>
            <td><span [class]="'app-status small tone-' + tone(f.state)">{{ frameLabel('states', f.state) }}</span></td>
            <td>{{ key + (f.active ? 'activeOn' : 'activeOff') | translate }}</td>
            <td>{{ f.wireCommandId || '--' }}</td>
            <td>{{ time(f.createdAt) }}</td>
            <td>{{ time(f.startedAt) }}</td>
            <td>{{ time(f.finishedAt) }}</td>
            <td>{{ used(f) }}</td>
          </tr>
        } @empty {
          <tr class="blank"><td class="none" [attr.colspan]="columns.length">{{ key + (loading ? 'loading' : supported ? 'empty' : 'unsupported') | translate }}</td></tr>
        }
      </tbody>
    </table>
  `,
  styles: [`
    :host { display: block; }
    table { width: 100%; border-collapse: collapse; font-size: 12px; font-variant-numeric: tabular-nums; color: var(--app-text); }
    th, td { padding: 5px 10px; text-align: left; white-space: nowrap; border-bottom: 1px solid var(--app-border-split); }
    th { position: sticky; top: 0; z-index: 1; background: var(--app-bg-table-header); color: var(--app-text-2); font-weight: 600; }
    tbody tr.pickable { cursor: pointer; }
    tbody tr.selected td { font-weight: 600; color: var(--app-primary); }
    tbody tr:hover { background: var(--app-bg-hover); }
    tbody tr.active { background: var(--app-primary-bg); }
    tr.active td:first-child { box-shadow: inset 4px 0 0 var(--app-primary); }
    tbody tr.unknown { background: var(--app-error-bg); }
    tr.unknown td:first-child { box-shadow: inset 4px 0 0 var(--app-error); }
    .app-status.small { padding: 0 8px; font-size: 11px; }
    .ids { max-width: 190px; overflow: hidden; text-overflow: ellipsis; }
    .ids small { margin-left: 6px; font-size: 11px; color: var(--app-text-3); }
    .none { padding: 26px; text-align: center; color: var(--app-text-3); }
  `]
})
export class DeviceTaskTableComponent {
  private readonly i18n = inject(I18nService);

  @Input() loading = false;
  @Input() supported = true;
  /** 当前选中的作业号，属于它的行高亮 */
  @Input() selectedJob: string | null = null;
  /** 行可点击（调度台点行定位到所属作业） */
  @Input() pickable = false;
  @Input() set tasks(items: KernelDeviceTaskItem[]) {
    const rank = (f: KernelDeviceTaskItem) => (!f.active ? 2 : f.state === 'Unknown' ? 0 : 1);
    this.rows = [...items].sort((a, b) => rank(a) - rank(b));
  }

  @Output() pick = new EventEmitter<KernelDeviceTaskItem>();

  rows: KernelDeviceTaskItem[] = [];

  readonly key = 'routes.device.kernelFlow.deviceTasks.';
  readonly columns = [
    'vehicle', 'taskNo', 'barcode', 'routeId', 'seq', 'kind', 'path', 'axis', 'state', 'active', 'wireCommandId',
    'createdAt', 'startedAt', 'finishedAt', 'duration'
  ];
  readonly time = formatShortStamp;

  frameLabel(group: 'kinds' | 'states', value: string): string {
    return frameText(group, value, k => this.i18n.translate(k));
  }

  tone(state: string): PillTone {
    return STATE_TONES[state] ?? 'gray';
  }

  /** 已结束用接口给的用时；未结束的显示到现在已过去多久。 */
  used(f: KernelDeviceTaskItem): string {
    if (f.seconds != null) return formatDuration(f.seconds);
    return f.active ? formatDuration(calcElapsedSeconds(f.startedAt ?? f.createdAt)) + ' …' : '--';
  }
}
