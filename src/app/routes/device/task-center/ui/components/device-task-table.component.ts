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

/** 表头列顺序，同时用作排序的列键。 */
const COLUMNS = [
  'vehicle', 'taskNo', 'barcode', 'routeId', 'seq', 'kind', 'path', 'axis', 'state', 'active', 'wireCommandId',
  'createdAt', 'startedAt', 'finishedAt', 'duration'
] as const;

type ColumnKey = (typeof COLUMNS)[number];
type SortDir = 'asc' | 'desc';
/** 排序值：数字按数值比，字符串按自然序比，空值始终排最后。 */
type SortValue = string | number | null;

/** 置顶级别：结果未知在前，其次途中，最后已结束。 */
function defaultRank(f: KernelDeviceTaskItem): number {
  return !f.active ? 2 : f.state === 'Unknown' ? 0 : 1;
}

/** 比较两个排序值；空值不论升降序都排在最后。 */
function compareValues(a: SortValue, b: SortValue, direction: 1 | -1): number {
  if (a == null && b == null) return 0;
  if (a == null) return 1;
  if (b == null) return -1;
  const order = typeof a === 'number' && typeof b === 'number'
    ? a - b
    : String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: 'base' });
  return direction * order;
}

/** 四向车设备指令（device_task / device_task_his）明细表：按路线成组、组内按段序，有未完成指令的路线置顶，结果未知的标红；点表头可排序。 */
@Component({
  selector: 'app-device-task-table',
  standalone: true,
  imports: [TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <table>
      <thead>
        <tr>
          @for (c of columns; track c) {
            <th [attr.aria-sort]="ariaSort(c)">
              <button type="button" [attr.title]="sortHint(c) | translate" (click)="toggleSort(c)">
                {{ key + c | translate }}<span class="sort-arrow" [class.on]="sortColumn === c" aria-hidden="true">{{ sortMark(c) }}</span>
              </button>
            </th>
          }
        </tr>
      </thead>
      <tbody>
        @for (f of rows; track f.taskId) {
          <tr [class.shaded]="shaded.has(f.taskId)" [class.active]="f.active" [class.unknown]="f.state === 'Unknown'" [class.selected]="f.jobId != null && f.jobId === selectedJob"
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
    th { position: sticky; top: 0; z-index: 1; padding: 0; background: var(--app-bg-table-header); color: var(--app-text-2); font-weight: 600; }
    th button { display: flex; align-items: center; gap: 4px; width: 100%; padding: 5px 10px; border: 0; border-radius: 0; background: transparent; color: inherit; font: inherit; text-align: left; white-space: nowrap; cursor: pointer; }
    th button:hover { color: var(--app-text); }
    th button:focus-visible { outline: 2px solid var(--app-primary); outline-offset: -2px; }
    .sort-arrow { font-size: 10px; line-height: 1; color: var(--app-text-3); opacity: 0; transition: opacity .12s; }
    th:hover .sort-arrow, th button:focus-visible .sort-arrow, .sort-arrow.on { opacity: 1; }
    .sort-arrow.on { color: var(--app-primary); }
    tbody tr.pickable { cursor: pointer; }
    tbody tr.selected td { font-weight: 600; color: var(--app-primary); }
    tbody tr.shaded { background: color-mix(in srgb, var(--app-text) 6%, transparent); }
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
    this.items = items;
    this.applySort();
  }

  @Output() pick = new EventEmitter<KernelDeviceTaskItem>();

  rows: KernelDeviceTaskItem[] = [];
  /** 加深底色的行（taskId）：按当前显示顺序，路线每换一条就深浅交替。 */
  shaded = new Set<string>();

  readonly key = 'routes.device.kernelFlow.deviceTasks.';
  readonly columns = COLUMNS;
  readonly time = formatShortStamp;

  /** 当前排序列；为空时保持默认顺序（见 routeOrder）。 */
  sortColumn: ColumnKey | null = null;
  sortDir: SortDir = 'asc';

  private items: KernelDeviceTaskItem[] = [];

  /** 点表头：第一次升序，再点降序，第三次回到默认顺序。 */
  toggleSort(col: ColumnKey): void {
    if (this.sortColumn !== col) {
      this.sortColumn = col;
      this.sortDir = 'asc';
    } else if (this.sortDir === 'asc') {
      this.sortDir = 'desc';
    } else {
      this.sortColumn = null;
      this.sortDir = 'asc';
    }
    this.applySort();
  }

  ariaSort(col: ColumnKey): 'ascending' | 'descending' | 'none' {
    if (this.sortColumn !== col) return 'none';
    return this.sortDir === 'asc' ? 'ascending' : 'descending';
  }

  sortMark(col: ColumnKey): string {
    if (this.sortColumn !== col) return '↕';
    return this.sortDir === 'asc' ? '↑' : '↓';
  }

  /** 表头悬停提示的 i18n key。 */
  sortHint(col: ColumnKey): string {
    const suffix = this.sortColumn !== col ? 'sortHint' : this.sortDir === 'asc' ? 'sortAscHint' : 'sortDescHint';
    return this.key + suffix;
  }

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

  private applySort(): void {
    const rows = this.routeOrder();
    const col = this.sortColumn;
    const direction: 1 | -1 = this.sortDir === 'asc' ? 1 : -1;
    // 排序是稳定的：点表头排序时，值相同的行仍按路线、段序排
    this.rows = col ? rows.sort((a, b) => compareValues(this.sortValue(col, a), this.sortValue(col, b), direction)) : rows;
    let dark = false;
    this.shaded = new Set(this.rows.filter((f, i) => {
      if (i > 0 && f.routeId !== this.rows[i - 1].routeId) dark = !dark;
      return dark;
    }).map(f => f.taskId));
  }

  /** 默认顺序：同一路线的指令排在一起、按段序从小到大；路线之间，有未完成指令的在前，其余新下发的在前。 */
  private routeOrder(): KernelDeviceTaskItem[] {
    const routes = new Map<string, { rank: number; latest: number; rows: KernelDeviceTaskItem[] }>();
    for (const f of this.items) {
      const id = f.routeId || `task:${f.taskId}`;
      const route = routes.get(id) ?? { rank: 2, latest: 0, rows: [] };
      route.rank = Math.min(route.rank, defaultRank(f));
      route.latest = Math.max(route.latest, this.stamp(f.createdAt) ?? 0);
      route.rows.push(f);
      routes.set(id, route);
    }
    return [...routes.values()]
      .sort((a, b) => a.rank - b.rank || b.latest - a.latest)
      .flatMap(route => route.rows.sort((a, b) => a.seq - b.seq));
  }

  /** 每列的排序值；取界面展示的字段，时间按真实时刻、用时按真实秒数比较。 */
  private sortValue(col: ColumnKey, f: KernelDeviceTaskItem): SortValue {
    switch (col) {
      case 'vehicle': return f.rmsId;
      case 'taskNo': return f.taskNo || f.jobId || null;
      case 'barcode': return f.barcode || null;
      case 'routeId': return f.routeId || null;
      case 'seq': return f.seq;
      case 'kind': return this.frameLabel('kinds', f.kind);
      case 'path': {
        const from = f.fromCell || '';
        const to = f.toCell || '';
        return from || to ? `${from}→${to}` : null;
      }
      case 'axis': return f.axis;
      case 'state': return this.frameLabel('states', f.state);
      case 'active': return f.active ? 1 : 0;
      case 'wireCommandId': return f.wireCommandId || null;
      case 'createdAt': return this.stamp(f.createdAt);
      case 'startedAt': return this.stamp(f.startedAt);
      case 'finishedAt': return this.stamp(f.finishedAt);
      case 'duration': return this.seconds(f);
    }
    return null;
  }

  private stamp(value: string | null): number | null {
    if (!value) return null;
    const ms = Date.parse(value);
    return Number.isFinite(ms) ? ms : null;
  }

  private seconds(f: KernelDeviceTaskItem): number | null {
    if (f.seconds != null) return f.seconds;
    return f.active ? calcElapsedSeconds(f.startedAt ?? f.createdAt) : null;
  }
}
