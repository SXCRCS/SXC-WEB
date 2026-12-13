import { AfterViewInit, Component, TemplateRef, ViewChild, ChangeDetectionStrategy } from '@angular/core';
import { DialogService } from '@app/core/services/dialog.service';
import { HttpService } from '@app/core/services/http.service';
import { I18nService } from '@app/core/services/i18n.service';
import { ToastService } from '@app/core/services/toast.service';
import { CrudComponent } from '@app/routes/.templates/crud/crud.component';
import { StatusPill } from '@app/routes/.templates/crud/status-pill';
import { VehicleTaskEditComponent } from './edit/edit.component';


@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  standalone: false,
  selector: 'app-device-vehical-task',
  templateUrl: './task.component.html',
  styleUrls: ['./task.component.scss'],
  queries: {
    _template: new ViewChild('$crud'),
    _timeColumn: new ViewChild('$time'),
    _kindColumn: new ViewChild('$kind'),
    _statusColumn:new ViewChild('$steps'),
    _autoColumn:new ViewChild('$auto'),
    _handColumn:new ViewChild('$hand'),
    _stateColumn:new ViewChild('$state'),
    _taskNoColumn: new ViewChild('$taskNo'), 
    _ErrorSplitColumn: new ViewChild('$errorSplit'), 
    _instructionStatus :new ViewChild('$instructionStatus'), 
  }
})
export class VehicleTaskComponent implements AfterViewInit {

  private _template: CrudComponent;
  private _timeColumn: TemplateRef<any>;
  private _defination: any;
  private _api: string;
  private _kindColumn: TemplateRef<any>;
  private _statusColumn: TemplateRef<any>;
  private _autoColumn: TemplateRef<any>;
  private _handColumn: TemplateRef<any>;
  private _stateColumn: TemplateRef<any>;
  private _taskNoColumn: TemplateRef<any>;
  private _ErrorSplitColumn: TemplateRef<any>;
  private _instructionStatus: TemplateRef<any>;

  constructor(
    private _dialogService: DialogService,
    private _httpService: HttpService,
    private _i18nService: I18nService,
    private _toastService: ToastService
  ) { }

  async ngAfterViewInit(): Promise<void> {
    setTimeout(() => {
      this._defination = [{
        id: 'rmsStatus',
        header: 'routes.device.instruction.states',
        template: this._stateColumn,
        sortable: false,
        style: { cursor: 'default' }
      }, 
        {
        id: 'taskNo',
        header: 'routes.device.vehicle.task.taskNo',
        template: this._taskNoColumn,
        filter: {order: 1, field: 'text' }
      }, {
        id: 'relativeTaskNo',
        header: 'routes.device.vehicle.task.relativeTaskNo',
        filter: { field: 'text' }
      }, {
        id: 'taskKind',
        header: 'routes.device.vehicle.task.taskKind',
        template: this._kindColumn,
        tag: { '1': 'default', '2': 'warning', '3': 'processing', '5': 'success', '100': 'default', '99': 'processing', '97': 'success', '98': 'success' },
        filter: {  field: 'select', range: [ { id: '1', name: 'routes.device.vehicle.task.kind.1' }, { id: '2', name: 'routes.device.vehicle.task.kind.2' }, { id: '3', name: 'routes.device.vehicle.task.kind.3'}, { id: '5', name: 'routes.device.vehicle.task.kind.5' },{ id: '100', name: 'routes.device.vehicle.task.kind.100' },{ id: '97', name: 'routes.device.vehicle.task.kind.97' },{ id: '98', name: 'routes.device.vehicle.task.kind.98' },{ id: '99', name: 'routes.device.vehicle.task.kind.99' }] }
      },  {
        id: 'startDevice',
        header: 'routes.device.vehicle.task.startDevice',
        filter: { field: 'text' }
      }, {
        id: 'startCell',
        header: 'routes.device.vehicle.task.startCell',
        filter: { field: 'text' }
      }, {
        id: 'endDevice',
        header: 'routes.device.vehicle.task.endDevice',
        filter: { field: 'text' }
      }, {
        id: 'endCell',
        header: 'routes.device.vehicle.task.endCell',
        filter: { field: 'text' }
      }, {
        id: 'rmsNo',
        header: 'routes.device.vehicle.task.rmsNo',
        filter: { field: 'text' }
      }, {
        id: 'palletBarcode',
        header: 'routes.device.vehicle.task.palletBarcode',
        filter: { field: 'text' }
      },{
        id: 'status',
        header: 'routes.device.vehicle.task.status',
        template: this._statusColumn,
        tag: { '0': 'default', '1': 'processing', '2': 'processing', '3': 'processing', '4': 'success', '900': 'error', '999': 'success' },
        filter: {  field: 'select', range: [{ id: '0', name: 'routes.device.vehicle.task.statusstep.0' }, { id: '1', name: 'routes.device.vehicle.task.statusstep.1' }, { id: '2', name: 'routes.device.vehicle.task.statusstep.2' }, { id: '3', name: 'routes.device.vehicle.task.statusstep.3'}, { id: '4', name: 'routes.device.vehicle.task.statusstep.4' }] }
      
      },{
        id: 'origin_pallet_barcode',
        header: 'routes.device.vehicle.task.origin_pallet_barcode',
        filter: { field: 'text' }
      }, {
        id: 'currentCell',
        header: 'routes.device.vehicle.task.currentCell'
      }, {
        id: 'remark',
        header: 'routes.device.vehicle.task.remark'
      }, {
        id: 'auto',
        header: 'routes.device.vehicle.task.auto',
        template: this._autoColumn

      }, {
        id: 'hand_status',
        header: 'routes.device.vehicle.task.hand_status',
        template: this._handColumn
      }, {
        id: 'currentLayer',
        header: 'routes.device.vehicle.task.currentLayer'
      }, {
        id: 'brBack',
        header: 'routes.device.vehicle.task.brBack'
      }, {
        id: 'createTime',
        header: 'routes.device.vehicle.task.createTime',
        template: this._timeColumn
      }, {
        id: 'startTime',
        header: 'routes.device.vehicle.task.startTime',
        template: this._timeColumn
      }, {
        id: 'updateTime',
        header: 'routes.device.vehicle.task.updateTime',
        template: this._timeColumn
      }, {
        id: 'startZ',
        header: 'routes.device.vehicle.task.startZ'
      }, {
        id: 'endZ',
        header: 'routes.device.vehicle.task.endZ'
      }, {
        id: 'errorSplitStatus',
        header: 'routes.device.vehicle.task.errorSplitStatus',
        template: this._ErrorSplitColumn
      },   {
        id: 'battey',
        header: 'routes.device.vehicle.task.battey'
      }, {
        id: 'cannelVehical',
        header: 'routes.device.vehicle.task.cannelVehical'
      }, {
        id: 'changerLayerLockedOut',
        header: 'routes.device.vehicle.task.changerLayerLockedOut'
      },{
        id: 'taskLevel',
        header: 'routes.device.vehicle.task.taskLevel'
      },{
        id: 'instructions_status',
        template : this._instructionStatus,
        header: 'routes.device.vehicle.task.instructions_status'
      }
    
    
    ];
   
      this._api = 'rmstask';
    });
  }

  public get defination() {
    return this._defination;
  }

  public get api() {
    return this._api;
  }


  
  public create = async () => {
    if (await this._dialogService.open(VehicleTaskEditComponent)) {
      this._template.refresh();
    }
  }

  
  public resend = async (item: any) => {
    if (await this._dialogService.confirm(this._i18nService.translate('shared.notification.confirm'))) {
      const res = await this._httpService.post('rmstask', { 
        id: item.taskNo,
        device: item.rmsNo,
      }).catch(e => {
        this._toastService.show(e.error?.errorMessage ?
          `${this._i18nService.translate(`server.${e.error.errorMessage}`)} (${e.error.errorMessage})` :
          this._i18nService.translate('shared.notification.unknown'));
      });
      if (res !== undefined) {
        this._toastService.show(this._i18nService.translate('shared.notification.success'));
        this._template.refresh();
      }
    }
  }

  public delete = async (item: any) => {
    if (await this._dialogService.confirm(this._i18nService.translate('shared.notification.confirm'))) {
      // 这里改为调用删除接口 四向车大任务
      const res = await this._httpService.post(`rmstask/${item.taskNo}`, { 
        id: item.taskNo,
        device: item.rmsNo,
      }).catch(e => {
        this._toastService.show(e.error?.errorMessage ?
          `${this._i18nService.translate(`server.${e.error.errorMessage}`)} (${e.error.errorMessage})` :
          this._i18nService.translate('shared.notification.unknown'));
      });
      if (res !== undefined) {
        this._toastService.show(this._i18nService.translate('shared.notification.success'));
        this._template.refresh();
      }
    }
  }



  public editStep = async (item: any) => {
    VehicleTaskEditComponent.onlyShowStatusStatic = true;
    VehicleTaskEditComponent.currentRow = item;
    // console.log(item)
    const result = await this._dialogService.open(VehicleTaskEditComponent, {
      data: { row: item
      , onlyShowStatus: true } 
    });
    VehicleTaskEditComponent.onlyShowStatusStatic = false;
  }

  // getRowClass(row: any): string {
    
  //   return row.rmsStatus === 30 ? 'red-row' : '';
  // }

  // getErrorRowClass(row: any): string {
    
  //   return row.errorSplitStatus >= 255 ? 'red-row' : '';
  // }

  getRowClass(row: any): string {
    // 检查rmsStatus是否为30，或errorSplitStatus是否>=255
    const shouldApplyRedRow = row.rmsStatus === 30 || row.errorSplitStatus >= 255;
    
    return shouldApplyRedRow ? 'red-row' : '';
  }

  /** yzc 分车状态 rmsStatus → 胶囊样式（tone 见 .templates/crud/status-pill.ts），未知值不显示 */
  private readonly _statusMetaMap: { [status: string]: StatusPill } = {
    '0': { tone: 'gray', icon: 'clock-circle', text: 'routes.device.vehicle.task.state.0' },
    '1': { tone: 'orange', icon: 'pause-circle', text: 'routes.device.vehicle.task.state.1' },
    '2': { tone: 'blue', icon: 'car', theme: 'fill', anim: 'drive', running: true, text: 'routes.device.vehicle.task.state.2' },
    '30': { tone: 'red', icon: 'close-circle', theme: 'fill', text: 'routes.device.vehicle.task.state.30' },
  };

  public statusMeta(row: any): StatusPill | null {
    return this._statusMetaMap[String(row?.rmsStatus ?? '')] || null;
  }

  getFinalRowClass(row: any): string {
    // 原来的红色条件 + 新指令状态条件
    const isRed = 
      this.getRowClass(row) === 'red-row'  
      || row.instructions_status === 6;

    // yzc 非异常行按分车状态着色整行
    if (isRed) {
      return 'red-row';
    }
    const meta = this.statusMeta(row);
    return meta ? `row-tone-${meta.tone}` : '';
  }



}
