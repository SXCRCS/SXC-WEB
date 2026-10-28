import { Component, ChangeDetectionStrategy } from '@angular/core';
import { FormGroup, Validators, FormBuilder } from '@angular/forms';
import { NzModalRef } from 'ng-zorro-antd/modal';
import { HttpService } from '@app/core/services/http.service';
import { I18nService } from '@app/core/services/i18n.service';
import { ToastService } from '@app/core/services/toast.service';
import { InstructionConfig } from '../instruction.config';

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  standalone: false,
  selector: 'app-device-instruction-edit',
  templateUrl: './edit.component.html',
  styleUrls: ['./edit.component.scss']
})
export class InstructionEditComponent {

  private _form: FormGroup;
  private _instruction: any[];
  // yzc - 自动补全候选改为普通数组、随输入同步筛选：原异步数据流首次聚焦不弹出、在弹窗里点选失效；仍允许手动输入
  private _devices: string[] = [];
  private _device: string[] = [];
  private _forward: string[] = [];

  constructor(
    private _formBuilder: FormBuilder,
    private _httpService: HttpService,
    private _i18nService: I18nService,
    private _toastService: ToastService,
    private _modalRef: NzModalRef
  ) {
    const instruction = new InstructionConfig().instruction;
    this._instruction = Object.keys(instruction).map(key => ({
      type: key,
      items: instruction[key]
    }));
    this._form = this._formBuilder.group({
      type: ['', [Validators.required]],
      device: ['', [Validators.required]],
      forward: [''],
      original: [''],
      destination: [''],
      barcode: [''],
      status: ['']
    });
    const filter = (value: any) => (value ? this._devices.filter(item => item.startsWith(String(value))) : this._devices).slice(0, 50);
    this._form.controls.device.valueChanges.subscribe(value => this._device = filter(value));
    this._form.controls.forward.valueChanges.subscribe(value => this._forward = filter(value));
    this._httpService.get('devices').then((res: any) => {
      this._devices = res.items.map((item: any) => String(item.id));
      this._device = filter(this._form.controls.device.value);
      this._forward = filter(this._form.controls.forward.value);
    });
  }
  private _hideFieldRules = {
    elevator: ['forward', 'status','original'], // elevator类型：隐藏forward和status（step对应status字段）
    rgv:['forward','destination'],
    conveyor:['original','destination','status'],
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

  public get forward() {
    return this._forward;
  };


  public isFieldShow(fieldName: string): boolean {
    const currentTypeValue = this.form.controls.type.value;
    if (!currentTypeValue) return true; 
    const typeGroup = currentTypeValue.split('.')[0]; 
    const hiddenFields = this._hideFieldRules[typeGroup] || []; 
    return !hiddenFields.includes(fieldName); 
  }





  public save = async () => {
   
    const res = await (this._form.controls.type.value.split('.')[0] === 'rgv' ?
      this._httpService.post('rmstask', {
        id: 0,
        device: this._form.controls.device.value,
        OriginalCoordinate: this._form.controls.original.value,
        DestinationCoordinate: this._form.controls.destination.value,
        status: this._form.controls.status.value,
        taskKind: this._form.controls.type.value.split('.')[1],
        barcode: this._form.controls.barcode.value
      }) :
      this._httpService.post('instructions', {
        id: 0,
        type: this._form.controls.type.value.split('.').map((item: string) => item.replace(item[0], item[0].toUpperCase())).join(''),
        device: this._form.controls.device.value,
        forward: this._form.controls.forward.value,
        original: this._form.controls.original.value,
        destination: this._form.controls.destination.value,
        barcode: this._form.controls.barcode.value
      })).catch(e => {
        this._toastService.show(e.error?.errorMessage ?
          `${this._i18nService.translate(`server.${e.error.errorMessage}`)} (${e.error.errorMessage})` :
          this._i18nService.translate('shared.notification.unknown'));
      });
    if (res !== undefined) {
      this._toastService.show(this._i18nService.translate('shared.notification.success'));
      this._modalRef.close(true);
    }
  }

  public close(): void {
    this._modalRef.close();
  }
}
