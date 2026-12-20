import { ChangeDetectionStrategy, Component, EventEmitter, Input, Output, inject } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { I18nService } from '@app/core/services/i18n.service';
import { calcElapsedSeconds, formatDuration } from '../../models/duration.util';
import { stamp } from '../../models/flow.model';
import { frameText } from '../../models/history-export';
import type { KernelDeviceTaskItem, PillTone } from '../../models/task-center.models';
import { ExportRangeComponent, ExportRangeEvent } from '../controls/export-range.component';

const STATE_TONES: Record<string, PillTone> = {
  Sent: 'orange',
  Accepted: 'blue',
  Unknown: 'red',
  Completed: 'green',
  Cancelled: 'gray'
};

/** 调度台底部：车大任务（device_task）明细。未完成的置顶，结果未知的标红。 */
@Component({
  selector: 'app-device-task-panel',
  standalone: true,
  imports: [TranslatePipe, ExportRangeComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <header>
      <button type="button" class="fold" [attr.aria-expanded]="expanded" (click)="toggle.emit()">
        <span class="caret" [class.open]="expanded">›</span>{{ key + 'title' | translate }}
      </button>
      @if (expanded) {
        <div class="seg" role="group">
          <button type="button" [attr.aria-pressed]="onlyVehicle == null" (click)="onlySelectedChange.emit(false)">{{ key + 'all' | translate }}</button>
          <button type="button" [attr.aria-pressed]="onlyVehicle != null" [disabled]="selectedVehicle == null" (click)="onlySelectedChange.emit(true)">
            {{ key + 'onlySelected' | translate }}@if (selectedVehicle != null) { ({{ selectedVehicle }}) }
          </button>
        </div>
        @if (activeCount) { <span class="app-status small tone-blue">{{ key + 'unfinished' | translate }} {{ activeCount }}</span> }
        @if (unknownCount) { <span class="app-status small tone-red">{{ frameLabel('states', 'Unknown') }} {{ unknownCount }}</span> }
      }
      <app-export-range [actions]="exportActions" [busy]="exporting" (run)="exportRun.emit($event)" />
    </header>
    @if (expanded) {
      @if (error) { <div class="error-line">{{ 'routes.device.kernelFlow.deviceTasksLoadFailed' | translate }}{{ error }}</div> }
      <div class="scroll">
        <table>
          <thead><tr>@for (c of columns; track c) { <th>{{ key + c | translate }}</th> }</tr></thead>
          <tbody>
            @for (f of rows; track f.taskId) {
              <tr [class.active]="f.active" [class.unknown]="f.state === 'Unknown'" [class.selected]="f.jobId != null && f.jobId === selectedJob"
                [attr.title]="key + 'pickHint' | translate" (click)="pick.emit(f)">
                <td><b>{{ f.rmsId ?? '--' }}</b></td>
                <td class="ids" [attr.title]="f.jobId"><b>{{ f.taskNo || '--' }}</b>@if (f.jobId) { <small>{{ f.jobId }}</small> }</td>
                <td>{{ f.barcode || '--' }}</td>
                <td>{{ f.seq }}</td>
                <td>{{ frameLabel('kinds', f.kind) }}</td>
                <td>{{ f.fromCell || '--' }} → {{ f.toCell || '--' }}</td>
                <td><span [class]="'app-status small tone-' + tone(f.state)">{{ frameLabel('states', f.state) }}</span></td>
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
      </div>
    }
  `,
  styles: [`
    :host {
      flex: none;
      display: flex;
      flex-direction: column;
      min-width: 0;
      border: 1px solid var(--app-border-split);
      border-radius: 12px;
      background: var(--app-bg-card);
      box-shadow: var(--app-shadow);
      overflow: hidden;
    }
    header { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; padding: 6px 12px; }
    app-export-range { margin-left: auto; }
    button { border: 0; background: transparent; color: var(--app-text-2); font-size: 12px; font-weight: 600; cursor: pointer; }
    button:disabled { color: var(--app-text-disabled); cursor: default; }
    .fold { display: inline-flex; align-items: center; gap: 6px; padding: 4px 0; font-size: 13px; font-weight: 700; color: var(--app-text); }
    .caret { display: inline-block; font-size: 16px; line-height: 1; transition: transform .16s; }
    .caret.open { transform: rotate(90deg); }
    .seg { display: inline-flex; padding: 2px; border-radius: 8px; background: var(--app-bg); border: 1px solid var(--app-border); }
    .seg button { padding: 2px 10px; border-radius: 6px; }
    .seg button[aria-pressed=true] { background: var(--app-bg-card); color: var(--app-primary); box-shadow: var(--app-shadow); }
    .app-status.small { padding: 0 8px; font-size: 11px; }
    .error-line { padding: 0 12px 6px; font-size: 12px; color: var(--app-error); }
    .scroll { height: clamp(150px, 25vh, 300px); overflow: auto; border-top: 1px solid var(--app-border-split); }
    table { width: 100%; border-collapse: collapse; font-size: 12px; font-variant-numeric: tabular-nums; color: var(--app-text); }
    th, td { padding: 5px 10px; text-align: left; white-space: nowrap; border-bottom: 1px solid var(--app-border-split); }
    th { position: sticky; top: 0; z-index: 1; background: var(--app-bg-table-header); color: var(--app-text-2); font-weight: 600; }
    tbody tr { cursor: pointer; }
    tbody tr.selected td { font-weight: 600; color: var(--app-primary); }
    tbody tr:hover { background: var(--app-bg-hover); }
    tbody tr.active { background: var(--app-primary-bg); }
    tr.active td:first-child { box-shadow: inset 4px 0 0 var(--app-primary); }
    tbody tr.unknown { background: var(--app-error-bg); }
    tr.unknown td:first-child { box-shadow: inset 4px 0 0 var(--app-error); }
    .ids { max-width: 190px; overflow: hidden; text-overflow: ellipsis; }
    .ids small { margin-left: 6px; font-size: 11px; color: var(--app-text-3); }
    tr.blank { cursor: default; }
    .none { padding: 26px; text-align: center; color: var(--app-text-3); }
  `]
})
export class DeviceTaskPanelComponent {
  private readonly i18n = inject(I18nService);

  @Input() expanded = true;
  @Input() loading = false;
  @Input() supported = true;
  @Input() error = '';
  /** 左侧选中任务的车号；onlyVehicle 是当前实际筛选的车号 */
  @Input() selectedVehicle: number | null = null;
  @Input() onlyVehicle: number | null = null;
  /** 当前选中的作业号，属于它的行高亮 */
  @Input() selectedJob: string | null = null;
  @Input() exporting = '';
  @Input() set tasks(items: KernelDeviceTaskItem[]) {
    const rank = (f: KernelDeviceTaskItem) => (!f.active ? 2 : f.state === 'Unknown' ? 0 : 1);
    this.rows = [...items].sort((a, b) => rank(a) - rank(b));
    this.activeCount = items.filter(f => f.active).length;
    this.unknownCount = items.filter(f => f.state === 'Unknown').length;
  }

  @Output() toggle = new EventEmitter<void>();
  @Output() onlySelectedChange = new EventEmitter<boolean>();
  /** 点一行：选中它所属的作业，到右侧详情里处理 */
  @Output() pick = new EventEmitter<KernelDeviceTaskItem>();
  @Output() exportRun = new EventEmitter<ExportRangeEvent>();

  rows: KernelDeviceTaskItem[] = [];
  activeCount = 0;
  unknownCount = 0;

  readonly key = 'routes.device.kernelFlow.deviceTasks.';
  readonly columns = ['vehicle', 'taskNo', 'barcode', 'seq', 'kind', 'path', 'state', 'createdAt', 'startedAt', 'finishedAt', 'duration'];
  readonly exportActions = [
    { key: 'task', label: 'routes.device.kernelFlow.history.exportTasks' },
    { key: 'segment', label: 'routes.device.kernelFlow.history.exportSegments' }
  ];

  frameLabel(group: 'kinds' | 'states', value: string): string {
    return frameText(group, value, k => this.i18n.translate(k));
  }

  tone(state: string): PillTone {
    return STATE_TONES[state] ?? 'gray';
  }

  /** 当天只显示时分秒，跨天带上月日。 */
  time(value: string | null): string {
    if (!value) return '--';
    const full = stamp(value, true);
    return full.startsWith(stamp(new Date().toISOString(), true).slice(0, 10)) ? full.slice(11) : full.slice(5);
  }

  /** 已结束用接口给的用时；未结束的显示到现在已过去多久。 */
  used(f: KernelDeviceTaskItem): string {
    if (f.seconds != null) return formatDuration(f.seconds);
    return f.active ? formatDuration(calcElapsedSeconds(f.startedAt ?? f.createdAt)) + ' …' : '--';
  }
}
