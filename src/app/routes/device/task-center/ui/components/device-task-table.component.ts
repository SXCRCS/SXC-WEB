import { ChangeDetectionStrategy, Component, EventEmitter, Input, Output, booleanAttribute, inject } from '@angular/core';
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

/** 四向车设备指令（device_task / device_task_his）明细表：按同一路线号同色、路线间深浅循环交替；默认顺序见 routeOrder，结果未知标红；点表头可排序。 */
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
          <tr
            [class.shaded]="shaded.has(f.taskId)"
            [class.route-start]="routeStarts.has(f.taskId)"
            [class.vehicle-start]="timeline && !sortColumn && $index > 0 && rows[$index - 1].rmsId !== f.rmsId"
            [class.active]="f.active"
            [class.unknown]="f.state === 'Unknown'"
            [class.selected]="f.jobId != null && f.jobId === selectedJob"
            [class.pickable]="pickable"
            [attr.title]="pickable ? (key + 'pickHint' | translate) : null"
            (click)="pickable && pick.emit(f)">
            <td>
              @if (f.rmsId != null) {
                <span class="veh-chip">{{ f.rmsId }}</span>
              } @else { -- }
            </td>
            <td class="ids" [attr.title]="f.jobId"><b>{{ f.taskNo || '--' }}</b>@if (f.jobId) { <small>{{ f.jobId }}</small> }</td>
            <td class="mono">{{ f.barcode || '--' }}</td>
            <td class="ids route-cell" [attr.title]="f.routeId">{{ f.routeId || '--' }}</td>
            <td class="seq-cell">{{ f.seq }}</td>
            <td><span class="kind-tag">{{ frameLabel('kinds', f.kind) }}</span></td>
            <td class="mono path-cell">{{ f.fromCell || '--' }} <span class="arrow">→</span> {{ f.toCell || '--' }}</td>
            <td>
              @if (f.axis != null) {
                <span class="axis-tag" [class.sub]="f.axis === 1">{{ key + 'axes.' + f.axis | translate }}</span>
              } @else { -- }
            </td>
            <td><span [class]="'app-status small tone-' + tone(f.state)">{{ frameLabel('states', f.state) }}</span></td>
            <td><span class="active-flag" [class.on]="f.active">{{ key + (f.active ? 'activeOn' : 'activeOff') | translate }}</span></td>
            <td class="mono">{{ f.wireCommandId || '--' }}</td>
            <td class="mono time-cell">{{ time(f.createdAt) }}</td>
            <td class="mono time-cell">{{ time(f.startedAt) }}</td>
            <td class="mono time-cell">{{ time(f.finishedAt) }}</td>
            <td class="dur-cell">{{ used(f) }}</td>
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
    th, td { padding: 7px 10px; text-align: left; white-space: nowrap; border-bottom: 1px solid var(--app-border-split); }
    th { position: sticky; top: 0; z-index: 2; padding: 0; background: var(--app-bg-table-header); color: var(--app-text-2); font-weight: 650; border-bottom: 1px solid var(--app-border); }
    th button { display: flex; align-items: center; gap: 4px; width: 100%; padding: 8px 10px; border: 0; border-radius: 0; background: transparent; color: inherit; font: inherit; text-align: left; white-space: nowrap; cursor: pointer; }
    th button:hover { color: var(--app-text); }
    th button:focus-visible { outline: 2px solid var(--app-primary); outline-offset: -2px; }
    .sort-arrow { font-size: 10px; line-height: 1; color: var(--app-text-3); opacity: 0; transition: opacity .12s; }
    th:hover .sort-arrow, th button:focus-visible .sort-arrow, .sort-arrow.on { opacity: 1; }
    .sort-arrow.on { color: var(--app-primary); }

    // 同一路线号始终同色，路线之间深浅深浅循环交替
    tbody tr {
      background: var(--app-bg-card);
      transition: background .1s ease;
    }
    tbody tr td:first-child {
      box-shadow: inset 3px 0 0 color-mix(in srgb, var(--app-primary) 28%, transparent);
    }
    tbody tr.shaded {
      background: color-mix(in srgb, var(--app-primary) 9%, var(--app-bg-card));
    }
    tbody tr.shaded td:first-child {
      box-shadow: inset 3px 0 0 var(--app-primary);
    }
    :host-context(.theme-dark) tbody tr.shaded {
      background: color-mix(in srgb, var(--app-primary) 16%, var(--app-bg-card));
    }
    tbody tr.route-start td {
      border-top: 2px solid color-mix(in srgb, var(--app-primary) 24%, var(--app-border));
    }
    // 按车分组时，换车处的线更粗更深
    tbody tr.vehicle-start td { border-top: 3px solid color-mix(in srgb, var(--app-primary) 65%, var(--app-border)); }
    tbody tr:hover {
      background: color-mix(in srgb, var(--app-primary) 14%, var(--app-bg-card));
    }
    tbody tr.pickable { cursor: pointer; }
    tbody tr.selected td { font-weight: 600; color: var(--app-primary); }

    // 实时途中与结果未知保留更高优先级高亮
    tbody tr.active { background: var(--app-primary-bg); }
    tr.active td:first-child { box-shadow: inset 4px 0 0 var(--app-primary); }
    tbody tr.unknown { background: var(--app-error-bg); }
    tr.unknown td:first-child { box-shadow: inset 4px 0 0 var(--app-error); }

    .veh-chip {
      display: inline-flex;
      align-items: center;
      padding: 1px 7px;
      border-radius: 5px;
      background: var(--app-bg);
      border: 1px solid var(--app-border-split);
      font-weight: 700;
      font-size: 12px;
      color: var(--app-text);
    }
    .mono { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
    .time-cell { color: var(--app-text-2); }
    .route-cell { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-weight: 600; color: var(--app-text); }
    .seq-cell { font-weight: 600; color: var(--app-text-2); }
    .path-cell .arrow { color: var(--app-text-3); padding-inline: 2px; }
    .kind-tag {
      display: inline-flex;
      padding: 1px 6px;
      border-radius: 4px;
      background: var(--app-bg);
      border: 1px solid var(--app-border-split);
      color: var(--app-text);
      font-size: 11px;
      font-weight: 550;
    }
    .axis-tag {
      display: inline-flex;
      padding: 1px 6px;
      border-radius: 4px;
      background: var(--app-primary-bg);
      color: var(--app-info-text, var(--app-info));
      font-size: 11px;
      font-weight: 550;
      &.sub {
        background: color-mix(in srgb, var(--app-cyan) 12%, transparent);
        color: var(--app-cyan-text, var(--app-cyan));
      }
    }
    .active-flag {
      color: var(--app-text-3);
      font-size: 11px;
      &.on { color: var(--app-info-text, var(--app-info)); font-weight: 650; }
    }
    .dur-cell { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-weight: 600; color: var(--app-text); }
    .app-status.small { padding: 0 8px; font-size: 11px; line-height: 18px; }
    .ids { max-width: 196px; overflow: hidden; text-overflow: ellipsis; }
    .ids small { margin-left: 6px; font-size: 11px; color: var(--app-text-3); }
    .none { padding: 30px; text-align: center; color: var(--app-text-3); }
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
  /** 按车、按先后看（调度台用）：同一台车排在一起，车内早的在上、执行中的在最下面；不开时执行中的置顶、新的在上。 */
  @Input({ transform: booleanAttribute }) timeline = false;
  @Input() set tasks(items: KernelDeviceTaskItem[]) {
    this.items = items;
    this.applySort();
  }

  @Output() pick = new EventEmitter<KernelDeviceTaskItem>();

  rows: KernelDeviceTaskItem[] = [];
  /** 加深底色的行（taskId）：按路线号分配，同一路线始终同色、不同路线深浅循环交替。 */
  shaded = new Set<string>();
  /** 每段新路线分组的首行（用于加深顶部路线边界线）。 */
  routeStarts = new Set<string>();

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

  private routeKey(f: KernelDeviceTaskItem): string {
    return f.routeId || `task:${f.taskId}`;
  }

  private applySort(): void {
    const rows = this.routeOrder();
    const col = this.sortColumn;
    const direction: 1 | -1 = this.sortDir === 'asc' ? 1 : -1;
    // 排序是稳定的：点表头排序时，值相同的行仍按路线、段序排
    this.rows = col ? rows.sort((a, b) => compareValues(this.sortValue(col, a), this.sortValue(col, b), direction)) : rows;

    // 同一路线号始终复用同一深浅标记；新出现的路线号与上一行深浅交替
    const shadeByRoute = new Map<string, boolean>();
    const shaded = new Set<string>();
    const starts = new Set<string>();
    let prevShade = true;
    let prevRouteKey: string | null = null;

    for (const f of this.rows) {
      const rk = this.routeKey(f);
      let isDark = shadeByRoute.get(rk);
      if (isDark === undefined) {
        isDark = !prevShade;
        shadeByRoute.set(rk, isDark);
      }
      if (isDark) shaded.add(f.taskId);
      if (prevRouteKey !== null && rk !== prevRouteKey) {
        starts.add(f.taskId);
      }
      prevShade = isDark;
      prevRouteKey = rk;
    }

    this.shaded = shaded;
    this.routeStarts = starts;
  }

  /**
   * 默认顺序：同一路线的指令排在一起、按段序从小到大；路线之间，有未完成指令的在前，其余新下发的在前。
   * timeline 时先按车号分组，车内反过来：已完成的路线在上、早的在前，有未完成指令的路线在最下面。
   */
  private routeOrder(): KernelDeviceTaskItem[] {
    const routes = new Map<string, { vehicle: number | null; rank: number; latest: number; rows: KernelDeviceTaskItem[] }>();
    for (const f of this.items) {
      const id = this.routeKey(f);
      const route = routes.get(id) ?? { vehicle: f.rmsId, rank: 2, latest: 0, rows: [] };
      route.rank = Math.min(route.rank, defaultRank(f));
      route.latest = Math.max(route.latest, this.stamp(f.createdAt) ?? 0);
      route.rows.push(f);
      routes.set(id, route);
    }
    return [...routes.values()]
      .sort((a, b) => this.timeline
        ? compareValues(a.vehicle, b.vehicle, 1) || b.rank - a.rank || a.latest - b.latest
        : a.rank - b.rank || b.latest - a.latest)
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
