import { ChangeDetectionStrategy, ChangeDetectorRef, Component, ElementRef, EventEmitter, Input, NgZone, Output, ViewChild, inject } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { NzIconModule } from 'ng-zorro-antd/icon';
import type { KernelDeviceTaskItem } from '../../models/task-center.models';
import { ExportRangeComponent, ExportRangeEvent } from '../controls/export-range.component';
import { DeviceTaskTableComponent } from './device-task-table.component';
import { ActionResult } from '@app/shared/components/action-button/action-button.component';
import { SegmentComponent, SegmentItemDirective } from '@app/shared/components/segment/segment.component';

const HEIGHT_KEY = 'taskCenter.deviceTaskPanel.height';
const MIN_HEIGHT = 120;

function storedHeight(): number | null {
  try {
    const v = Number(localStorage.getItem(HEIGHT_KEY));
    return Number.isFinite(v) && v >= MIN_HEIGHT ? v : null;
  } catch {
    return null;
  }
}

/** 每台车只留最后结束的一条指令，加正在执行的（含结果未知）。 */
function lastAndActive(items: KernelDeviceTaskItem[]): KernelDeviceTaskItem[] {
  const endedAt = (f: KernelDeviceTaskItem) => Date.parse(f.finishedAt ?? f.createdAt ?? '') || 0;
  const last = new Map<number | null, KernelDeviceTaskItem>();
  for (const f of items.filter(x => !x.active)) {
    const prev = last.get(f.rmsId);
    if (!prev || endedAt(f) > endedAt(prev)) last.set(f.rmsId, f);
  }
  return items.filter(f => f.active || last.get(f.rmsId) === f);
}

/** 调度台底部：四向车设备指令面板（可折叠、上边沿可拖拽调整高度），明细表见 DeviceTaskTableComponent。 */
@Component({
  selector: 'app-device-task-panel',
  standalone: true,
  imports: [TranslatePipe, NzIconModule, ExportRangeComponent, DeviceTaskTableComponent, SegmentComponent, SegmentItemDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <header>
      <button type="button" class="app-plain fold" [attr.aria-expanded]="expanded" (click)="toggle.emit()">
        <i nz-icon [nzType]="expanded ? 'down' : 'right'"></i>{{ key + 'title' | translate }}
      </button>
      @if (expanded) {
        <app-segment [value]="onlySelected" (valueChange)="onlySelectedChange.emit($event)">
          <button [appSegmentItem]="false">{{ key + 'all' | translate }}</button>
          <button [appSegmentItem]="true" [disabled]="!selectedLabel && !onlySelected">
            {{ key + 'onlySelected' | translate }}@if (selectedLabel) { ({{ selectedLabel }}) }
          </button>
        </app-segment>
        @if (earlierCount) {
          <button type="button" class="app-plain more" (click)="showAll = !showAll">{{ key + (showAll ? 'hideEarlier' : 'showEarlier') | translate: { count: earlierCount } }}</button>
        }
        @if (activeCount) { <span class="app-status small tone-blue">{{ key + 'unfinished' | translate }} {{ activeCount }}</span> }
        @if (unknownCount) { <span class="app-status small tone-red">{{ key + 'states.Unknown' | translate }} {{ unknownCount }}</span> }
      }
      <app-export-range [actions]="exportActions" [run]="exportRun" />
    </header>
    @if (expanded) {
      <div class="resize-grip" (pointerdown)="startResize($event)"></div>
      @if (error) { <div class="error-line">{{ 'routes.device.kernelFlow.deviceTasksLoadFailed' | translate }}{{ error }}</div> }
      <div #scroll class="scroll" [class.tail]="onlySelected && !table.sortColumn" [style.height.px]="height">
        <app-device-task-table #table timeline [tasks]="showAll ? tasks : recent" [loading]="loading" [supported]="supported" [selectedJob]="selectedJob" [pickable]="true" (pick)="pick.emit($event)" />
      </div>
    }
  `,
  styles: [`
    :host {
      position: relative;
      flex: none;
      display: flex;
      flex-direction: column;
      min-width: 0;
      border: 1px solid var(--app-border-split);
      border-radius: var(--app-shape-lg);
      corner-shape: var(--app-corner);
      background: var(--app-bg-card);
      box-shadow: var(--app-shadow);
      overflow: hidden;
    }
    header { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; padding: 6px 12px; }
    app-export-range { margin-left: auto; }
    .fold { display: inline-flex; align-items: center; gap: 6px; padding: 4px 0; font-size: 13px; font-weight: 700; }
    .error-line { padding: 0 12px 6px; font-size: 12px; color: var(--app-error); }
    .resize-grip { position: absolute; top: 0; left: 0; right: 0; height: 6px; cursor: ns-resize; z-index: 2; }
    .resize-grip:hover, :host(.resizing) .resize-grip { background: var(--app-primary-bg); box-shadow: inset 0 2px 0 var(--app-primary); }
    app-segment + .more { color: var(--app-primary); }
    // 只看当前作业时 column-reverse 让滚动条贴着底部（执行中的行在最下面），行数少时靠 margin-bottom 仍从顶部排起；看全部（按车分组）或点表头排序后从第一行看起
    .scroll { overflow: auto; border-top: 1px solid var(--app-border-split); }
    .scroll.tail { display: flex; flex-direction: column-reverse; }
    app-device-task-table { flex: none; margin-bottom: auto; }
  `]
})
export class DeviceTaskPanelComponent {
  private readonly zone = inject(NgZone);
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  @ViewChild('scroll') private scrollEl?: ElementRef<HTMLElement>;

  @Input() expanded = true;
  @Input() loading = false;
  @Input() supported = true;
  @Input() error = '';
  /** 是否只看当前选中的作业；selectedLabel 是选中作业的显示名（无选中时为空，按钮禁用） */
  @Input() onlySelected = false;
  @Input() selectedLabel: string | null = null;
  /** 当前选中的作业号，属于它的行高亮 */
  @Input() selectedJob: string | null = null;
  @Input() set tasks(items: KernelDeviceTaskItem[]) {
    this._tasks = items;
    this.activeCount = items.filter(f => f.active).length;
    this.unknownCount = items.filter(f => f.state === 'Unknown').length;
    this.recent = lastAndActive(items);
    this.earlierCount = items.length - this.recent.length;
  }
  get tasks(): KernelDeviceTaskItem[] {
    return this._tasks;
  }

  @Output() toggle = new EventEmitter<void>();
  @Output() onlySelectedChange = new EventEmitter<boolean>();
  /** 点一行：选中它所属的作业，到右侧详情里处理 */
  @Output() pick = new EventEmitter<KernelDeviceTaskItem>();
  @Input({ required: true }) exportRun: (range: ExportRangeEvent) => Promise<ActionResult>;

  private _tasks: KernelDeviceTaskItem[] = [];
  activeCount = 0;
  unknownCount = 0;
  /** 默认显示的行（见 lastAndActive）；earlierCount 是因此收起的条数 */
  recent: KernelDeviceTaskItem[] = [];
  earlierCount = 0;
  showAll = false;

  readonly key = 'routes.device.kernelFlow.deviceTasks.';
  height = storedHeight() ?? 240;
  readonly exportActions = [
    { key: 'task', label: 'routes.device.kernelFlow.history.exportTasks' },
    { key: 'segment', label: 'routes.device.kernelFlow.history.exportSegments' }
  ];

  /** 拖拽上边沿调整表格高度：拖动中直接改 DOM（zone 外），松手后写回并记住。 */
  startResize(ev: PointerEvent): void {
    const el = this.scrollEl?.nativeElement;
    if (!el || ev.button !== 0) return;
    ev.preventDefault();
    const startY = ev.clientY;
    const startH = el.offsetHeight;
    const max = Math.max(MIN_HEIGHT, Math.round(window.innerHeight * 0.7));
    const hostEl = this.host.nativeElement;
    let next = startH;
    this.zone.runOutsideAngular(() => {
      const move = (e: PointerEvent) => {
        next = Math.min(max, Math.max(MIN_HEIGHT, startH + startY - e.clientY));
        el.style.height = `${next}px`;
      };
      const up = () => {
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
        hostEl.classList.remove('resizing');
        this.zone.run(() => {
          this.height = next;
          this.cdr.markForCheck();
        });
        try {
          localStorage.setItem(HEIGHT_KEY, String(next));
        } catch {
          // 浏览器禁用存储时只在本次会话生效
        }
      };
      hostEl.classList.add('resizing');
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', up);
    });
  }
}
