import { Component, ChangeDetectionStrategy } from '@angular/core';
import { FormBuilder, FormGroup, Validators } from '@angular/forms';
import { NzModalRef } from 'ng-zorro-antd/modal';
import { HttpService } from '@app/core/services/http.service';
import { I18nService } from '@app/core/services/i18n.service';
import { ToastService } from '@app/core/services/toast.service';

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  standalone: false,
  selector: 'app-device-control-create',
  templateUrl: './create.component.html',
  styleUrls: ['./create.component.scss'],
})
export class ControlCreateComponent {

  private _form: FormGroup;

  constructor(
    private _formBuilder: FormBuilder,
    private _httpService: HttpService,
    private _i18nService: I18nService,
    private _toastService: ToastService,
    private _modalRef: NzModalRef,
  ) {
    this._form = this._formBuilder.group({
      device: ['', [Validators.required]],
      barcode: ['', [Validators.required]],
    });
  }

  public get form() {
    return this._form;
  }

  public save = async () => {
    if (!this._form.valid) {
      Object.values(this._form.controls).forEach(control => control.markAsTouched());
      this._toastService.show(this._i18nService.translate('validation.form_invalid'));
      return;
    }

    const res = await this._httpService.post('control', {
      device: this._form.controls.device.value,
      barcode: this._form.controls.barcode.value,
    }).catch(e => {
      this._toastService.show(e.error?.errorMessage
        ? `${this._i18nService.translate(`server.${e.error.errorMessage}`)} (${e.error.errorMessage})`
        : this._i18nService.translate('shared.notification.unknown'));
    });

    if (res !== undefined) {
      this._toastService.show(this._i18nService.translate('shared.notification.success'));
      this._modalRef.close(true);
    }
  };

  public close(): void {
    this._modalRef.close();
  }
}
