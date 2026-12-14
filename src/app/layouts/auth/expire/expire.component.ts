import { Component, ChangeDetectionStrategy } from '@angular/core';
import { FormBuilder, FormGroup, Validators } from '@angular/forms';
import { DialogService } from '@app/core/services/dialog.service';
import { HttpService } from '@app/core/services/http.service';
import { I18nService } from '@app/core/services/i18n.service';
import { RouterService } from '@app/core/services/router.service';

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  standalone: false,
  selector: 'app-expire',
  templateUrl: './expire.component.html',
  styleUrls: ['./expire.component.scss']
})
export class ExpireComponent {

  private _loading: boolean;
  private _form: FormGroup;

  constructor(
    private _formBuilder: FormBuilder,
    private _dialogService: DialogService,
    private _httpService: HttpService,
    private _i18nService: I18nService,
    private _routerService: RouterService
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

  public get loading() {
    return this._loading;
  }

  public get form() {
    return this._form;
  }

  public async continue() {
    this._loading = true;
    const result = await this._httpService.put('users/current/password', {
      current: this._form.controls.current.value,
      replacement: this._form.controls.replacement.value
    }).catch(e => {
      this._loading = false;
      if (e.status == 422) {
        this._dialogService.alert(this._i18nService.translate(`server.${e.error.errorMessage}`));
      }
    }) !== undefined;
    if (result) {
      await this._httpService.delete('sessions', { reason: 'Modify Password' });
      localStorage.removeItem('token');
      this._loading = false;
      await this._dialogService.alert(this._i18nService.translate('layouts.auth.expire.success'));
      this._routerService.navigate('/auth/login');
    }
  }
}
