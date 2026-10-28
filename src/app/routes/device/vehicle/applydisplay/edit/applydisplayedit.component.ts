import { Component, Input, OnInit, ChangeDetectionStrategy } from '@angular/core';
import { FormBuilder, FormGroup } from '@angular/forms';
import { NzModalRef } from 'ng-zorro-antd/modal';
import { HttpService } from '@app/core/services/http.service';
import { I18nService } from '@app/core/services/i18n.service';
import { ToastService } from '@app/core/services/toast.service';

export interface ApplydisplayEditDialogData {
  row: any;
}

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  standalone: false,
  selector: 'app-device-applydisplayedit',
  templateUrl: './applydisplayedit.component.html',
  styleUrls: ['./applydisplayedit.component.scss'],
})
export class ApplydisplayeditComponent implements OnInit {
  @Input()
  public data: ApplydisplayEditDialogData;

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
      remark: [this.data.row?.remark ?? ''],
    });
  }

  public get form(): FormGroup {
    return this._form;
  }

  /** 控制任务展示：PUT controlhis/{controlID}，body 传 remark */
  public save = async () => {
    const controlID = this.data.row.controlID;
    const remark = this._form.value.remark ?? '';
    const res = await this._http
      .put(`controlhis/${controlID}`, { controlID, remark })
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
