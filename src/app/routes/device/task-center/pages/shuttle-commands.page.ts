import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { ShuttleCommandStore } from '../stores/shuttle-command.store';
import { DeviceTaskTableComponent } from '../ui/components/device-task-table.component';

/** 任务中心 · 四向车指令：四向车分段设备指令（device_task 实时 / device_task_his 历史）。 */
@Component({
  selector: 'app-shuttle-commands-page',
  standalone: true,
  providers: [ShuttleCommandStore],
  imports: [TranslatePipe, DeviceTaskTableComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './shuttle-commands.page.html',
  styleUrls: ['./shuttle-commands.page.scss']
})
export class ShuttleCommandsPage {
  readonly store = inject(ShuttleCommandStore);
  readonly key = 'shuttleCommands.';
}
