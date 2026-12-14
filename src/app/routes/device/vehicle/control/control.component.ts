/** 管理任务列表 */
import { AfterViewInit, Component, TemplateRef, ViewChild, ChangeDetectionStrategy } from '@angular/core';
import { I18nService } from '@app/core/services/i18n.service';
import { ToastService } from '@app/core/services/toast.service';
import { DialogService } from '@app/core/services/dialog.service';
import { CrudComponent } from '@app/routes/.templates/crud/crud.component';
import { StatusPill } from '@app/routes/.templates/crud/status-pill';
import { ControlCreateComponent } from './create/create.component';

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  standalone: false,
  selector: 'app-device-vehical-control',
  templateUrl: './control.component.html',
  styleUrls: ['./control.component.scss'],
  queries: {
    _template: new ViewChild('$crud'),
    _reference: new ViewChild('$reference'),
    _statusColumn: new ViewChild('$state'),
    _begintimeColumn: new ViewChild('$time'),
    _typeColumn: new ViewChild('$type'),
  }
})
export class VehicleControlComponent implements AfterViewInit {

  private _template: CrudComponent;
  private _reference: TemplateRef<any>;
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
         style: { cursor: 'default' },
         filter: { field: 'select', range: [ { id: '0', name: 'routes.device.vehicle.control.state1' }, { id: '7', name: 'routes.device.vehicle.control.state5' }, { id: '10', name: 'routes.device.vehicle.control.state2'}, { id: '11', name: 'routes.device.vehicle.control.state3' }, { id: '12', name: 'routes.device.vehicle.control.state4' }, { id: '900', name: 'routes.device.taskLists.cancelled' }, { id: '999', name: 'routes.device.taskLists.receipt' }] }
        },
        {
          id: 'controlID',
          template: this._reference,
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
        },
        {
          id: 'goodsBrarcode',
          header: 'routes.device.vehicle.control.goodsBrarcode',
        },
        {
          id: 'controlBatch',
          header: 'routes.device.vehicle.control.controlBatch',
        },
        {
          id: 'materialName',
          header: 'routes.device.vehicle.control.materialName',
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

  /** yzc 任务状态 → 胶囊样式（tone 见 .templates/crud/status-pill.ts） */
  private readonly _statusMetaMap: { [status: string]: StatusPill } = {
    '0': { tone: 'gray', icon: 'clock-circle', text: 'routes.device.vehicle.control.state1' },
    '7': { tone: 'purple', icon: 'download', anim: 'drop', running: true, text: 'routes.device.vehicle.control.state5' },
    '10': { tone: 'cyan', icon: 'sync', spin: true, running: true, text: 'routes.device.vehicle.control.state2' },
    '11': { tone: 'blue', icon: 'car', theme: 'fill', anim: 'drive', running: true, text: 'routes.device.vehicle.control.state3' },
    '12': { tone: 'blue', icon: 'car', text: 'routes.device.vehicle.control.state4' },
    '900': { tone: 'gray', icon: 'close-circle', text: 'routes.device.taskLists.cancelled' },
    '999': { tone: 'green', icon: 'check-circle', text: 'routes.device.taskLists.completed' },
  };
  private readonly _statusMetaDefault: StatusPill = { tone: 'gray', icon: 'question-circle', text: 'routes.device.taskLists.unknown' };

  public statusMeta(row: any): StatusPill {
    const status = String(row?.status ?? '');
    if (status === '999' && (typeof row.endTime !== 'string' || !/^\d{4}-\d{2}-\d{2}[T ]/.test(row.endTime)
        || row.endTime.startsWith('0001-') || !Number.isFinite(Date.parse(row.endTime)))) return this._statusMetaDefault;
    return Object.hasOwn(this._statusMetaMap, status) ? this._statusMetaMap[status] : this._statusMetaDefault;
  }

  /** 整行按状态加左侧色条/底色 */
  public dyeing = (row: any) => {
    return this.colorful ? `row-tone-${this.statusMeta(row).tone}` : null;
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
}
