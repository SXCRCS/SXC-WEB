import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { DialogService } from '@app/core/services/dialog.service';
import { NzAlertModule } from 'ng-zorro-antd/alert';
import { NzEmptyModule } from 'ng-zorro-antd/empty';
import { NzIconModule } from 'ng-zorro-antd/icon';
import { NzInputModule } from 'ng-zorro-antd/input';
import { NzPaginationModule } from 'ng-zorro-antd/pagination';
import { NzSelectModule } from 'ng-zorro-antd/select';
import { NzSwitchModule } from 'ng-zorro-antd/switch';
import { NzTableModule } from 'ng-zorro-antd/table';
import { KernelTaskApi } from '../api/kernel-task.api';
import { formatClockTime } from '../models/duration.util';
import { EquipmentTaskStore } from '../stores/equipment-task.store';
import {
  CreateEquipmentTaskDialogComponent,
  CreateEquipmentTaskDialogData
} from '../ui/components/create-equipment-task-dialog.component';
import { InlineConfirmBtnComponent } from '../ui/controls/inline-confirm-btn.component';
import { SmartActionBtnComponent } from '../ui/controls/smart-action-btn.component';

@Component({
  selector: 'app-equipment-tasks-page',
  standalone: true,
  providers: [EquipmentTaskStore],
  imports: [
    FormsModule,
    NzAlertModule,
    NzEmptyModule,
    NzIconModule,
    NzInputModule,
    NzPaginationModule,
    NzSelectModule,
    NzSwitchModule,
    NzTableModule,
    SmartActionBtnComponent,
    InlineConfirmBtnComponent
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './equipment-tasks.page.html',
  styleUrls: ['./equipment-tasks.page.scss']
})
export class EquipmentTasksPage {
  readonly store = inject(EquipmentTaskStore);
  private readonly dialog = inject(DialogService);
  private readonly kernelApi = inject(KernelTaskApi);

  readonly stateOptions = [
    { value: '', label: '全部状态' },
    { value: 'Created', label: '已创建' },
    { value: 'Ready', label: '就绪' },
    { value: 'ReadyAm', label: '等待放行' },
    { value: 'Sent', label: '已下发 PLC' },
    { value: 'Running', label: '运行中' },
    { value: 'Error', label: '异常' },
    { value: 'Completed', label: '已完成' }
  ];

  readonly clockStr = formatClockTime;

  openCreateDialog(): void {
    const data: CreateEquipmentTaskDialogData = {
      devices: this.store.devices(),
      loadVehicles: () => this.kernelApi.fetchVehicles(),
      submitFn: payload => this.store.create(payload)
    };
    void this.dialog.open(CreateEquipmentTaskDialogComponent, {
      width: '480px',
      disableClose: true,
      data
    });
  }
}
