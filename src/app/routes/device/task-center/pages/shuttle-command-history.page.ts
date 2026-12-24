import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TranslatePipe } from '@ngx-translate/core';
import { NzButtonModule } from 'ng-zorro-antd/button';
import { NzIconModule } from 'ng-zorro-antd/icon';
import { NzInputModule } from 'ng-zorro-antd/input';
import { NzSelectModule } from 'ng-zorro-antd/select';
import { NzTooltipModule } from 'ng-zorro-antd/tooltip';
import { DateRangeComponent } from '@app/shared/components/date/date-range.component';
import { ActionButtonComponent, ActionResult } from '@app/shared/components/action-button/action-button.component';
import { ShuttleCommandHistoryStore } from '../stores/shuttle-command-history.store';
import { DeviceTaskTableComponent } from '../ui/components/device-task-table.component';
import { VehicleDurationChartComponent } from '../ui/components/vehicle-duration-chart.component';

/** 任务中心 · 四向车指令记录：多条件筛选 + 路线深浅交替着色 + 每车作业时长多折线图。 */
@Component({
  selector: 'app-shuttle-command-history-page',
  standalone: true,
  providers: [ShuttleCommandHistoryStore],
  imports: [
    TranslatePipe,
    NzButtonModule,
    NzIconModule,
    FormsModule,
    NzInputModule,
    NzSelectModule,
    NzTooltipModule,
    DateRangeComponent,
    ActionButtonComponent,
    DeviceTaskTableComponent,
    VehicleDurationChartComponent
  ],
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

  readonly reload = async (): Promise<ActionResult> => {
    const [list, chart] = await Promise.all([this.listResult(), this.reloadChart()]);
    return list === 'done' && chart === 'done' ? 'done' : 'failed';
  };

  readonly reloadChart = async (): Promise<ActionResult> => {
    await this.store.loadChart();
    return this.store.chartError() ? 'failed' : 'done';
  };

  readonly exportRows = (): Promise<ActionResult> => this.store.exportFiltered();

  private async listResult(): Promise<ActionResult> {
    await this.store.refresh();
    return this.store.error() ? 'failed' : 'done';
  }
}
