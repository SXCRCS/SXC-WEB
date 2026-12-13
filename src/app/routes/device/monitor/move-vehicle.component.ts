import { ChangeDetectionStrategy, Component, Input } from '@angular/core';
import { NzModalRef } from 'ng-zorro-antd/modal';
import { HttpService } from '@app/core/services/http.service';
import { I18nService } from '@app/core/services/i18n.service';
import { ToastService } from '@app/core/services/toast.service';

@Component({
  standalone: false,
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-move-vehicle',
  template: `
    <h2>{{ 'routes.device.monitor.moveVehicle' | translate }}</h2>
    @if (data) {
      <p>{{ 'routes.device.vehicle.task.destination' | translate }}　<strong>{{ data.cell }}</strong></p>
      <nz-select nzShowSearch [(ngModel)]="vehicle" [nzDisabled]="sending"
        [nzPlaceHolder]="'routes.device.vehicle.task.device' | translate">
        @for (id of data.vehicles; track id) {
          <nz-option [nzValue]="id" [nzLabel]="id" />
        }
      </nz-select>
      @if (!data.vehicles.length) { <p role="alert">{{ 'routes.device.monitor.noVehicles' | translate }}</p> }
      @if (error) { <p role="alert">{{ error }}</p> }
      <div class="actions">
        <button nz-button [disabled]="sending" (click)="modal.close()">{{ 'shared.dialog.cancel' | translate }}</button>
        <button nz-button nzType="primary" [disabled]="!vehicle || sending" [nzLoading]="sending" (click)="submit()">
          {{ 'shared.dialog.ok' | translate }}
        </button>
      </div>
    }
  `,
  styles: [`
    h2 { font-size: 16px; margin-bottom: 16px; }
    nz-select { width: 100%; }
    .actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 20px; }
    [role=alert] { margin-top: 12px; color: var(--state-error, #cf1322); }
  `]
})
export class MoveVehicleComponent {
  @Input() data: { cell: string, vehicles: string[] };
  vehicle: string;
  sending = false;
  error = '';

  constructor(public modal: NzModalRef, private http: HttpService, private i18n: I18nService, private toast: ToastService) {}

  async submit(): Promise<void> {
    if (this.sending || !this.data?.cell || !this.data.vehicles.includes(this.vehicle)) return;
    this.sending = true;
    this.error = '';
    const unknown = this.i18n.translate('routes.device.monitor.moveUnknown');
    try {
      const result = await this.http.post('kernel/manual', {
        action: 'Move', vehicle: Number(this.vehicle), cell: this.data.cell,
        operatorId: 'ui:floor', reason: '平面图指定车移车'
      }) as { done: boolean, message?: string };
      if (result?.done !== true) {
        this.error = result?.message || unknown;
        return;
      }
      this.toast.show(result.message || this.i18n.translate('shared.notification.success'));
      this.modal.close(true);
    } catch (e: any) {
      const code = String(e.error?.errorMessage ?? '');
      const label = ['10001', '10003', '10005', '10007', '10009'].includes(code)
        ? this.i18n.translate('routes.device.monitor.move' + code)
        : e.error?.message || code;
      this.error = [label, e.error?.attemptedValue].filter(Boolean).join(' · ') || unknown;
    } finally {
      this.sending = false;
    }
  }
}
