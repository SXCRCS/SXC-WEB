import { AfterViewInit, Component, TemplateRef, ViewChild, ChangeDetectionStrategy } from '@angular/core';
import { DialogService } from '@app/core/services/dialog.service';
import { HttpService } from '@app/core/services/http.service';
import { I18nService } from '@app/core/services/i18n.service';
import { ToastService } from '@app/core/services/toast.service';
import { CrudComponent } from '@app/routes/.templates/crud/crud.component';

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  standalone: false,
  selector: 'app-device-vehical-vehicles',
  templateUrl: './vehicles.component.html',
  styleUrls: ['./vehicles.component.scss'],
  // yzc - 枚举列、行操作模板引用
  queries: {
    _template: new ViewChild('$crud'),
    _autoColumn: new ViewChild('$auto'),
    _handStatusColumn: new ViewChild('$handStatus'),
    _batteyColumn: new ViewChild('$battey'),
    _batteingColumn: new ViewChild('$batteing'),
    _connectedColumn: new ViewChild('$connected'),
    _rmsStatusColumn: new ViewChild('$rmsStatus'),
    _forbiddenToggleColumn: new ViewChild('$forbiddenToggle'),
  }
})
export class VehiclesComponent implements AfterViewInit {

  private _template: CrudComponent;
  // yzc - 枚举列模板
  private _autoColumn: TemplateRef<any>;
  private _handStatusColumn: TemplateRef<any>;
  private _batteyColumn: TemplateRef<any>;
  private _batteingColumn: TemplateRef<any>;
  private _connectedColumn: TemplateRef<any>;
  private _rmsStatusColumn: TemplateRef<any>;
  private _forbiddenToggleColumn: TemplateRef<any>;

  private _defination: any;
  private _api: string;

  constructor(
    private _dialogService: DialogService,
    private _httpService: HttpService,
    private _i18nService: I18nService,
    private _toastService: ToastService
  ) { }

  async ngAfterViewInit(): Promise<void> {
    setTimeout(() => {
      this._defination = [{
        id: 'rmsId',
        header: 'routes.device.vehicle.vehicles.rmsId',
        style: { width: '24px', paddingRight: '24px', lineHeight: 1, cursor: 'default' }
      }, {
        id: 'currentCell',
        header: 'routes.device.vehicle.vehicles.currentCell',
      }, {
        id: 'realCell',
        header: 'routes.device.vehicle.vehicles.realCell',
      }, {
        // yzc - 接收任务：0 非自动分配 / 1 自动分配
        id: 'auto',
        header: 'routes.device.vehicle.vehicles.auto',
        template: this._autoColumn,
        tag: { '1': 'success', '0': 'default' },
      }, {
        // yzc - 自动：0 手动 / 1 自动
        id: 'handStatus',
        header: 'routes.device.vehicle.vehicles.handStatus',
        template: this._handStatusColumn,
        tag: { '1': 'success', '0': 'default' },
      }, {
        id: 'battey',
        header: 'routes.device.vehicle.vehicles.battey',
        template: this._batteyColumn,
      }, {
        // yzc - 充电标识：0 未充电 / 1 充电中
        id: 'batteing',
        header: 'routes.device.vehicle.vehicles.batteing',
        template: this._batteingColumn,
        tag: { '1': 'processing', '0': 'default' },
      }, {
        // yzc - 禁用：0 禁用 / 1 启用
        id: 'connected',
        header: 'routes.device.vehicle.vehicles.connected',
        template: this._connectedColumn,
        tag: { '1': 'success', '0': 'default' },
      }, {
        id: 'currentLayer',
        header: 'routes.device.vehicle.vehicles.currentLayer',
        filter: { field: 'text' }
      }, {
        // yzc - 状态：0 离线 / 1 在线待机 / 2 运行中
        id: 'rmsStatus',
        header: 'routes.device.vehicle.vehicles.rmsStatus',
        template: this._rmsStatusColumn,
        tag: { '0': 'default', '1': 'success', '2': 'processing' },
      }, {
        id: 'taskNo',
        header: 'routes.device.vehicle.vehicles.taskNo',
        filter: { field: 'text' }
      }, {
        id: 'rmsIp',
        header: 'routes.device.vehicle.vehicles.rmsIp',
        filter: { field: 'text' }
      }, {
        id: 'port',
        header: 'routes.device.vehicle.vehicles.port'
      }
      ];
      this._api = 'vehiclesview';
    });
  }

  public get defination() {
    return this._defination;
  }

  public get api() {
    return this._api;
  }

  // yzc - 枚举值转 i18n 键后缀
  public enumKey(value: unknown): string {
    return value === null || value === undefined ? 'unknown' : String(value);
  }

  // yzc - connected：1 启用 / 0 禁用，与滑动开关 checked 一致
  public isVehicleEnabled(row: { connected?: number | string }): boolean {
    return row?.connected === 1 || row?.connected === '1';
  }

  // yzc - 行内启用/禁用：PUT forbidden/{车号}，同设备监控 command(enable|disable)
  public toggleForbidden = async (event: boolean, row: { rmsId: string | number; connected?: number | string }, source?: any) => {
    const nextEnabled = event;
    const command = nextEnabled ? 'enable' : 'disable';
    // yzc - 回滚用 writeValue，只改开关显示不触发 ngModelChange；用 updateValue 会再次进入本方法、重复弹确认/发请求
    const revert = () => { source?.writeValue(!nextEnabled); };

    if (!await this._dialogService.confirm(this._i18nService.translate('shared.notification.confirm'))) {
      revert();
      return;
    }

    const res = await this._httpService.put(`forbidden/${row.rmsId}`, { status: command }).catch(e => {
      this._toastService.show(e.error?.errorMessage ?
        `${this._i18nService.translate(`server.${e.error.errorMessage}`)} (${e.error.errorMessage})` :
        this._i18nService.translate('shared.notification.unknown'));
    });

    if (res !== undefined) {
      this._toastService.show(this._i18nService.translate('shared.notification.success'));
      row.connected = nextEnabled ? 1 : 0;
      this._template?.refresh();
    } else {
      revert();
    }
  };
}
