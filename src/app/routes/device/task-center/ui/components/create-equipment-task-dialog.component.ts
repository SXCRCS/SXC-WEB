import { ChangeDetectionStrategy, ChangeDetectorRef, Component, Input, inject } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { NzFormModule } from 'ng-zorro-antd/form';
import { NzInputModule } from 'ng-zorro-antd/input';
import { NzModalRef } from 'ng-zorro-antd/modal';
import { NzSelectModule } from 'ng-zorro-antd/select';
import { NzSwitchModule } from 'ng-zorro-antd/switch';
import type { KernelVehicleSummary } from '../../models/task-center.models';
import { SmartActionBtnComponent } from '../controls/smart-action-btn.component';

export interface CreateEquipmentTaskDialogData {
  devices: string[];
  /** 手动换层选车用：内核管理的四向车（不在普通设备列表里） */
  loadVehicles: () => Promise<KernelVehicleSummary[]>;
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
  { group: 'railCar', label: '单叉轨道车 · 移动 (RgvMove)', value: 'RgvMove' },
  { group: 'railCar', label: '单叉轨道车 · 取货 (RgvPickup)', value: 'RgvPickup' },
  { group: 'railCar', label: '单叉轨道车 · 放货 (RgvSend)', value: 'RgvSend' }
] as const;

const CHANGE_LAYER_TYPE = 'ElevatorChangeLayer';
/** 格码格式：层-排-列，各两位（同 WCS_CELL.cell_code） */
const CELL_CODE = /^\s*\d{2}-\d{2}-\d{2}\s*$/;
/** 手动换层可选目标层（托盘库 1~11 层） */
const LAYERS = Array.from({ length: 11 }, (_, i) => i + 1);

@Component({
  selector: 'app-create-equipment-task-dialog',
  standalone: true,
  imports: [ReactiveFormsModule, NzFormModule, NzInputModule, NzSelectModule, NzSwitchModule, SmartActionBtnComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="dlg-wrap">
      <div class="dlg-head">
        <div class="dlg-title-row">
          <h3 class="dlg-title">下发固定设备指令</h3>
          <span class="dlg-badge">L2 PLC</span>
        </div>
        <p class="hint">仅针对输送线 / 提升机 / 单叉轨道车；四向车调度请使用调度工作台「人工指令」。</p>
      </div>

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

        @if (isChangeLayer) {
          <nz-form-item>
            <nz-form-label nzRequired>换层车辆</nz-form-label>
            <nz-form-control nzErrorTip="请选择四向车">
              <nz-select
                nzShowSearch
                formControlName="device"
                nzPlaceHolder="选择四向车"
                [nzLoading]="vehiclesLoading"
                [nzNotFoundContent]="vehiclesFailed ? '读取车辆失败，请关闭对话框后重试' : '没有内核管理的四向车'">
                @for (v of vehicles; track v.rmsId) {
                  <nz-option
                    [nzValue]="'' + v.rmsId"
                    [nzLabel]="v.rmsId + ' 号车 (' + (v.currentCell || '--') + ' · ' + v.state + ')'" />
                }
              </nz-select>
            </nz-form-control>
          </nz-form-item>
        } @else {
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
        }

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

        @if (isChangeLayer) {
          <div class="info-note">不指定目标格时，系统按层均衡的选点规则在目标层选停车格（离提升机最近的空闲自由避让点）。</div>
          <nz-form-item>
            <div class="switch-row">
              <span class="switch-label">人工指定目标格</span>
              <nz-switch nzSize="small" formControlName="manualCell" />
            </div>
          </nz-form-item>
          @if (form.value.manualCell) {
            <nz-form-item>
              <nz-form-label nzRequired>目标格</nz-form-label>
              <nz-form-control nzErrorTip="请按 03-12-08 的格式填写目标格码">
                <input nz-input formControlName="destination" placeholder="例如 03-12-08（第一段是层号）" />
              </nz-form-control>
            </nz-form-item>
          } @else {
            <nz-form-item>
              <nz-form-label nzRequired>目标层</nz-form-label>
              <nz-form-control nzErrorTip="请选择目标层">
                <nz-select formControlName="layer" nzPlaceHolder="选择目标层">
                  @for (l of layers; track l) {
                    <nz-option [nzValue]="l" [nzLabel]="l + ' 层'" />
                  }
                </nz-select>
              </nz-form-control>
            </nz-form-item>
          }
        } @else if (showCoords) {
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
          <app-smart-action-btn
            label="取消"
            tone="default"
            [disabled]="saving"
            (clicked)="modal.close(false)" />
          <app-smart-action-btn
            label="确认下发"
            loadingLabel="下发中…"
            icon="send"
            tone="primary"
            [state]="saving ? 'loading' : 'idle'"
            (clicked)="submit()" />
        </div>
      </form>
    </div>
  `,
  styles: [`
    .dlg-wrap { padding: 2px 2px 0; }
    .dlg-head {
      padding-bottom: 12px;
      margin-bottom: 14px;
      border-bottom: 1px solid var(--app-border-split);
    }
    .dlg-title-row {
      display: flex;
      align-items: center;
      gap: 8px;
      margin-bottom: 4px;
    }
    .dlg-title { margin: 0; font-size: 16px; font-weight: 700; color: var(--app-text); }
    .dlg-badge {
      padding: 1px 8px;
      border-radius: 999px;
      font-size: 11px;
      font-weight: 700;
      color: var(--app-primary);
      background: var(--app-primary-bg);
      border: 1px solid var(--app-primary-border);
    }
    .hint { margin: 0; font-size: 12px; line-height: 1.5; color: var(--app-text-3); }
    .info-note {
      margin: 0 0 12px;
      padding: 8px 10px;
      border-radius: 8px;
      background: var(--app-primary-bg);
      border: 1px solid var(--app-primary-border);
      font-size: 12px;
      line-height: 1.45;
      color: var(--app-text-2);
    }
    .switch-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 7px 10px;
      border-radius: 8px;
      background: var(--app-bg-table-header);
      border: 1px solid var(--app-border-split);
    }
    .switch-label { font-size: 13px; font-weight: 500; color: var(--app-text); }
    nz-form-item { margin-bottom: 14px; }
    nz-select { width: 100%; }
    .two-cols { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
    .dlg-foot {
      display: flex;
      justify-content: flex-end;
      gap: 8px;
      margin-top: 16px;
      padding-top: 14px;
      border-top: 1px solid var(--app-border-split);
    }
  `]
})
export class CreateEquipmentTaskDialogComponent {
  readonly modal = inject(NzModalRef);
  private readonly fb = inject(FormBuilder);
  private readonly cdr = inject(ChangeDetectorRef);

  @Input() data!: CreateEquipmentTaskDialogData;
  readonly options = TYPE_GROUPS;
  readonly layers = LAYERS;

  saving = false;
  vehicles: KernelVehicleSummary[] = [];
  vehiclesLoading = false;
  vehiclesFailed = false;
  private wasChangeLayer = false;
  readonly form = this.fb.group({
    type: ['ConveyorForward', [Validators.required]],
    device: ['', [Validators.required]],
    forward: [''],
    original: [''],
    destination: [''],
    barcode: [''],
    /** 手动换层：开 = 人工填目标格；关（默认）= 只选目标层，系统选停车格 */
    manualCell: [false],
    layer: [null as number | null]
  });

  constructor() {
    // 手动换层的必填项随类型 / 开关切换：关时目标层必填，开时目标格码必填；其他类型不校验这两项
    this.form.controls.type.valueChanges.subscribe(type => {
      this.syncChangeLayerValidators();
      const changeLayer = type === CHANGE_LAYER_TYPE;
      if (changeLayer === this.wasChangeLayer) return;
      // 换层选的是车、其他指令选的是设备，两边编号不通用，切换时清掉已选的
      this.wasChangeLayer = changeLayer;
      this.form.controls.device.reset('');
      if (changeLayer) void this.loadVehicles();
    });
    this.form.controls.manualCell.valueChanges.subscribe(() => this.syncChangeLayerValidators());
  }

  get isChangeLayer(): boolean {
    return this.form.value.type === CHANGE_LAYER_TYPE;
  }

  private async loadVehicles(): Promise<void> {
    if (this.vehiclesLoading) return;
    this.vehiclesLoading = true;
    this.vehiclesFailed = false;
    try {
      this.vehicles = await this.data.loadVehicles();
    } catch {
      this.vehicles = [];
      this.vehiclesFailed = true;
    } finally {
      this.vehiclesLoading = false;
      this.cdr.markForCheck();
    }
  }

  private syncChangeLayerValidators(): void {
    const { destination, layer, type, manualCell } = this.form.controls;
    const changeLayer = type.value === CHANGE_LAYER_TYPE;
    destination.setValidators(changeLayer && manualCell.value ? [Validators.required, Validators.pattern(CELL_CODE)] : []);
    layer.setValidators(changeLayer && !manualCell.value ? [Validators.required] : []);
    destination.updateValueAndValidity({ emitEvent: false });
    layer.updateValueAndValidity({ emitEvent: false });
  }

  get currentGroup(): string {
    const t = String(this.form.value.type || '');
    return TYPE_GROUPS.find(o => o.value === t)?.group || 'conveyor';
  }

  get showForward(): boolean {
    return this.currentGroup === 'conveyor';
  }

  get showCoords(): boolean {
    return this.currentGroup === 'railCar';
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
      const changeLayer = v.type === CHANGE_LAYER_TYPE;
      // 手动换层：开关关时 destination 只填层号（后端按目标层转内核系统选停车格），开时填目标格码；起始坐标不用
      const destination = changeLayer
        ? (v.manualCell ? String(v.destination || '').trim() : String(v.layer ?? ''))
        : String(v.destination || '');
      const ok = await this.data?.submitFn({
        type: String(v.type || ''),
        device: String(v.device || ''),
        forward: String(v.forward || ''),
        original: changeLayer ? '' : String(v.original || ''),
        destination,
        barcode: String(v.barcode || '')
      });
      if (ok) this.modal.close(true);
    } finally {
      this.saving = false;
      this.cdr.markForCheck();
    }
  }
}
