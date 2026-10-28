
import { Component, Input, OnInit, ChangeDetectionStrategy } from '@angular/core';
import { FormBuilder, FormGroup, Validators } from '@angular/forms';
import { NzModalRef } from 'ng-zorro-antd/modal';
import { HttpService } from '@app/core/services/http.service';
import { I18nService } from '@app/core/services/i18n.service';
import { ToastService } from '@app/core/services/toast.service';

export interface DevicerouteEditDialogData {
  row: any;
}

/** 表单 routeFlag：有效为 0/1，缺省或非法时默认可用(1) */
function initialRouteFlag(flag: number | string | null | undefined): '0' | '1' {
  if (flag === 0 || flag === '0') {
    return '0';
  }
  if (flag === 1 || flag === '1') {
    return '1';
  }
  return '1';
}

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  standalone: false,
  selector: 'app-device-devicerouteedit',
  templateUrl: './devicerouteedit.component.html',
  styleUrls: ['./devicerouteedit.component.scss'],
})
export class DevicerouteEditComponent implements OnInit {
  @Input()
  public data: DevicerouteEditDialogData;

  private _form: FormGroup;

  constructor(
    private _fb: FormBuilder,
    private _http: HttpService,
    private _i18n: I18nService,
    private _toast: ToastService,
    private _modalRef: NzModalRef
  ) {
  }

  ngOnInit(): void {
    this._form = this._fb.group({
      flag: [initialRouteFlag(this.data.row?.flag), [Validators.required]],
    });
  }

  public get form(): FormGroup {
    return this._form;
  }

  /** lishuo 路径状态：PUT deviceroute/{routeId}，body 传 status（原 routeFlag） */
  public save = async () => {
    if (!this._form.valid) {
      Object.values(this._form.controls).forEach((c) => c.markAsTouched());
      this._toast.show(this._i18n.translate('validation.form_invalid'));
      return;
    }

    const status = String(this._form.value.flag);
    const routeId = this.data.row.id;
    const res = await this._http
      .put(`deviceroute/${routeId}`, { status })
      .catch((e) => {
        this._toast.show(
          e.error?.errorMessage
            ? `${this._i18n.translate(`server.${e.error.errorMessage}`)} (${e.error.errorMessage})`
            : this._i18n.translate('shared.notification.unknown')
        );
      });
    if (res !== undefined) {
      this._toast.show(this._i18n.translate('shared.notification.success'));
      this._modalRef.close(true);
    }
  };

  public close(): void {
    this._modalRef.close();
  }
}
