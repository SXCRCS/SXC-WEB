import { ChangeDetectionStrategy, ChangeDetectorRef, Component, Input } from '@angular/core';
import { NzModalRef } from 'ng-zorro-antd/modal';
import { HttpService } from '@app/core/services/http.service';
import { DialogService } from '@app/core/services/dialog.service';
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
      <nz-select nzShowSearch [(ngModel)]="vehicle" [nzDisabled]="sending || locked"
        [nzPlaceHolder]="'routes.device.vehicle.task.device' | translate">
        @for (id of data.vehicles; track id) {
          <nz-option [nzValue]="id" [nzLabel]="id" />
        }
      </nz-select>
      @if (!data.vehicles.length) { <p role="alert">{{ 'routes.device.monitor.noVehicles' | translate }}</p> }
      @if (sending) { <p role="status">{{ 'routes.device.monitor.movePending' | translate }}</p> }
      @if (error) { <p role="alert">{{ error }}</p> }
      <div class="actions">
        <button nz-button [disabled]="sending" (click)="modal.close()">{{ (locked ? 'shared.dialog.close' : 'shared.dialog.cancel') | translate }}</button>
        @if (!locked) {
          <button nz-button nzType="primary" [disabled]="!vehicle || sending" [nzLoading]="sending" (click)="submit()">
            {{ 'shared.dialog.ok' | translate }}
          </button>
        }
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
  locked = false;
  error = '';

  constructor(public modal: NzModalRef, private http: HttpService, private i18n: I18nService,
              private toast: ToastService, private cdr: ChangeDetectorRef, private dialogs: DialogService) {}

  async submit(): Promise<void> {
    if (this.sending || this.locked || !this.data?.cell || !this.data.vehicles.includes(this.vehicle)) return;
    this.sending = true;
    this.error = '';
    try {
      const result = await this.http.post('kernel/manual', {
        action: 'Move', vehicle: Number(this.vehicle), cell: this.data.cell,
        operatorId: 'ui:floor', reason: '平面图指定车移车'
      }) as { done: boolean, message?: string };
      if (result?.done === false) {
        this.error = this.refusal(result);
        return;
      }
      if (result?.done !== true) return this.unconfirmed(false);
      this.locked = true;
      this.toast.show(this.text(result.message) || this.i18n.translate('routes.device.monitor.moveAccepted'));
      this.modal.close(true);
    } catch (e: any) {
      const status = Number(e?.status);
      const body = e?.error;
      const message = body?.done === false ? this.text(body.message) : '';
      // 只有核验阶段的明确未下发回执才能解除本次操作锁。HTTP 503 本身不能证明未受理。
      if (status === 503 && body?.issued === false && message) {
        this.error = message;
        return;
      }
      if (e?.name === 'TimeoutError' || status === 408 || status === 504) return this.unconfirmed(true, message);
      if (!(status >= 400 && status < 500)) return this.unconfirmed(false, message);
      const code = String(body?.errorMessage ?? '');
      if ([401, 403, 419].includes(status) || (status === 428 && !['10001', '10007'].includes(code))) return;
      this.error = this.refusal(body);
    } finally {
      this.sending = false;
      this.cdr.markForCheck();
      if (this.error) this.dialogs.actionAlert(this.error);
    }
  }

  private text(value: unknown): string {
    return typeof value === 'string' ? value.trim().slice(0, 320) : '';
  }

  private refusal(body: any): string {
    const code = String(body?.errorMessage ?? '').trim();
    const label = ['10001', '10003', '10005', '10007', '10009'].includes(code)
      ? this.i18n.translate('routes.device.monitor.move' + code) : '';
    const validation = Object.values(body?.errors ?? {}).flat().find(v => !!this.text(v));
    const message = this.text(body?.message) || this.text(validation);
    const detail = typeof body?.attemptedValue === 'number' ? String(body.attemptedValue) : this.text(body?.attemptedValue);
    const reason = label || message || this.text(code) || this.i18n.translate('routes.device.monitor.move10005');
    return [...new Set([reason, message, detail].filter(Boolean))].join(' · ').slice(0, 590);
  }

  private unconfirmed(timedOut: boolean, reason = ''): void {
    this.locked = true;
    const warning = this.i18n.translate(timedOut ? 'routes.device.monitor.moveTimeout' : 'routes.device.monitor.moveUnknown');
    this.error = [reason, warning].filter(Boolean).join(' · ');
  }
}
