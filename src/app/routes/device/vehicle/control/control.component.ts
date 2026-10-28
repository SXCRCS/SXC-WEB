/** 异常完成：管理任务列表，出库(type=2)行可改 Interface1 */
import { AfterViewInit, Component, TemplateRef, ViewChild, ChangeDetectionStrategy } from '@angular/core';
import { I18nService } from '@app/core/services/i18n.service';
import { ToastService } from '@app/core/services/toast.service';
import { DialogService } from '@app/core/services/dialog.service';
import { CrudComponent } from '@app/routes/.templates/crud/crud.component';
import { ControleditComponent } from './edit/controledit.component';
import { ControlCreateComponent } from './create/create.component';

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  standalone: false,
  selector: 'app-device-vehical-control',
  templateUrl: './control.component.html',
  styleUrls: ['./control.component.scss'],
  queries: {
    _template: new ViewChild('$crud'),
    _statusColumn: new ViewChild('$state'),
    _begintimeColumn: new ViewChild('$time'),
    _typeColumn: new ViewChild('$type'),
  }
})
export class VehicleControlComponent implements AfterViewInit {

  private _template: CrudComponent;
  private _begintimeColumn: TemplateRef<any>;
  private _typeColumn: TemplateRef<any>;
  private _statusColumn: TemplateRef<any>;
  private _defination: any;
  private _api: string;
  private _colorful: boolean = true;

  constructor(
    private _i18nService: I18nService,
    private _toastService: ToastService,
    private _dialogService: DialogService,
  ) { }

  async ngAfterViewInit(): Promise<void> {
    setTimeout(() => {
      this._defination = [
        {
         id: 'status',
         template: this._statusColumn,
         header: 'routes.device.vehicle.control.status',
         style: { width: '24px', paddingRight: '24px', lineHeight: 1, cursor: 'default' },
         filter: { field: 'select', range: [ { id: '0', name: 'routes.device.vehicle.control.state1' }, { id: '7', name: 'routes.device.vehicle.control.state5' }, { id: '10', name: 'routes.device.vehicle.control.state2'}, { id: '11', name: 'routes.device.vehicle.control.state3' }, { id: '12', name: 'routes.device.vehicle.control.state4' }] }
        },
        {
          id: 'controlID',
          header: 'routes.device.vehicle.control.controlID',
          editor: { field: 'text', required: true },
          filter: {order: 1, field: 'text' }
        },
        {
          id: 'barcode',
          header: 'routes.device.vehicle.control.barcode',
          editor: { field: 'text', required: true },
          filter: { field: 'text' }
        },
        {
          id: 'type',
          header: 'routes.device.vehicle.control.type',
          template: this._typeColumn,
          tag: { '1': 'default', '2': 'warning', '3': 'processing', '4': 'processing', '5': 'success' },
          editor: { field: 'select', range: [ { id: '1', name: 'routes.device.vehicle.control.types.1' }, { id: '2', name: 'routes.device.vehicle.control.types.2' }, { id: '3', name: 'routes.device.vehicle.control.types.3' }, { id: '4', name: 'routes.device.vehicle.control.types.4' }, { id: '5', name: 'routes.device.vehicle.control.types.5' }] },
          filter: { order: 2, field: 'select', range: [ { id: '1', name: 'routes.device.vehicle.control.types.1' }, { id: '2', name: 'routes.device.vehicle.control.types.2' }, { id: '3', name: 'routes.device.vehicle.control.types.3'}, { id: '4', name: 'routes.device.vehicle.control.types.4' }, { id: '5', name: 'routes.device.vehicle.control.types.5' }] }
        },
        {
          id: 'startCode',
          header: 'routes.device.vehicle.control.startCode',
          editor: { field: 'text', required: true },
          filter: { field: 'text' }
        },
        {
          id: 'endCode',
          header: 'routes.device.vehicle.control.endCode',
          editor: { field: 'text', required: true },
          filter: { field: 'text' }
        },
        {
          id: 'beginTime',
          template: this._begintimeColumn,
          header: 'routes.device.vehicle.control.beginTime',
        },
        {
          id: 'remark',
          header: 'routes.device.vehicle.control.remark',
        },
        {
          id: 'errorText',
          header: 'routes.device.vehicle.control.errorText',
          editor: { field: 'text', required: false },
        },
        {
          id: 'interface1',
          header: 'routes.device.vehicle.control.Interface1',
          filter: { field: 'text' },
        },
        {
          id: 'goodsBrarcode',
          header: 'routes.device.vehicle.control.goodsBrarcode',
          filter: { field: 'text' },
        },
        {
          id: 'controlBatch',
          header: 'routes.device.vehicle.control.controlBatch',
          filter: { field: 'text' },
        },
        {
          id: 'materialName',
          header: 'routes.device.vehicle.control.materialName',
          filter: { field: 'text' },
        },
      ];
      this._api = 'control';
    });
  }

  public get defination() {
    return this._defination;
  }

  public get api() {
    return this._api;
  }

  public get colorful() {
    return this._colorful;
  }

  public set colorful(value: boolean) {
    this._colorful = value;
  }

  /** 异常完成：仅出库 type=2 显示修改按钮 */
  public isTypeOutbound(row: any): boolean {
    return String(row?.type ?? '') === '2';
  }

  public dyeing = (row: any) => {
    if (this.colorful) {
      switch (row.status) {
        case '10':
          return 'app-background-primary-lighter';
        case '11':
          return 'app-background-primary-lighter';
        case '12':
          return 'app-background-primary-lighter';
      }
    }
    return null;
  }

  public triggerColorfulByStatus(status: string): void {
    if (['10', '11', '12'].includes(status)) {
      this.colorful = true;
    }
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

  public create = async () => {
    if (await this._dialogService.open(ControlCreateComponent)) {
      this._template.refresh();
    }
  };

  /** 异常完成：打开修改 Interface1 弹窗 */
  public editInterface1 = async (row: any) => {
    if (!this.isTypeOutbound(row)) {
      return;
    }
    const result = await this._dialogService.open(ControleditComponent, {
      data: { row },
    });
    if (result) {
      this._template.refresh();
    }
  };
}
