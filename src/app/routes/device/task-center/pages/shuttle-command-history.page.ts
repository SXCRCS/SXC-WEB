import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { ShuttleCommandHistoryStore } from '../stores/shuttle-command-history.store';
import { DeviceTaskTableComponent } from '../ui/components/device-task-table.component';
import { VehicleDurationChartComponent } from '../ui/components/vehicle-duration-chart.component';

/** 任务中心 · 四向车指令记录：多条件筛选 + 路线深浅交替着色 + 每车作业时长多折线图。 */
@Component({
  selector: 'app-shuttle-command-history-page',
  standalone: true,
  providers: [ShuttleCommandHistoryStore],
  imports: [TranslatePipe, DeviceTaskTableComponent, VehicleDurationChartComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './shuttle-command-history.page.html',
  styleUrls: ['./shuttle-command-history.page.scss']
})
export class ShuttleCommandHistoryPage {
  readonly store = inject(ShuttleCommandHistoryStore);
  readonly key = 'shuttleCommandHistory.';
  readonly dtKey = 'routes.device.kernelFlow.deviceTasks.';

  readonly kindOptions = ['Straight', 'Wait', 'InPlace', 'PickUp', 'DropOff'];
  readonly stateOptions = ['Completed', 'Cancelled', 'Unknown', 'Accepted', 'Sent'];
}
