/**  TVdisplay：四向车模块下控制任务展示列表，列与 controltask 一致；行内可编辑备注 */
import { AfterViewInit, Component, TemplateRef, ViewChild, ChangeDetectionStrategy } from '@angular/core';
import { DialogService } from '@app/core/services/dialog.service';
import { CrudComponent } from '@app/routes/.templates/crud/crud.component';
import { ApplydisplayeditComponent } from './edit/applydisplayedit.component';

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  standalone: false,
  selector: 'app-device-applydisplay',
  templateUrl: './applydisplay.component.html',
  styleUrls: ['./applydisplay.component.scss'],
  queries: {
    _template: new ViewChild('$crud'),
    _statusColumn: new ViewChild('$state'),
    _begintimeColumn: new ViewChild('$time'),
    _typeColumn: new ViewChild('$type'),
  },
})
export class ApplydisplayComponent implements AfterViewInit {

  private _template: CrudComponent;
  private _begintimeColumn: TemplateRef<any>;
  private _typeColumn: TemplateRef<any>;
  private _statusColumn: TemplateRef<any>;
  private _defination: any;
  private _colorful: boolean = true;
  /**  TVdisplay：与列表页同一资源 GET `controlhis` */
  private _api: string;

  constructor(private _dialogService: DialogService) {}

  async ngAfterViewInit(): Promise<void> {
    setTimeout(() => {
      this._defination = [
        {
         id: 'status',
         template: this._statusColumn,
         header: 'routes.device.vehicle.applydisplay.status',
         style: { width: '24px', paddingRight: '24px', lineHeight: 1, cursor: 'default' },
         filter: { field: 'select', range: [ { id: '0', name: 'routes.device.vehicle.applydisplay.state1' }, { id: '7', name: 'routes.device.vehicle.applydisplay.state5' }, { id: '10', name: 'routes.device.vehicle.applydisplay.state2'}, { id: '11', name: 'routes.device.vehicle.applydisplay.state3' }, { id: '12', name: 'routes.device.vehicle.applydisplay.state4' }] }
        },
        {
          id: 'controlID',
          header: 'routes.device.vehicle.applydisplay.controlID',
          editor: { field: 'text', required: true },
          filter: {order: 1, field: 'text' }
        },
        {
          id: 'barcode',
          header: 'routes.device.vehicle.applydisplay.barcode',
          editor: { field: 'text', required: true },
          filter: { field: 'text' }
        },
        {
          id: 'type',
          header: 'routes.device.vehicle.applydisplay.type',
          template: this._typeColumn,
          tag: { '1': 'default', '2': 'warning', '3': 'processing', '4': 'processing', '5': 'success' },
          editor: { field: 'select', range: [ { id: '1', name: 'routes.device.vehicle.applydisplay.types.1' }, { id: '2', name: 'routes.device.vehicle.applydisplay.types.2' }, { id: '3', name: 'routes.device.vehicle.applydisplay.types.3' }, { id: '4', name: 'routes.device.vehicle.applydisplay.types.4' }, { id: '5', name: 'routes.device.vehicle.applydisplay.types.5' }] },
          filter: { order: 2, field: 'select', range: [ { id: '1', name: 'routes.device.vehicle.applydisplay.types.1' }, { id: '2', name: 'routes.device.vehicle.applydisplay.types.2' }, { id: '3', name: 'routes.device.vehicle.applydisplay.types.3'}, { id: '4', name: 'routes.device.vehicle.applydisplay.types.4' }, { id: '5', name: 'routes.device.vehicle.applydisplay.types.5' }] }
        },
        {
          id: 'startCode',
          header: 'routes.device.vehicle.applydisplay.startCode',
          editor: { field: 'text', required: true },
          filter: { field: 'text' }
        },
        {
          id: 'endCode',
          header: 'routes.device.vehicle.applydisplay.endCode',
          editor: { field: 'text', required: true },
          filter: { field: 'text' }
        },
        {
          id: 'beginTime',
          template: this._begintimeColumn,
          header: 'routes.device.vehicle.applydisplay.beginTime',
        },
        {
          id: 'remark',
          header: 'routes.device.vehicle.applydisplay.remark',
        },
        {
          id: 'errorText',
          header: 'routes.device.vehicle.applydisplay.errorText',
          editor: { field: 'text', required: false },
        },
        {
          id: 'interface1',
          header: 'routes.device.vehicle.applydisplay.Interface1',
          filter: { field: 'text' },
        },
        {
          id: 'goodsBrarcode',
          header: 'routes.device.vehicle.applydisplay.goodsBrarcode',
          filter: { field: 'text' },
        },
        {
          id: 'controlBatch',
          header: 'routes.device.vehicle.applydisplay.controlBatch',
          filter: { field: 'text' },
        },
        {
          id: 'materialName',
          header: 'routes.device.vehicle.applydisplay.materialName',
          filter: { field: 'text' },
        }
      ];
      this._api = 'controlhis';
    });
  }

  public get defination() {
    return this._defination;
  }

  public get api() {
    return this._api;
  }

  /** 控制任务展示：行内编辑备注 */
  public editRemark = async (row: any) => {
    const result = await this._dialogService.open(ApplydisplayeditComponent, {
      data: { row },
    });
    if (result) {
      this._template.refresh();
    }
  };
}
