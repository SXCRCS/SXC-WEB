import { AfterViewInit, ChangeDetectorRef, Component, OnDestroy, TemplateRef, ViewChild, ChangeDetectionStrategy } from '@angular/core';
import { DialogService } from '@app/core/services/dialog.service';
import { HttpService } from '@app/core/services/http.service';
import { I18nService } from '@app/core/services/i18n.service';
import { ToastService } from '@app/core/services/toast.service';
import { CrudComponent } from '@app/routes/.templates/crud/crud.component';
import { StatusPill } from '@app/routes/.templates/crud/status-pill';
import { InstructionEditComponent } from './edit/edit.component';
import { InstructionConfig } from './instruction.config';

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  standalone: false,
  selector: 'app-device-instruction',
  templateUrl: './instruction.component.html',
  styleUrls: ['./instruction.component.scss'],
  queries: {
    _template: new ViewChild('$crud'),
    _stateColumn: new ViewChild('$state'),
    _taskColumn: new ViewChild('$task'),
    _indexColumn: new ViewChild('$index'),
    _typeColumn: new ViewChild('$type'),
    _timeColumn: new ViewChild('$time')
  }
})
export class InstructionComponent implements AfterViewInit, OnDestroy {

  private _config: InstructionConfig;
  private _template: CrudComponent;
  private _stateColumn: TemplateRef<any>;
  private _taskColumn: TemplateRef<any>;
  private _indexColumn: TemplateRef<any>;
  private _typeColumn: TemplateRef<any>;
  private _timeColumn: TemplateRef<any>;
  private _defination: any;
  private _api: string;
  private _colorful: boolean = true;
  private _readyAmSince = new Map<number, number>();
  private _durationTimer: ReturnType<typeof setInterval>;
  private _now = Date.now();

  constructor(
    private _dialogService: DialogService,
    private _httpService: HttpService,
    private _i18nService: I18nService,
    private _toastService: ToastService,
    private _changeDetectorRef: ChangeDetectorRef
  ) {
    this._config = new InstructionConfig();
  }

  async ngAfterViewInit(): Promise<void> {
    setTimeout(() => {
      this._defination = [{
        id: 'state',
        template: this._stateColumn,
        sortable: false,
        style: { cursor: 'default' },
        header: 'routes.device.instruction.states',
        filter: { order: 2, field: 'select', range: [
          ['Created', 'created'], ['Ready', 'ready'], ['ReadyAm', 'readyAm'], ['Sent', 'sent'],
          ['Running', 'running'], ['Error', 'error'], ['Completed', 'complete']
        ].map(([id, key]) => ({ id, name: 'routes.device.instruction.state.' + key })) }
      }, {
        id: 'task',
        header: 'routes.device.instruction.task',
        template: this._taskColumn,
        filter: { order: 1, field: 'text' }
      }, {
        id: 'id',
        header: 'routes.device.instruction.index',
        template: this._indexColumn
      }, {
        id: 'number',
        header: 'routes.device.instruction.number',
        filter: { order: 6, field: 'text' }
      }, {
        id: 'type',
        header: 'routes.device.instruction.type',
        template: this._typeColumn
      }, {
        id: 'originalDevice',
        header: 'routes.device.instruction.device',
        filter: { order: 3, field: 'text' }
      },  {
        id: 'barcode',
        header: 'routes.device.instruction.barcode',
        filter: { order: 4, field: 'text' }
      }, {
        id: 'originalCoordinate',
        header: 'routes.device.instruction.original'
      },{
        id: 'destinationDevice',
        header: 'routes.device.instruction.forward'
      }, {
        id: 'destinationCoordinate',
        header: 'routes.device.instruction.destination'
      },  {
        id: 'currenLocation',
        header: 'routes.device.instruction.currenLocation'
      },{
        id: 'generatedTime',
        header: 'routes.device.instruction.generated',
        template: this._timeColumn,
        filter: { order: 5, field: 'datetime-range' }
      }, {
        id: 'startedTime',
        header: 'routes.device.instruction.started',
        template: this._timeColumn
      }, {
        id: 'completedTime',
        header: 'routes.device.instruction.completed',
        template: this._timeColumn
      }, {
        id: 'priority',
        header: 'routes.device.instruction.priority'
      }
    
    
    
    ];
      this._api = 'instructions';
    });
    this._durationTimer = setInterval(() => {
      if (this._readyAmSince.size) {
        this._now = Date.now();
        this._changeDetectorRef.markForCheck();
      }
    }, 1000);
  }

  ngOnDestroy(): void {
    if (this._durationTimer) {
      clearInterval(this._durationTimer);
    }
  }

  public formatStateDuration = (row: any): string => {
    const since = this._readyAmSince.get(row.id);
    if (!since) {
      return '';
    }
    const seconds = Math.max(0, Math.floor((this._now - since) / 1000));
    const hour = Math.floor(seconds / 3600);
    const minute = Math.floor(seconds % 3600 / 60);
    const second = seconds % 60;
    const pad = (value: number) => value.toString().padStart(2, '0');
    return hour > 0 ? `${hour}:${pad(minute)}:${pad(second)}` : `${pad(minute)}:${pad(second)}`;
  };

  public get defination() {
    return this._defination;
  }

  public get api() {
    return this._api;
  }

  public get colorful() {
    return this._colorful;
  };

  public set colorful(value: boolean) {
    this._colorful = value;
  };

  public convertor = async (e: any) => {
    const activeReadyAm = new Set<number>();
    e.items.forEach((item: any) => {
      item.number = item.number || null;
      item.type = item.type == 'LanewayVirtual' ? 'routes.device.types.laneway.instructions.virtual' :
        (this._config.i18n[item.type] || item.type);
      if (item.state === 'ReadyAm') {
        activeReadyAm.add(item.id);
        if (!this._readyAmSince.has(item.id)) {
          this._readyAmSince.set(item.id, Date.now());
        }
      }
      if (item.error) {
        let error: any;
        try { error = typeof item.error === 'string' ? JSON.parse(item.error) : item.error; }
        catch { return; } // Older devices also report plain text.
        if (!error?.error) { item.error = typeof item.error === 'string' ? item.error : ''; return; }
        switch (item.state) {
          case 'Ready':
            item.error = `server.${error.error}`;
            break;
          case 'Error':
            item.error = `${error.error}（${error.device}）`;
            break;
            
        }
      }
    });
    this._readyAmSince.forEach((_, id) => {
      if (!activeReadyAm.has(id)) {
        this._readyAmSince.delete(id);
      }
    });
    return e;
  };

  /** yzc 设备任务状态 → 胶囊样式（tone 见 .templates/crud/status-pill.ts） */
  private readonly _statusMetaMap: { [state: string]: StatusPill } = {
    'Created': { tone: 'gray', icon: 'clock-circle', text: 'routes.device.instruction.state.created' },
    'Ready': { tone: 'gray', icon: 'pause-circle', text: 'routes.device.instruction.state.ready' },
    'ReadyAm': { tone: 'orange', icon: 'field-time', running: true, text: 'routes.device.instruction.state.readyAm' },
    'Sent': { tone: 'purple', icon: 'send', anim: 'drive', running: true, text: 'routes.device.instruction.state.sent' },
    'Running': { tone: 'blue', icon: 'sync', spin: true, running: true, text: 'routes.device.instruction.state.running' },
    'Completed': { tone: 'green', icon: 'check-circle', theme: 'fill', text: 'routes.device.instruction.state.complete' },
    'Error': { tone: 'red', icon: 'close-circle', theme: 'fill', text: 'routes.device.instruction.state.error' },
  };
  private readonly _statusMetaDefault: StatusPill = { tone: 'gray', icon: 'clock-circle', text: 'routes.device.taskLists.unknown' };
  // 就绪但带错误原因（如找不到路径）时用橙色提醒
  private readonly _statusMetaReadyError: StatusPill = { tone: 'orange', icon: 'warning', text: 'routes.device.instruction.state.ready' };

  public statusMeta(row: any): StatusPill {
    if (row?.state === 'Ready' && row?.error) {
      return this._statusMetaReadyError;
    }
    return Object.hasOwn(this._statusMetaMap, row?.state) ? this._statusMetaMap[row.state] : this._statusMetaDefault;
  }

  /** 整行按状态加左侧色条/底色（工具栏着色按钮可关） */
  public dyeing = (row: any) => {
    return this.colorful ? `row-tone-${this.statusMeta(row).tone}` : null;
  }

  public create = async () => {
    if (await this._dialogService.open(InstructionEditComponent)) {
      this._template.refresh();
    }
  }

  public resend = async (id: number) => {
    if (await this._dialogService.confirm(this._i18nService.translate('shared.notification.confirm'))) {
      const res = await this._httpService.post('instructions', { id: id }).catch(() => undefined);
      if (res !== undefined) {
        this._toastService.show(this._i18nService.translate('shared.notification.success'));
        this._template.refresh();
      }
    }
  }

  public delete = async (id: number, forward: boolean) => {
    if (await this._dialogService.confirm(this._i18nService.translate('shared.notification.confirm'))) {
      if (id < 0) {
        const task = this._template.rows.find((item: any) => item.id === -id).task;
        if (task) {
          const res: any = await this._httpService.get(`instructions?task=${task}`);
          if (res.items.length > 1) {
            const process = 100 * res.items.filter((item: any) => item.number).length / res.items.length;
            if ((forward && process < 50 && !await this._dialogService.confirm(this._i18nService.translate('routes.device.instruction.confirm.complete', { percent: Math.round(process) })))
              || (!forward && process > 50 && !await this._dialogService.confirm(this._i18nService.translate('routes.device.instruction.confirm.delete', { percent: Math.round(process) })))) {
              return;
            }
          }
        }
      }
      const res = await this._httpService.delete(`instructions/${id}`, { forward }).catch(() => undefined);
      if (res !== undefined) {
        this._toastService.show(this._i18nService.translate('shared.notification.success'));
        this._template.refresh();
      }
    }
  }
}
