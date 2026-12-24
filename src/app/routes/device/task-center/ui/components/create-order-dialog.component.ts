import { ChangeDetectionStrategy, ChangeDetectorRef, Component, Input, inject } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { NzButtonModule } from 'ng-zorro-antd/button';
import { NzFormModule } from 'ng-zorro-antd/form';
import { NzInputModule } from 'ng-zorro-antd/input';
import { NzModalRef } from 'ng-zorro-antd/modal';
import { ActionButtonComponent, ActionResult } from '@app/shared/components/action-button/action-button.component';

export interface CreateOrderDialogData {
  submitFn: (device: string, barcode: string) => Promise<boolean>;
}

@Component({
  selector: 'app-create-order-dialog',
  standalone: true,
  imports: [ReactiveFormsModule, NzButtonModule, NzFormModule, NzInputModule, ActionButtonComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="dlg-wrap">
      <h3 class="dlg-title">新建业务控制单 (L1)</h3>
      <form nz-form nzLayout="vertical" [formGroup]="form">
        <nz-form-item>
          <nz-form-label nzRequired>请求站台 / 设备编号</nz-form-label>
          <nz-form-control nzErrorTip="请输入设备编号">
            <input nz-input formControlName="device" placeholder="例如 12001" (keydown.enter)="submit()" />
          </nz-form-control>
        </nz-form-item>

        <nz-form-item>
          <nz-form-label nzRequired>托盘条码</nz-form-label>
          <nz-form-control nzErrorTip="请输入托盘条码">
            <input nz-input formControlName="barcode" placeholder="例如 P20260001" (keydown.enter)="submit()" />
          </nz-form-control>
        </nz-form-item>

        <div class="dlg-foot">
          <button nz-button type="button" [disabled]="saving" (click)="modal.close(false)">取消</button>
          <app-action-button label="确认下发" busyLabel="下发中" doneLabel="已下发" tone="primary" [run]="submit" />
        </div>
      </form>
    </div>
  `,
  styles: [`
    .dlg-wrap { padding: 4px; }
    .dlg-title { margin: 0 0 14px; font-size: 16px; font-weight: 700; color: var(--app-text); }
    .dlg-foot { display: flex; justify-content: flex-end; gap: 8px; margin-top: 8px; }
  `]
})
export class CreateOrderDialogComponent {
  readonly modal = inject(NzModalRef);
  private readonly fb = inject(FormBuilder);
  private readonly cdr = inject(ChangeDetectorRef);

  @Input() data!: CreateOrderDialogData;

  saving = false;
  readonly form = this.fb.group({
    device: ['', [Validators.required]],
    barcode: ['', [Validators.required]]
  });

  readonly submit = async (): Promise<ActionResult> => {
    if (this.saving) return 'cancelled';
    if (this.form.invalid) {
      Object.values(this.form.controls).forEach(c => { c.markAsDirty(); c.updateValueAndValidity(); });
      return 'cancelled';
    }
    this.saving = true;
    try {
      const ok = await this.data?.submitFn(
        String(this.form.value.device || '').trim(),
        String(this.form.value.barcode || '').trim()
      );
      if (!ok) return 'failed';
      this.modal.close(true);
      return 'done';
    } finally {
      this.saving = false;
      this.cdr.markForCheck();
    }
  };
}
