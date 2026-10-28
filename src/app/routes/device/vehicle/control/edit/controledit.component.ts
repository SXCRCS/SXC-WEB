/** lishuo 异常完成：弹窗确认出库任务异常完成，Interface1 固定为 2 */
import { Component, Input, OnInit, ChangeDetectionStrategy } from '@angular/core';
import { FormBuilder, FormGroup } from '@angular/forms';
import { NzModalRef } from 'ng-zorro-antd/modal';
import { HttpService } from '@app/core/services/http.service';
import { I18nService } from '@app/core/services/i18n.service';
import { ToastService } from '@app/core/services/toast.service';

export interface ControlEditDialogData {
  row: any;
}

/** lishuo 异常完成：提交给服务端的 Interface1 固定值 */
const ABNORMAL_COMPLETE_INTERFACE1 = '2';

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  standalone: false,
  selector: 'app-device-controledit',
  templateUrl: './controledit.component.html',
  styleUrls: ['./controledit.component.scss'],
})
export class ControleditComponent implements OnInit {
  @Input()
  public data: ControlEditDialogData;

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
      Interface1: [{ value: ABNORMAL_COMPLETE_INTERFACE1, disabled: true }],
    });
  }

  public get form(): FormGroup {
    return this._form;
  }

  public get controlID(): string | number {
    return this.data.row.controlID;
  }

  /** lishuo 异常完成：PUT control/{controlID}，body 传 controlID、Interface1(=2)；仅 type=2 */
  public save = async () => {
    if (String(this.data.row?.type ?? '') !== '2') {
      this._toast.show(this._i18n.translate('routes.device.vehicle.control.editTypeDenied'));
      this._modalRef.close(false);
      return;
    }
    const id = this.data.row.controlID;
    const interface1 = ABNORMAL_COMPLETE_INTERFACE1;
    const res = await this._http
      .put(`control/${id}`, { id, interface1 })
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
