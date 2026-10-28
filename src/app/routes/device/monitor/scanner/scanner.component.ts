import { Component, Input, OnInit, ChangeDetectionStrategy } from '@angular/core';
import { FormGroup, Validators, FormBuilder } from '@angular/forms';
import { NzModalRef } from 'ng-zorro-antd/modal';
import { DialogService } from '@app/core/services/dialog.service';
import { HttpService } from '@app/core/services/http.service';
import { I18nService } from '@app/core/services/i18n.service';
import { ToastService } from '@app/core/services/toast.service';

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  standalone: false,
  selector: 'app-device-monitor-scanner',
  templateUrl: './scanner.component.html',
  styleUrls: ['./scanner.component.scss']
})
export class MonitorScannerComponent implements OnInit {

  @Input()
  public data: any;

  private _form: FormGroup;
  private _edit: boolean;
  // yzc2.0前端扫码头显示条码
  private _loading = true;
  private _barcode = '-';
  private _scanTime = '-';

  constructor(
    private _formBuilder: FormBuilder,
    private _dialogService: DialogService,
    private _httpService: HttpService,
    private _i18nService: I18nService,
    private _toastService: ToastService,
    private _modalRef: NzModalRef
  ) {
  }

  ngOnInit(): void {
    this._form = this._formBuilder.group({
      barcode: [this.data.raw.barcode, [Validators.required]],
    });
    this.loadBarcode();
  }

  public get id() {
    return this.data.id;
  };

  public get form() {
    return this._form;
  };

  public get edit() {
    return this._edit;
  };

  // yzc2.0前端扫码头显示条码
  public get loading() {
    return this._loading;
  }

  public get scanTimeDisplay(): string {
    return this._scanTime || '-';
  }

  // yzc2.0前端扫码头显示条码
  private async loadBarcode(): Promise<void> {
    const res: any = await this._httpService.post('devices/scanner-barcode', { id: this.data.id }).catch(e => {
      this._toastService.show(e.error?.errorMessage ?
        `${this._i18nService.translate(`server.${e.error.errorMessage}`)} (${e.error.errorMessage})` :
        this._i18nService.translate('shared.notification.unknown'));
    });
    if (res !== undefined) {
      const obj = typeof res === 'string' ? JSON.parse(res) : res;
      this._barcode = obj?.barcode || '-';
      this._scanTime = obj?.time || '-';
      this._form.controls.barcode.setValue(this._barcode === '-' ? '' : this._barcode);
    }
    this._loading = false;
  }

  public switch = () => {
    if (!!this._edit) {
      this._edit = false;
      this._form.controls.barcode.setValue(this._barcode === '-' ? '' : this._barcode);
    }
    else {
      this._edit = true;
      this._form.controls.barcode.setValue(null);
    }
  };

  public save = async () => {
    if (await this._dialogService.confirm(this._i18nService.translate('shared.notification.confirm'))) {
      const res = await this._httpService.post('instructions', {
        device: this.data.id,
        parameters: this._form.controls.barcode.value
      }).catch(e => {
        this._toastService.show(e.error?.errorMessage ?
          `${this._i18nService.translate(`server.${e.error.errorMessage}`)} (${e.error.errorMessage})` :
          this._i18nService.translate('shared.notification.unknown'));
      });
      if (res !== undefined) {
        this._toastService.show(this._i18nService.translate('shared.notification.success'));
        this._modalRef.close();
      }
    }
  };

  public close(): void {
    this._modalRef.close();
  }
}
