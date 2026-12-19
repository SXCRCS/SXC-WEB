import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TranslatePipe } from '@ngx-translate/core';
import { DialogService } from '@app/core/services/dialog.service';
import { NzAlertModule } from 'ng-zorro-antd/alert';
import { calcElapsedSeconds, formatDuration } from '../models/duration.util';
import type { PillTone, ShuttleKindFilter, ShuttleTaskView } from '../models/task-center.models';
import { ShuttleWorkstationStore } from '../stores/shuttle-workstation.store';
import { DeviceTaskPanelComponent } from '../ui/components/device-task-panel.component';
import { EmbeddedFloorPreviewComponent } from '../ui/components/embedded-floor-preview.component';
import {
  ManualCommandDialogComponent,
  ManualCommandDialogData
} from '../ui/components/manual-command-dialog.component';
import { InspectorActionEvent, TaskInspectorComponent } from '../ui/components/task-inspector.component';
import { ExportRangeEvent } from '../ui/controls/export-range.component';
import { SmartActionBtnComponent } from '../ui/controls/smart-action-btn.component';

const TONE_COLORS: Record<PillTone, string> = {
  red: 'var(--app-error)',
  orange: 'var(--app-orange, #fa8c16)',
  purple: 'var(--app-purple)',
  cyan: 'var(--app-cyan)',
  green: 'var(--app-success)',
  blue: 'var(--app-primary)',
  gray: 'var(--app-text-3)'
};

/** 内核车辆状态（VehicleState）→ 胶囊色 */
const VEHICLE_TONES: Record<string, PillTone> = {
  Working: 'blue',
  Idle: 'green',
  Locating: 'purple',
  Maintenance: 'orange',
  Fault: 'red'
};

@Component({
  selector: 'app-shuttle-dispatch-page',
  standalone: true,
  providers: [ShuttleWorkstationStore],
  imports: [
    FormsModule,
    NzAlertModule,
    SmartActionBtnComponent,
    EmbeddedFloorPreviewComponent,
    TaskInspectorComponent,
    DeviceTaskPanelComponent,
    TranslatePipe
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './shuttle-dispatch.page.html',
  styleUrls: ['./shuttle-dispatch.page.scss']
})
export class ShuttleDispatchPage {
  readonly store = inject(ShuttleWorkstationStore);
  private readonly dialog = inject(DialogService);

  readonly kindChips: { key: ShuttleKindFilter; label: string }[] = [
    { key: 'all', label: '全部' },
    { key: 'alert', label: '异常/受阻' },
    { key: 'transport', label: '搬运' },
    { key: 'charge', label: '充电' },
    { key: 'manual', label: '人工移车' }
  ];

  /** 已完成的作业路线已释放（步数为 0），按满格显示。 */
  progressPct(row: ShuttleTaskView): number {
    if (row.severity === 'done') return 100;
    const total = row.lastStep ?? 0;
    return total > 0 ? Math.min(100, Math.round(((row.confirmedStep ?? 0) / total) * 100)) : 0;
  }

  progressText(row: ShuttleTaskView): string {
    if (row.lastStep) return `${row.confirmedStep ?? 0}/${row.lastStep}`;
    return row.severity === 'done' ? '完成' : '--';
  }

  vehicleTone(state: string): PillTone {
    return VEHICLE_TONES[state] ?? 'gray';
  }

  toneColor(tone: PillTone): string {
    return TONE_COLORS[tone];
  }

  /** 进行中按当前时间计时；已归档的截止到最后更新时间，避免耗时一直累加。 */
  elapsedText(row: ShuttleTaskView): string {
    const end = row.scope === 'History' && row.updatedAt ? Date.parse(row.updatedAt) : Date.now();
    return formatDuration(calcElapsedSeconds(row.startedAt, Number.isFinite(end) ? end : Date.now()));
  }

  onFloorVehicleInspect(vehicleId: string): void {
    const id = Number(vehicleId);
    const vehicle = this.store.vehicles().find(v => v.rmsId === id);
    if (vehicle) this.store.selectVehicle(vehicle);
  }

  openManualDialog(): void {
    const task = this.store.selectedTask();
    const data: ManualCommandDialogData = {
      vehicles: this.store.vehicles(),
      defaultVehicle: task?.assignedVehicle ?? null,
      defaultCell: task?.destCell ?? null,
      submitFn: req => this.store.runManualAction(`dialog:${req.action}:${req.vehicle ?? 'all'}`, req)
    };
    void this.dialog.open(ManualCommandDialogComponent, {
      width: '460px',
      disableClose: true,
      data
    });
  }

  exportHistory(ev: ExportRangeEvent): void {
    void this.store.exportHistory(ev.key as 'task' | 'segment', ev.from, ev.to);
  }

  handleInspectorAction(ev: InspectorActionEvent): void {
    const { action, task } = ev;
    if (action === 'RecoverFlow') {
      void this.store.runRecoverFlow(task);
      return;
    }
    void this.store.runManualAction(`${action}:${task.id}`, {
      action,
      vehicle: task.assignedVehicle ?? undefined,
      jobId: task.jobId ?? undefined,
      reason: `调度详情面板执行 ${action}`
    });
  }
}
