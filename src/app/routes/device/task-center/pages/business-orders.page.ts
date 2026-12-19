import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TranslatePipe } from '@ngx-translate/core';
import { DialogService } from '@app/core/services/dialog.service';
import { NzAlertModule } from 'ng-zorro-antd/alert';
import { NzEmptyModule } from 'ng-zorro-antd/empty';
import { NzIconModule } from 'ng-zorro-antd/icon';
import { NzInputModule } from 'ng-zorro-antd/input';
import { NzPaginationModule } from 'ng-zorro-antd/pagination';
import { NzSelectModule } from 'ng-zorro-antd/select';
import { NzTableModule } from 'ng-zorro-antd/table';
import { formatClockTime } from '../models/duration.util';
import { displaySteps, originLabels, stepClock, stepDuration, stepLabels } from '../models/flow.model';
import type { BusinessOrderItem } from '../models/task-center.models';
import { BUSINESS_PAGE_SIZES, BusinessOrderStore } from '../stores/business-order.store';
import {
  CreateOrderDialogComponent,
  CreateOrderDialogData
} from '../ui/components/create-order-dialog.component';
import { ExportRangeComponent } from '../ui/controls/export-range.component';
import { SmartActionBtnComponent } from '../ui/controls/smart-action-btn.component';

@Component({
  selector: 'app-business-orders-page',
  standalone: true,
  providers: [BusinessOrderStore],
  imports: [
    FormsModule,
    NzAlertModule,
    NzEmptyModule,
    NzIconModule,
    NzInputModule,
    NzPaginationModule,
    NzSelectModule,
    NzTableModule,
    SmartActionBtnComponent,
    ExportRangeComponent,
    TranslatePipe
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './business-orders.page.html',
  styleUrls: ['./business-orders.page.scss']
})
export class BusinessOrdersPage {
  readonly store = inject(BusinessOrderStore);
  private readonly dialog = inject(DialogService);

  readonly statusOptions = [
    { value: '', label: '全部状态' },
    { value: '0', label: '待处理 (0)' },
    { value: '7', label: '扫码/下发 (7)' },
    { value: '10', label: '已接收 (10)' },
    { value: '11', label: '执行中 (11)' },
    { value: '12', label: '车完成待回执 (12)' },
    { value: '999', label: '已完成 (999)' },
    { value: '900', label: '已取消 (900)' }
  ];

  readonly typeOptions = [
    { value: '', label: '全部类型' },
    { value: '1', label: '入库' },
    { value: '2', label: '出库' },
    { value: '3', label: '移库' },
    { value: '4', label: '越库' },
    { value: '5', label: '换层' }
  ];

  readonly exportActions = [{ key: 'control', label: 'routes.device.kernelFlow.history.exportControl' }];
  readonly pageSizeOptions = BUSINESS_PAGE_SIZES;
  readonly originLabels = originLabels;
  readonly stepLabels = stepLabels;
  readonly clockStr = formatClockTime;
  readonly stepTime = stepClock;
  readonly stepDur = stepDuration;

  traceSteps(order: BusinessOrderItem) {
    return order.flow ? displaySteps(order.flow) : [];
  }

  rowClass(row: BusinessOrderItem): string {
    const selected = this.store.selectedControlId() === row.controlId ? ' row-selected' : '';
    return `row-tone-${row.statusTone}${selected}`;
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
}
