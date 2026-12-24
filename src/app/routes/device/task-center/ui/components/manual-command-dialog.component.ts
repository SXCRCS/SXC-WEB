import { ChangeDetectionStrategy, ChangeDetectorRef, Component, Input, OnInit, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { NzAlertModule } from 'ng-zorro-antd/alert';
import { ActionButtonComponent, ActionResult } from '@app/shared/components/action-button/action-button.component';
import { NzButtonModule } from 'ng-zorro-antd/button';
import { NzIconModule } from 'ng-zorro-antd/icon';
import { NzInputModule } from 'ng-zorro-antd/input';
import { NzModalRef } from 'ng-zorro-antd/modal';
import { NzSelectModule } from 'ng-zorro-antd/select';
import { MANUAL_ACTION_LABELS } from '../../models/status-meta';
import type {
  CommandReceipt,
  KernelVehicleSummary,
  ManualActionType,
  ManualCommandRequest
} from '../../models/task-center.models';

export interface ManualCommandDialogData {
  vehicles: KernelVehicleSummary[];
  defaultVehicle?: number | null;
  defaultCell?: string | null;
  submitFn: (req: ManualCommandRequest) => Promise<CommandReceipt>;
}

const ACTIONS_REQUIRING_VEHICLE = new Set<ManualActionType>([
  'Move', 'PickUp', 'DropOff', 'Reset', 'SelfRecover',
  'PauseDispatch', 'ResumeDispatch', 'Disable', 'Enable', 'RegisterPosition'
]);
const ACTIONS_REQUIRING_CELL = new Set<ManualActionType>([
  'Move', 'QuarantineCell', 'ReleaseCell'
]);

@Component({
  selector: 'app-manual-command-dialog',
  standalone: true,
  imports: [FormsModule, NzAlertModule, ActionButtonComponent, NzButtonModule, NzIconModule, NzInputModule, NzSelectModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="dlg-wrap">
      <header class="dlg-head">
        <h3>手动调度指令</h3>
        <button nz-button nzType="text" nzSize="small" type="button" aria-label="关闭" (click)="close()"><i nz-icon nzType="close"></i></button>
      </header>

      <div class="dlg-body">
        <div class="field">
          <label>指令类型</label>
          <nz-select [(ngModel)]="action" (ngModelChange)="onActionChange()" [nzDisabled]="sending || locked">
            @for (opt of actionOptions; track opt.value) {
              <nz-option [nzValue]="opt.value" [nzLabel]="opt.label" />
            }
          </nz-select>
        </div>

        @if (needsVehicle) {
          <div class="field">
            <label>目标四向车</label>
            <nz-select nzShowSearch [(ngModel)]="vehicleId" nzPlaceHolder="选择车辆编号" [nzDisabled]="sending || locked">
              @for (v of vehicles; track v.rmsId) {
                <nz-option
                  [nzValue]="v.rmsId"
                  [nzLabel]="v.rmsId + ' 号车 (' + (v.currentCell || '--') + ' · ' + v.state + ')'" />
              }
            </nz-select>
          </div>
        }

        @if (needsCell) {
          <div class="field">
            <label>目标格号（格式 01-02-03）</label>
            <input nz-input [(ngModel)]="cell" placeholder="例如 03-12-08" [disabled]="sending || locked" />
          </div>
        }

        <div class="field">
          <label>操作原因</label>
          <input nz-input [(ngModel)]="reason" placeholder="填写调度调整原因" [disabled]="sending || locked" />
        </div>

        @if (feedback; as fb) {
          <nz-alert
            [nzType]="fb.outcome === 'ok' ? 'success' : fb.outcome === 'unconfirmed' ? 'warning' : 'error'"
            [nzMessage]="fb.message"
            nzShowIcon />
        }
      </div>

      <footer class="dlg-foot">
        <button nz-button [disabled]="sending" (click)="close()">{{ locked ? '关闭' : '取消' }}</button>
        @if (!locked) {
          <app-action-button label="确认下发" busyLabel="下发中" doneLabel="已下发" tone="primary" [disabled]="!canSubmit" [run]="submit" />
        }
      </footer>
    </div>
  `,
  styles: [`
    .dlg-wrap { padding: 4px; }
    .dlg-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 14px; }
    .dlg-head h3 { margin: 0; font-size: 16px; font-weight: 700; color: var(--app-text); }
    .dlg-body { display: flex; flex-direction: column; gap: 12px; }
    .field { display: flex; flex-direction: column; gap: 5px; }
    .field label { font-size: 12px; font-weight: 600; color: var(--app-text-2); }
    nz-select { width: 100%; }
    .dlg-foot { display: flex; justify-content: flex-end; gap: 8px; margin-top: 18px; }
  `]
})
export class ManualCommandDialogComponent implements OnInit {
  private readonly modal = inject(NzModalRef);
  private readonly cdr = inject(ChangeDetectorRef);

  @Input() data!: ManualCommandDialogData;

  readonly actionOptions: { value: ManualActionType; label: string }[] = (
    [
      'Move', 'PickUp', 'DropOff', 'Reset',
      'PauseDispatch', 'ResumeDispatch', 'Disable', 'Enable',
      'QuarantineCell', 'ReleaseCell', 'RegisterPosition', 'RegisterAllPositions'
    ] as ManualActionType[]
  ).map(value => ({ value, label: `${MANUAL_ACTION_LABELS[value]} (${value})` }));

  action: ManualActionType = 'Move';
  vehicleId: number | null = null;
  cell = '';
  reason = '';
  sending = false;
  locked = false;
  feedback: CommandReceipt | null = null;

  get vehicles(): KernelVehicleSummary[] {
    return this.data?.vehicles ?? [];
  }

  get needsVehicle(): boolean {
    return ACTIONS_REQUIRING_VEHICLE.has(this.action);
  }

  get needsCell(): boolean {
    return ACTIONS_REQUIRING_CELL.has(this.action);
  }

  get canSubmit(): boolean {
    if (this.needsVehicle && !this.vehicleId) return false;
    if (this.needsCell && !/^\d{1,3}-\d{1,3}-\d{1,3}$/.test(this.cell.trim())) return false;
    return true;
  }

  ngOnInit(): void {
    if (this.data?.defaultVehicle != null) this.vehicleId = this.data.defaultVehicle;
    if (this.data?.defaultCell) this.cell = this.data.defaultCell;
    this.cdr.markForCheck();
  }

  onActionChange(): void {
    this.feedback = null;
  }

  readonly submit = async (): Promise<ActionResult> => {
    if (this.locked || !this.canSubmit || !this.data?.submitFn) return 'cancelled';
    this.sending = true;
    this.feedback = null;
    try {
      const receipt = await this.data.submitFn({
        action: this.action,
        vehicle: this.needsVehicle && this.vehicleId != null ? this.vehicleId : undefined,
        cell: this.needsCell ? this.cell.trim() : undefined,
        reason: this.reason.trim() || `调度工作台手动执行 ${this.action}`
      });
      this.feedback = receipt;
      if (receipt.outcome === 'ok') {
        this.locked = true;
        setTimeout(() => this.modal.close(true), 600);
        return 'done';
      }
      this.locked = receipt.outcome === 'unconfirmed';
      return 'failed';
    } finally {
      this.sending = false;
      this.cdr.markForCheck();
    }
  };

  close(): void {
    this.modal.close(this.locked);
  }
}
