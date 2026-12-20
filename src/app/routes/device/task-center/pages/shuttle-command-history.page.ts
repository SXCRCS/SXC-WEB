import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { ShuttleCommandHistoryStore } from '../stores/shuttle-command-history.store';
import { DeviceTaskTableComponent } from '../ui/components/device-task-table.component';

/** 任务中心 · 四向车指令记录：已结束的四向车分段设备指令（device_task_his）。 */
@Component({
  selector: 'app-shuttle-command-history-page',
  standalone: true,
  providers: [ShuttleCommandHistoryStore],
  imports: [TranslatePipe, DeviceTaskTableComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './shuttle-command-history.page.html',
  styleUrls: ['./shuttle-commands.page.scss']
})
export class ShuttleCommandHistoryPage {
  readonly store = inject(ShuttleCommandHistoryStore);
  readonly key = 'shuttleCommandHistory.';
}
