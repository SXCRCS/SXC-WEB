import { Component, ChangeDetectionStrategy } from '@angular/core';
import { FormBuilder, FormGroup, Validators } from '@angular/forms';
import { NzModalRef } from 'ng-zorro-antd/modal';
import { DialogService } from '@app/core/services/dialog.service';
import { HttpService } from '@app/core/services/http.service';
import { I18nService } from '@app/core/services/i18n.service';
import { RouterService } from '@app/core/services/router.service';
import { ToastService } from '@app/core/services/toast.service';

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  standalone: false,
  selector: 'app-password',
  templateUrl: './password.component.html',
  styleUrls: ['./password.component.scss']
})
export class PasswordComponent {

  private _form: FormGroup;

  constructor(
    private _formBuilder: FormBuilder,
    private _dialogService: DialogService,
    private _httpService: HttpService,
    private _i18nService: I18nService,
    private _routerService: RouterService,
    private _toastService: ToastService,
    private _modalRef: NzModalRef
  ) {
    this._form = this._formBuilder.group({
      current: ['', [Validators.required]],
      replacement: ['', [Validators.required]],
      confirm: ['', [Validators.required]]
    }, {
      validators: (form: FormGroup) => {
        const replacement = form.controls.replacement;
        const confirm = form.controls.confirm;
        const error = replacement.value == confirm.value ? null : { confirm: true };
        confirm.setErrors(error);
        return error;
      }
    });
  }

  public get form() {
    return this._form;
  }

  public cancel(): void {
    this._modalRef.close();
  }

  public async change(): Promise<void> {
    const res = await this._httpService.put('users/current/password', {
      current: this._form.controls.current.value,
      replacement: this._form.controls.replacement.value
    }).catch(e => {
      if (e.status == 422) {
        this._toastService.fail(this._i18nService.translate(`server.${e.error.errorMessage}`));
      }
    }) !== undefined;
    if (res) {
      this._modalRef.close();
      await this._httpService.delete('sessions', { reason: 'Modify Password' });
      await this._dialogService.alert(this._i18nService.translate('layouts.admin.password.success'));
      this._routerService.navigate('/auth/login');
    }
  }
}
