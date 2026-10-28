import { Component, OnInit, ViewEncapsulation, ChangeDetectionStrategy } from '@angular/core';
import { FormGroup, FormBuilder, Validators } from '@angular/forms';
import { AppSettings, appSettings } from '@app/core/services/setting.service';
import { DialogService } from '@app/core/services/dialog.service';
import { HttpService } from '@app/core/services/http.service';
import { I18nService, I18nItem } from '@app/core/services/i18n.service';
import { RouterService } from '@app/core/services/router.service';

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  standalone: false,
  selector: 'app-login',
  templateUrl: './login.component.html',
  styleUrls: ['./login.component.scss'],
  encapsulation: ViewEncapsulation.None
})
export class LoginComponent implements OnInit {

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
      account: ['', [Validators.required]],
      password: ['', [Validators.required]],
    });
  }

  ngOnInit(): void {
    localStorage.removeItem('token');
  }

  public get settings(): AppSettings {
    return appSettings;
  }

  public get logoType(): string {
    const logo = this.settings.appLogo || 'home';
    if (logo === 'home') {
      return 'home';
    }
    if (logo === 'settings') {
      return 'setting';
    }
    return 'appstore';
  }

  public get languages(): I18nItem[] {
    return this._i18nService.items;
  };

  public get loading() {
    return this._loading;
  }

  public get form() {
    return this._form;
  }

  public get language(): string {
    return this._i18nService.current;
  };

  public set language(value: string) {
    this._i18nService.current = value;
  };

  // add for KUn
  private _isCardLoginMode = false;

  public get isCardLoginMode(): boolean {
    return this._isCardLoginMode;
  }

  public toggleCardLoginMode(): void {
    this._isCardLoginMode = !this._isCardLoginMode;
  }

  public async login(): Promise<void> {
    this._loading = true;
    const res: any = await this._httpService.post('sessions', {
      account: this._form.controls.account.value,
      password: this._form.controls.password.value
    }).catch(e => {
      this._loading = false;
      switch (e.status) {
        case 401:
          this._dialogService.alert(this._i18nService.translate('layouts.auth.login.fail'));
          break;
        case 423:
          this._dialogService.alert(this._i18nService.translate('layouts.auth.login.frozen'));
          break;
      }
    });
    if (res) {
      this._loading = false;
      localStorage.setItem('token', res.token);
      this._routerService.navigate('/');
    }
  }
}
