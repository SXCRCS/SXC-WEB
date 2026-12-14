import { Component, Input, OnInit, ChangeDetectionStrategy, ChangeDetectorRef } from '@angular/core';
import { NzModalRef } from 'ng-zorro-antd/modal';
import { DialogService } from '@app/core/services/dialog.service';
import { HttpService } from '@app/core/services/http.service';
import { I18nService } from '@app/core/services/i18n.service';
import { ToastService } from '@app/core/services/toast.service';

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  standalone: false,
  selector: 'app-device-monitor-bin',
  templateUrl: './bin.component.html',
  styleUrls: ['./bin.component.scss']
})
export class MonitorBinComponent implements OnInit {

  @Input()
  public data: { id: string };

  private _loading = true;
  private _barcode: string;
  private _loaded: boolean;

  constructor(
    private _httpService: HttpService,
    private _i18nService: I18nService,
    private _toastService: ToastService,
    private _modalRef: NzModalRef,
    private _dialogs: DialogService,
    private _cd: ChangeDetectorRef
  ) { }

  public get id(): string {
    return this.data.id;
  }

  public get loading(): boolean {
    return this._loading;
  }

  public get barcodeDisplay(): string {
    if (!this._barcode) {
      return '';
    }
    if (this._barcode.length <= 20) {
      return this._barcode;
    }
    const lines: string[] = [];
    for (let i = 0; i < this._barcode.length; i += 20) {
      lines.push(this._barcode.substring(i, i + 20));
    }
    return lines.join('\n');
  }

  public get loaded(): boolean {
    return this._loaded;
  }

  public set loaded(value: boolean) {
    this._loaded = value;
  }

  public get canSubmit(): boolean {
    return this._loaded !== undefined && this._loaded !== null;
  }

  async ngOnInit(): Promise<void> {
    try {
      const res: any = await this._httpService.post('cells/barcode', { id: this.data.id }).catch(() => undefined);
      if (res === undefined) return; // 请求错误由拦截器提示
      const obj = typeof res === 'string' && res.trimStart().startsWith('{') ? JSON.parse(res) : res;
      const code = typeof obj === 'string' ? obj : obj?.barcode ?? obj?.data?.barcode;
      if (typeof code !== 'string') throw new Error();
      this._barcode = code;
    } catch {
      this._dialogs.actionAlert(this._i18nService.translate('shared.notification.barcodeReadFailed'));
    } finally {
      this._loading = false;
      this._cd.markForCheck();
    }
  }

  public save = async (): Promise<void> => {
    if (!this.canSubmit) {
      return;
    }
    const res = await this._httpService.put(`cells/${this.data.id}`, { loaded: this._loaded }).catch(() => undefined);
    if (res !== undefined) {
      this._modalRef.close();
    }
  };

  public close(): void {
    this._modalRef.close();
  }
}
