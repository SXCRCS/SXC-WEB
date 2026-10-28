import { Component, Input, OnInit, ChangeDetectionStrategy } from '@angular/core';
import { FormGroup, Validators, FormBuilder } from '@angular/forms';
import { NzModalRef } from 'ng-zorro-antd/modal';
import { HttpService } from '@app/core/services/http.service';
import { I18nService } from '@app/core/services/i18n.service';
import { ToastService } from '@app/core/services/toast.service';
import { InstructionConfig } from '@app/routes/device/instruction/instruction.config';

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  standalone: false,
  selector: 'app-device-vehicle-task-edit',
  templateUrl: './edit.component.html',
  styleUrls: ['./edit.component.scss']
})
export class VehicleTaskEditComponent implements OnInit {

  @Input()
  public data: { original?: string, destination?: string };

  private _form: FormGroup;
  private _instruction: any[];
  // yzc - 车号下拉改用 nz-select 搜索：nz-autocomplete 的异步数据源首次不弹出、在弹窗里点选会被焦点处理打断
  private _device: string[] = [];

  public onlyShowStatus: boolean = false;

  public static onlyShowStatusStatic: boolean = false;
  public static currentRow: any = null;

  public _currentItem: any;

  constructor(
    private _formBuilder: FormBuilder,
    private _httpService: HttpService,
    private _i18nService: I18nService,
    private _toastService: ToastService,
    private _modalRef: NzModalRef
  ) {
    this._instruction = new InstructionConfig().instruction.rgv;
    this._form = this._formBuilder.group({
      type: ['', [Validators.required]],
      device: ['', [Validators.required]],
      original: ['', [
        Validators.required,
        Validators.pattern(/^\d{2}-\d{2}-\d{2}$/)
      ]],
      destination: ['', [
        Validators.required,
        Validators.pattern(/^\d{2}-\d{2}-\d{2}$/)
      ]],
      barcode: [''],
      status: ['']
    });

    if (VehicleTaskEditComponent.onlyShowStatusStatic === true) {
      this._currentItem = VehicleTaskEditComponent.currentRow;
      this.setOnlyShowStatus();
    }
    if (VehicleTaskEditComponent.currentRow) {
      this._form.patchValue(VehicleTaskEditComponent.currentRow);
    }

    this._httpService.get('devices').then((res: any) => {
      this._device = res.items.filter((item: any) => item.type === 'Rgv').map((item: any) => String(item.id)).sort();
    });
  }

  ngOnInit(): void {
    // yzc - 选点建任务预填起终点（不影响原有新建/改步骤逻辑）
    if (this.data?.original) {
      this._form.patchValue({ original: this.data.original });
    }
    if (this.data?.destination) {
      this._form.patchValue({ destination: this.data.destination });
    }
  }

  public setOnlyShowStatus = () => {
    this.onlyShowStatus = true;
    this._form.controls.type.clearValidators();
    this._form.controls.device.clearValidators();
    this._form.controls.original.clearValidators();
    this._form.controls.destination.clearValidators();
    this._form.updateValueAndValidity();
  };

  public get form() {
    return this._form;
  };

  public get instruction() {
    return this._instruction;
  };

  public get device() {
    return this._device;
  };

  public get currentItem() {
    return this._currentItem;
  };

  public save = async () => {


 // 单独校验任务类型taskKind(type) SHK  
 const typeCtrl = this._form.controls.type;
 if (!typeCtrl.value && !this.onlyShowStatus) {
   typeCtrl.markAsTouched();
   this._toastService.show(this._i18nService.translate('routes.device.vehicle.task.typeRequiredTip'));
   return;
 }

    if (!this._form.valid) {
      Object.values(this._form.controls).forEach(control => {
        control.markAsTouched();
      });
      this._toastService.show(this._i18nService.translate('validation.form_invalid'));
      return;
    }

    if (VehicleTaskEditComponent.onlyShowStatusStatic === true) {
      const res = await this._httpService.post(`rmstask/status`, {
        id: this.currentItem.taskNo,
        device: this.currentItem.rmsNo,
        status: this._form.controls.status.value,
        taskKind: this.currentItem.taskKind
      }).catch(e => {
        this._toastService.show(e.error?.errorMessage ?
          `${this._i18nService.translate(`server.${e.error.errorMessage}`)} (${e.error.errorMessage})` :
          this._i18nService.translate('shared.notification.unknown'));
      });
      if (res !== undefined) {
        this._toastService.show(this._i18nService.translate('shared.notification.success'));
        this._modalRef.close(true);
      }
    }
    else {
      const res = await this._httpService.post('rmstask', {
        id: 0,
        device: this._form.controls.device.value,
        OriginalCoordinate: this._form.controls.original.value,
        DestinationCoordinate: this._form.controls.destination.value,
        status: this._form.controls.status.value,
        taskKind: this._form.controls.type.value,
        barcode: this._form.controls.barcode.value
      }).catch(e => {
        this._toastService.show(e.error?.errorMessage ?
          `${this._i18nService.translate(`server.${e.error.errorMessage}`)} (${e.error.errorMessage})` :
          this._i18nService.translate('shared.notification.unknown'));
      });
      if (res !== undefined) {
        this._toastService.show(this._i18nService.translate('shared.notification.success'));
        this._modalRef.close(true);
      }
    }
  };

  public close(): void {
    this._modalRef.close();
  }

  public error = (e: any) => {
    switch (e.status) {
      case 409:
        this._toastService.show(`${this._i18nService.translate(`server.${e.error.errorMessage}`)} (${e.error.errorMessage})`);
        return false;
      case 410:
        this._toastService.show(`${this._i18nService.translate(`server.${e.error.errorMessage}`)} (${e.error.errorMessage})`);
        return true;
      case 422:
        this._toastService.show(e.error?.errorMessage ?
          `${this._i18nService.translate(`server.${e.error.errorMessage}`)} (${e.error.errorMessage})` :
          this._i18nService.translate('shared.notification.fail'));
        return true;
      default:
        return true;
    }
  }

}
