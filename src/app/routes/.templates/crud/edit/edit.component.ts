import { Component, Input, OnInit, ChangeDetectionStrategy } from '@angular/core';
import { FormGroup, Validators, FormBuilder } from '@angular/forms';
import { NzModalRef } from 'ng-zorro-antd/modal';
import { HttpService } from '@app/core/services/http.service';
import { I18nService } from '@app/core/services/i18n.service';
import { ToastService } from '@app/core/services/toast.service';

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  standalone: false,
  selector: 'crud-template-edit',
  templateUrl: './edit.component.html',
  styleUrls: ['./edit.component.scss']
})
export class CrudEditComponent implements OnInit {

  @Input()
  public data: any;

  private _form: FormGroup;

  constructor(
    private _formBuilder: FormBuilder,
    private _httpService: HttpService,
    private _i18nService: I18nService,
    private _toastService: ToastService,
    private _modalRef: NzModalRef
  ) {
  }

  ngOnInit(): void {
    const controls = {};
    this.data.fields.forEach((item: any) => {
      const value = [
        this.data.data ?
          item.convertor ?
            item.convertor(this.data.data[item.id], 'r') :
            this.data.data[item.id] :
          item.default
      ];
      const validator = [];
      if (item.validator) {
        validator.push(...item.validator);
      }
      if (item.required) {
        validator.push(Validators.required);
      }
      if (validator.length) {
        value.push(validator);
      }
      controls[item.id] = value;
    });
    this._form = this._formBuilder.group(controls);
  }

  public get rowData() {
    return this.data.data;
  }

  public get id() {
    return this.data.data ? this.data.data[this.data.pk] : null;
  }

  public get fields() {
    return this.data.fields;
  }

  public get form() {
    return this._form;
  }

  public close(): void {
    this._modalRef.close();
  }

  public async save(): Promise<void> {
    const data = { ...this.data.data };
    this.data.fields.forEach((item: any) => {
      data[item.id] = item.convertor ?
        item.convertor(this._form.controls[item.id].value, 'w') :
        this._form.controls[item.id].value;
    });
    const res: boolean = (this.id ?
      await this._httpService.put(`${this.data.api}/${this.id}`, data).catch(e => {
        if (!this.data.error || this.data.error(e) !== false) {
          this._modalRef.close({ success: false });
        }
      }) :
      await this._httpService.post(this.data.api, data).catch(e => {
        if (!this.data.error || this.data.error(e) !== false) {
          this._modalRef.close({ success: false });
        }
      })
    ) !== undefined;
    if (res) {
      this._toastService.show(this._i18nService.translate('shared.notification.success'));
      this._modalRef.close({ success: true });
    }
  }
}
