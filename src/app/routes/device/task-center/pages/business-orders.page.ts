import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TranslatePipe } from '@ngx-translate/core';
import { DialogService } from '@app/core/services/dialog.service';
import { NzAlertModule } from 'ng-zorro-antd/alert';
import { NzButtonModule } from 'ng-zorro-antd/button';
import { NzIconModule } from 'ng-zorro-antd/icon';
import { NzInputModule } from 'ng-zorro-antd/input';
import { NzPaginationModule } from 'ng-zorro-antd/pagination';
import { NzSelectModule } from 'ng-zorro-antd/select';
import { NzTableModule } from 'ng-zorro-antd/table';
import { formatClockTime } from '../models/duration.util';
import { activeTask, stepLabels } from '../models/flow.model';
import type { FlowTask } from '../models/flow.model';
import { TASK_STATE_TONE } from '../models/status-meta';
import type { BusinessOrderItem } from '../models/task-center.models';
import { BUSINESS_PAGE_SIZES, BusinessOrderStore } from '../stores/business-order.store';
import { RouteTrackStore } from '../stores/route-track.store';
import { RouteMiniMapComponent } from '../ui/components/route-mini-map.component';
import { OrderTasksComponent } from '../ui/components/order-tasks.component';
import { TraceStepsComponent } from '../ui/components/trace-steps.component';
import {
  CreateOrderDialogComponent,
  CreateOrderDialogData
} from '../ui/components/create-order-dialog.component';
import { MockWmsTaskDialogComponent } from '../ui/components/mock-wms-task-dialog.component';
import { instructionTypeKey } from '../../device-core/instruction.config';
import { FlowRowsDirective } from '@app/shared/directives/flow-rows.directive';
import { ActionButtonComponent } from '@app/shared/components/action-button/action-button.component';

@Component({
  selector: 'app-business-orders-page',
  standalone: true,
  providers: [BusinessOrderStore, RouteTrackStore],
  imports: [
    FormsModule,
    NzAlertModule,
    NzButtonModule,
    NzIconModule,
    NzInputModule,
    NzPaginationModule,
    NzSelectModule,
    NzTableModule,
    ActionButtonComponent,
    FlowRowsDirective,
    OrderTasksComponent,
    RouteMiniMapComponent,
    TraceStepsComponent,
    TranslatePipe
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './business-orders.page.html',
  styleUrls: ['./business-orders.page.scss']
})
export class BusinessOrdersPage {
  readonly store = inject(BusinessOrderStore);
  readonly track = inject(RouteTrackStore);
  private readonly dialog = inject(DialogService);

  readonly statusOptions = [
    { value: '', label: '全部状态' },
    { value: '0', label: '待处理 (0)' },
    { value: '7', label: '扫码/下发 (7)' },
    { value: '10', label: '已接收 (10)' },
    { value: '11', label: '执行中 (11)' },
    { value: '12', label: '车完成待回执 (12)' },
    { value: '999', label: '完成时间待核 (999)' }
  ];

  readonly typeOptions = [
    { value: '', label: '全部类型' },
    { value: '1', label: '入库' },
    { value: '2', label: '出库' },
    { value: '3', label: '移库' },
    { value: '4', label: '越库' },
    { value: '5', label: '换层' }
  ];

  readonly pageSizeOptions = BUSINESS_PAGE_SIZES;
  readonly taskTones = TASK_STATE_TONE;
  readonly stateLabels = stepLabels;
  readonly typeKey = instructionTypeKey;
  readonly clockStr = formatClockTime;

  rowClass(row: BusinessOrderItem): string {
    const selected = this.store.selectedControlId() === row.controlId ? ' row-selected' : '';
    return `row-tone-${row.statusTone}${selected}`;
  }

  /** 子任务做完几个、现在走到哪个；还没拆分时返回 null */
  progress(row: BusinessOrderItem): { done: number; total: number; active: FlowTask | undefined } | null {
    const tasks = row.flow?.tasks;
    if (!tasks?.length) return null;
    return { done: tasks.filter(t => t.state === 'Done').length, total: tasks.length, active: activeTask(tasks) };
  }

  openCreateDialog(): void {
    const data: CreateOrderDialogData = {
      submitFn: (device, barcode) => this.store.createOrder(device, barcode)
    };
    void this.dialog.open(CreateOrderDialogComponent, {
      width: '420px',
      disableClose: true,
      data
    });
  }

  openMockWmsDialog(): void {
    void this.dialog.open(MockWmsTaskDialogComponent, {
      width: '780px',
      disableClose: true,
      data: this.store.buildMockWmsDialogData()
    });
  }
}
