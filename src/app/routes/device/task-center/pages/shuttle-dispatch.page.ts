import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TranslatePipe } from '@ngx-translate/core';
import { DialogService } from '@app/core/services/dialog.service';
import { NzAlertModule } from 'ng-zorro-antd/alert';
import { calcElapsedSeconds, formatDuration } from '../models/duration.util';
import { stamp } from '../models/flow.model';
import { TASK_WAIT_KEY, stepText, vehicleText } from '../models/status-meta';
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

  progressPct(row: ShuttleTaskView): number {
    const total = row.lastStep ?? 0;
    return total > 0 ? Math.min(100, Math.round(((row.confirmedStep ?? 0) / total) * 100)) : 0;
  }

  progressText(row: ShuttleTaskView): string {
    return row.lastStep ? `${row.confirmedStep ?? 0}/${row.lastStep}` : '--';
  }

  readonly vehicleText = vehicleText;
  readonly stepText = stepText;
  readonly waitKey = TASK_WAIT_KEY;

  vehicleTone(state: string): PillTone {
    return VEHICLE_TONES[state] ?? 'gray';
  }

  toneColor(tone: PillTone): string {
    return TONE_COLORS[tone];
  }

  elapsedText(row: ShuttleTaskView): string {
    return formatDuration(calcElapsedSeconds(row.startedAt, Date.now()));
  }

  createdText(row: ShuttleTaskView): string {
    return stamp(row.createdAt, true);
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
    if (action === 'CompleteStep' || action === 'CompleteOrder') {
      void this.store.completeTask(`${action}:${task.id}`, task, action === 'CompleteOrder');
      return;
    }
    void this.store.runManualAction(`${action}:${task.id}`, {
      action,
      vehicle: task.assignedVehicle ?? undefined,
      jobId: task.jobId ?? undefined,
      cell: ev.cell,
      loaded: ev.loaded,
      reason: `调度详情面板执行 ${action}`
    });
  }
}
