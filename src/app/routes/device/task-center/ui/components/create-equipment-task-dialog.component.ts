import { ChangeDetectionStrategy, ChangeDetectorRef, Component, Input, inject } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { NzButtonModule } from 'ng-zorro-antd/button';
import { NzFormModule } from 'ng-zorro-antd/form';
import { NzInputModule } from 'ng-zorro-antd/input';
import { NzModalRef } from 'ng-zorro-antd/modal';
import { NzSelectModule } from 'ng-zorro-antd/select';

export interface CreateEquipmentTaskDialogData {
  devices: string[];
  submitFn: (payload: {
    type: string;
    device: string;
    forward?: string;
    original?: string;
    destination?: string;
    barcode?: string;
  }) => Promise<boolean>;
}

const TYPE_GROUPS = [
  { group: 'conveyor', label: '输送线 · 正转 (ConveyorForward)', value: 'ConveyorForward' },
  { group: 'conveyor', label: '输送线 · 反转 (ConveyorReverse)', value: 'ConveyorReverse' },
  { group: 'conveyor', label: '输送线 · 发送 (ConveyorSend)', value: 'ConveyorSend' },
  { group: 'elevator', label: '提升机 · 换层 (ElevatorChangeLayer)', value: 'ElevatorChangeLayer' },
  { group: 'elevator', label: '提升机 · 取货 (ElevatorPickup)', value: 'ElevatorPickup' },
  { group: 'elevator', label: '提升机 · 放货 (ElevatorSend)', value: 'ElevatorSend' },
  { group: 'railCar', label: '单叉轨道车 · 移动 (RgvMove)', value: 'RgvMove' },
  { group: 'railCar', label: '单叉轨道车 · 取货 (RgvPickup)', value: 'RgvPickup' },
  { group: 'railCar', label: '单叉轨道车 · 放货 (RgvSend)', value: 'RgvSend' }
] as const;

@Component({
  selector: 'app-create-equipment-task-dialog',
  standalone: true,
  imports: [ReactiveFormsModule, NzButtonModule, NzFormModule, NzInputModule, NzSelectModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="dlg-wrap">
      <h3 class="dlg-title">下发非四向车设备段指令 (L2 PLC)</h3>
      <p class="hint">仅针对输送线 / 提升机 / 单叉轨道车；四向车调度请使用调度工作台「手动指令」。</p>

      <form nz-form nzLayout="vertical" [formGroup]="form" (ngSubmit)="submit()">
        <nz-form-item>
          <nz-form-label nzRequired>指令类型</nz-form-label>
          <nz-form-control nzErrorTip="请选择指令类型">
            <nz-select formControlName="type" nzPlaceHolder="选择设备指令">
              @for (item of options; track item.value) {
                <nz-option [nzValue]="item.value" [nzLabel]="item.label" />
              }
            </nz-select>
          </nz-form-control>
        </nz-form-item>

        <nz-form-item>
          <nz-form-label nzRequired>执行设备编号</nz-form-label>
          <nz-form-control nzErrorTip="请选择或输入设备编号">
            <nz-select nzShowSearch formControlName="device" nzPlaceHolder="选择设备">
              @for (d of data?.devices ?? []; track d) {
                <nz-option [nzValue]="d" [nzLabel]="d" />
              }
            </nz-select>
          </nz-form-control>
        </nz-form-item>

        @if (showForward) {
          <nz-form-item>
            <nz-form-label>目的设备</nz-form-label>
            <nz-form-control>
              <nz-select nzShowSearch nzAllowClear formControlName="forward" nzPlaceHolder="选择目的站台">
                @for (d of data?.devices ?? []; track d) {
                  <nz-option [nzValue]="d" [nzLabel]="d" />
                }
              </nz-select>
            </nz-form-control>
          </nz-form-item>
        }

        @if (showCoords) {
          <div class="two-cols">
            <nz-form-item>
              <nz-form-label>起始坐标</nz-form-label>
              <nz-form-control><input nz-input formControlName="original" placeholder="01-02-03" /></nz-form-control>
            </nz-form-item>
            <nz-form-item>
              <nz-form-label>目标坐标</nz-form-label>
              <nz-form-control><input nz-input formControlName="destination" placeholder="02-02-03" /></nz-form-control>
            </nz-form-item>
          </div>
        }

        <nz-form-item>
          <nz-form-label>托盘条码（可选）</nz-form-label>
          <nz-form-control><input nz-input formControlName="barcode" placeholder="扫描或输入托盘条码" /></nz-form-control>
        </nz-form-item>

        <div class="dlg-foot">
          <button nz-button type="button" [disabled]="saving" (click)="modal.close(false)">取消</button>
          <button nz-button nzType="primary" type="submit" [nzLoading]="saving">确认下发</button>
        </div>
      </form>
    </div>
  `,
  styles: [`
    .dlg-wrap { padding: 4px; }
    .dlg-title { margin: 0 0 4px; font-size: 16px; font-weight: 700; color: var(--app-text); }
    .hint { margin: 0 0 12px; font-size: 12px; color: var(--app-text-3); }
    nz-select { width: 100%; }
    .two-cols { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
    .dlg-foot { display: flex; justify-content: flex-end; gap: 8px; margin-top: 8px; }
  `]
})
export class CreateEquipmentTaskDialogComponent {
  readonly modal = inject(NzModalRef);
  private readonly fb = inject(FormBuilder);
  private readonly cdr = inject(ChangeDetectorRef);

  @Input() data!: CreateEquipmentTaskDialogData;
  readonly options = TYPE_GROUPS;

  saving = false;
  readonly form = this.fb.group({
    type: ['ConveyorForward', [Validators.required]],
    device: ['', [Validators.required]],
    forward: [''],
    original: [''],
    destination: [''],
    barcode: ['']
  });

  get currentGroup(): string {
    const t = String(this.form.value.type || '');
    return TYPE_GROUPS.find(o => o.value === t)?.group || 'conveyor';
  }

  get showForward(): boolean {
    return this.currentGroup === 'conveyor';
  }

  get showCoords(): boolean {
    return this.currentGroup === 'elevator' || this.currentGroup === 'railCar';
  }

  async submit(): Promise<void> {
    if (this.saving) return;
    if (this.form.invalid) {
      Object.values(this.form.controls).forEach(c => { c.markAsDirty(); c.updateValueAndValidity(); });
      return;
    }
    this.saving = true;
    try {
      const v = this.form.value;
      const ok = await this.data?.submitFn({
        type: String(v.type || ''),
        device: String(v.device || ''),
        forward: String(v.forward || ''),
        original: String(v.original || ''),
        destination: String(v.destination || ''),
        barcode: String(v.barcode || '')
      });
      if (ok) this.modal.close(true);
    } finally {
      this.saving = false;
      this.cdr.markForCheck();
    }
  }
}
