import { AfterViewInit, Component, TemplateRef, ViewChild, ChangeDetectionStrategy } from '@angular/core';
import { StatusPill } from '@app/routes/.templates/crud/status-pill';


@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  standalone: false,
  selector: 'app-device-vehical-instruction',
  templateUrl: './instruction.component.html',
  styleUrls: ['./instruction.component.scss'],
  queries: {
    _stateColumn: new ViewChild('$state'),
    _timeColumn: new ViewChild('$time'),
    _commandTypeColumn: new ViewChild('$commandType'),
    _taskTindColumn: new ViewChild('$taskTind'),
    _deviceCommandColumn: new ViewChild('$deviceCommand'),
    _taskNoColumn: new ViewChild('$taskNo'), 
  }
})
export class VehicleInstructionComponent implements AfterViewInit {

  private _taskNoColumn: TemplateRef<any>;
  private _deviceCommandColumn: TemplateRef<any>;
  private _taskTindColumn: TemplateRef<any>;
  private _commandTypeColumn: TemplateRef<any>;
  private _stateColumn: TemplateRef<any>;
  private _timeColumn: TemplateRef<any>;
  private _defination: any;
  private _api: string;

  async ngAfterViewInit(): Promise<void> {
    setTimeout(() => {
      this._defination = [{
        id: 'status',
        header: 'routes.device.vehicle.instruction.status',
        template: this._stateColumn,
        sortable: false,
        style: { cursor: 'default' }
      }, {
        id: 'taskNo',
        header: 'routes.device.vehicle.instruction.taskNo',
        template: this._taskNoColumn,
        filter: { field: 'text' }
      }, {
        id: 'relativeTaskNo',
        header: 'routes.device.vehicle.instruction.relativeTaskNo',
        filter: { field: 'text' }
      }, {
        id: 'orderIndex',
        header: 'routes.device.vehicle.instruction.orderIndex'
      }, {
        id: 'commandType',
        header: 'routes.device.vehicle.instruction.commandType',
        template: this._commandTypeColumn,
        tag: { '1': 'default', '2': 'warning', '3': 'processing', '4': 'processing', '5': 'success', '100': 'default', '99': 'processing', '97': 'success', '98': 'success' },
      }, {
        id: 'taskTind',
        header: 'routes.device.vehicle.instruction.taskTind',
        template: this._taskTindColumn,
        tag: { '1': 'processing', '2': 'processing', '3': 'processing', '4': 'success' },
      }, {
        id: 'devicecCmmandIndex',
        header: 'routes.device.vehicle.instruction.devicecCmmandIndex',
        template: this._deviceCommandColumn,
      }, {
        id: 'rmsNo',
        header: 'routes.device.vehicle.instruction.rmsNo',
        filter: { field: 'text' }
      }, {
        id: 'palletBarcode',
        header: 'routes.device.vehicle.instruction.palletBarcode',
        filter: { field: 'text' }
      },{
        id: 'remark',
        header: 'routes.device.vehicle.instruction.remark'
      }, {
        id: 'startCell',
        header: 'routes.device.vehicle.instruction.startCell',
        filter: { field: 'text' }
      }, {
        id: 'endCell',
        header: 'routes.device.vehicle.instruction.endCell',
        filter: { field: 'text' }
      }, {
        id: 'lockedCell',
        header: 'routes.device.vehicle.instruction.lockedCell'
      }, {
        id: 'instructionsNoSend',
        header: 'routes.device.vehicle.instruction.instructionsNoSend'
      },  {
        id: 'currentCell',
        header: 'routes.device.vehicle.instruction.currentCell'
      }, {
        id: 'createTime',
        header: 'routes.device.vehicle.instruction.createTime',
        template: this._timeColumn
      }, {
        id: 'sendTime',
        header: 'routes.device.vehicle.instruction.sendTime',
        template: this._timeColumn
      }, {
        id: 'cacheEndCell',
        header: 'routes.device.vehicle.instruction.cacheEndCell'
      }, {
        id: 'cacheLockedCell',
        header: 'routes.device.vehicle.instruction.cacheLockedCell'
      }, {
        id: 'sendCount',
        header: 'routes.device.vehicle.instruction.sendCount'
      },{
        id: 'moreThan20',
        header: 'routes.device.vehicle.instruction.moreThan20'
      }, {
        id: 'realCell',
        header: 'routes.device.vehicle.instruction.realCell'
      }, {
        id: 'plcTaskNo',
        header: 'routes.device.vehicle.instruction.plcTaskNo'
      } ,{
        id: 'instructionsLevel',
        header: 'routes.device.vehicle.instruction.instructionsLevel'
      }
      ,{
        id: 'lastEndCell',
        header: 'routes.device.vehicle.instruction.lastEndCell'
      }
    
    
    ];
      this._api = 'rmsinstructions';
    });
  }

  public get defination() {
    return this._defination;
  }

  public get api() {
    return this._api;
  }


  /** yzc 四向车指令状态 → 胶囊样式（tone 见 .templates/crud/status-pill.ts），未知值不显示 */
  private readonly _statusMetaMap: { [status: string]: StatusPill } = {
    '0': { tone: 'gray', icon: 'clock-circle', text: 'routes.device.vehicle.instruction.state.0' },
    '1': { tone: 'purple', icon: 'send', anim: 'drive', running: true, text: 'routes.device.vehicle.instruction.state.1' },
    '2': { tone: 'cyan', icon: 'download', anim: 'drop', running: true, text: 'routes.device.vehicle.instruction.state.2' },
    '3': { tone: 'blue', icon: 'sync', spin: true, running: true, text: 'routes.device.vehicle.instruction.state.3' },
    '6': { tone: 'red', icon: 'close-circle', theme: 'fill', text: 'routes.device.vehicle.instruction.state.4' },
    '900': { tone: 'gray', icon: 'minus-circle', theme: 'fill', text: 'routes.device.vehicle.instruction.state.900' },
    '999': { tone: 'green', icon: 'check-circle', theme: 'fill', text: 'routes.device.vehicle.instruction.state.999' },
  };

  public statusMeta(row: any): StatusPill | null {
    return this._statusMetaMap[String(row?.status ?? '')] || null;
  }

  // getRowClass 以箭头函数传给 crud，保证 this 指向本组件
  getRowClass = (row: any): string => {
    if (row.status === 6) {
      return 'red-row';
    }
    const meta = this.statusMeta(row);
    return meta ? `row-tone-${meta.tone}` : '';
  }




}
