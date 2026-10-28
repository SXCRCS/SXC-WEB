import { Component, Input, OnInit, ChangeDetectionStrategy } from '@angular/core';
import { FormGroup, Validators, FormBuilder } from '@angular/forms';
import { NzModalRef } from 'ng-zorro-antd/modal';
import { HttpService } from '@app/core/services/http.service';
import { I18nService } from '@app/core/services/i18n.service';
import { ToastService } from '@app/core/services/toast.service';

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  standalone: false,
  selector: 'app-device-monitor-instruct',
  templateUrl: './instruct.component.html',
  styleUrls: ['./instruct.component.scss']
})
export class MonitorInstructComponent implements OnInit {

  @Input()
  public data: any;

  private _form: FormGroup;
  private _forward: string[] = [];

  constructor(
    private _formBuilder: FormBuilder,
    private _httpService: HttpService,
    private _i18nService: I18nService,
    private _toastService: ToastService,
    private _modalRef: NzModalRef
  ) {
    this._form = this._formBuilder.group({
      type: ['', [Validators.required]],
      forward: [''],
      original: [''],
      destination: [''],
      barcode: [''],
      status: [''],
      device: ['']
    });
  }

  ngOnInit(): void {
    // yzc - 去向候选改为普通数组、随输入同步筛选（原异步数据流在弹窗里点选失效）；devices 可能为空，避免 filter 报错
    const filter = (value: any) => value ? (this.data?.devices || []).filter((item: string) => String(item).startsWith(String(value))) : (this.data?.devices || []);
    this._forward = filter(this._form.controls.forward.value);
    this._form.controls.forward.valueChanges.subscribe(value => this._forward = filter(value));
    // yzc - 选点建任务预填输送线（不影响侧栏人工指令）
    if (this.data?.pickTask && this.data?.type === 'conveyor') {
      this._form.patchValue({
        type: 'conveyor.send',
        device: this.data.device,
        forward: this.data.forward,
        original: this.data.original,
        destination: this.data.destination
      });
    }
    // yzc - 选点建任务预填提升机，默认换层指令（当前设备下拉选择 Rgv）
    else if (this.data?.pickTask && this.data?.type === 'elevator') {
      this._form.patchValue({
        type: 'elevator.changeLayer'
      });
      this._form.controls.device.setValidators([Validators.required]);
      this._form.controls.device.updateValueAndValidity();
    }
    else {
      if (this.data?.device) {
        this._form.patchValue({ device: this.data.device });
      }
      if (this.data?.forward) {
        this._form.patchValue({ forward: this.data.forward });
      }
    }
  }

  // yzc - 是否来自选点建任务
  public get pickTask(): boolean {
    return !!this.data?.pickTask;
  };

  // yzc - 选点建任务：输送线
  public get pickTaskConveyor(): boolean {
    return !!this.data?.pickTask && this.data?.type === 'conveyor';
  };

  // yzc - 选点建任务：提升机
  public get pickTaskElevator(): boolean {
    return !!this.data?.pickTask && this.data?.type === 'elevator';
  };

  // yzc - 提升机当前设备下拉：仅 Rgv 类型
  public get rgvDevices(): string[] {
    return this.data?.rgvDevices || [];
  };

  public get form() {
    return this._form;
  };

  public get type() {
    return this.data.type;
  };

  public get instruction() {
    return this.data.instructions;
  };

  public get forward() {
    return this._forward;
  };


  public _hideFieldRules = {
    elevator: ['forward', 'status'], // elevator类型：隐藏forward和status（step对应status字段）
    rgv:[],//z
    conveyor:['original','destination','status'],
  };


  public isFieldShow(fieldName: string): boolean {
    const currentTypeValue = this.form.controls.type.value;
    if (!currentTypeValue) return true; 
    const typeGroup = currentTypeValue.split('.')[0]; 
    const hiddenFields = this._hideFieldRules[typeGroup] || []; 
    return !hiddenFields.includes(fieldName); 
  }



  public save = async () => {
    console.log("表单值:", this.form.value);
    console.log(this.form.controls.type.value.split('.')[1])
    const res = await (this.form.controls.type.value.split('.')[0] === 'rgv' ?
      this._httpService.post('rmstask', {
        id: 0,
        device: this.form.controls.forward.value,
        OriginalCoordinate: this.form.controls.original.value,
        DestinationCoordinate: this.form.controls.destination.value,
        status: this.form.controls.status.value,
        taskKind: this.form.controls.type.value.split('.')[1],
        barcode: this.form.controls.barcode.value
      }) :
      this._httpService.post('instructions', {
        id: 0,
        type: this.form.controls.type.value.split('.').map((item: string) => item.replace(item[0], item[0].toUpperCase())).join(''),
        device: this.form.controls.device.value,
        forward: this.form.controls.forward.value,
        original: this.form.controls.original.value,
        destination: this.form.controls.destination.value,
        barcode: this.form.controls.barcode.value
      })).catch(e => {
      this._toastService.show(e.error?.errorMessage ?
        `${this._i18nService.translate(`server.${e.error.errorMessage}`)} (${e.error.errorMessage})` :
        this._i18nService.translate('shared.notification.unknown'));
    });
    if (res !== undefined) {
      this._toastService.show(this._i18nService.translate('shared.notification.success'));
      this._modalRef.close();
    }
  }

  public close(): void {
    this._modalRef.close();
  }
}
