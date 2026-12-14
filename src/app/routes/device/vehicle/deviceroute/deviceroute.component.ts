/** lishuo 路径状态：四向车模块下路径列表与改状态入口 */
import { AfterViewInit, Component, TemplateRef, ViewChild, ChangeDetectionStrategy } from '@angular/core';
import { DialogService } from '@app/core/services/dialog.service';
import { CrudComponent } from '@app/routes/.templates/crud/crud.component';
import { DevicerouteEditComponent } from './edit/devicerouteedit.component';

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  standalone: false,
  selector: 'app-device-deviceroute',
  templateUrl: './deviceroute.component.html',
  styleUrls: ['./deviceroute.component.scss'],
  queries: {
    _template: new ViewChild('$crud'),
    _routeFlagColumn: new ViewChild('$flag'),
    _timeColumn: new ViewChild('$time'),
  },
})
export class DevicerouteComponent implements AfterViewInit {
  private _template: CrudComponent;
  private _routeFlagColumn: TemplateRef<any>;
  private _timeColumn: TemplateRef<any>;
  private _defination: any;
  /**
   * lishuo 路径状态：列表接口名（不含查询串）。
   * 与其它 crud 页一致：首次加载不由本组件手写 get，而是由 crud-template 在 [api] 被赋值时
   * 触发 CrudComponent.refresh() → HttpService.get(`deviceroute?sort=&offset=...&limit=...`)。
   * _api 放在 setTimeout 内与 defination 一并赋值，与四向车任务 task.component 相同，避免列模板未就绪。
   */
  private _api: string;

  constructor(private _dialogService: DialogService) {}

  async ngAfterViewInit(): Promise<void> {
    setTimeout(() => {
      this._defination = [
        {
          id: 'id',
          header: 'routes.device.vehicle.deviceroute.routeId',
          filter: { order: 1, field: 'text' },
          transform: (val) => val?.trim() === '' ? null : val
        },
        {
          id: 'start',
          header: 'routes.device.vehicle.deviceroute.routeStart',
          filter: { field: 'text' },
        },
        {
          id: 'end',
          header: 'routes.device.vehicle.deviceroute.routeEnd',
          filter: { field: 'text' },
        },
        {
          id: 'flag',
          header: 'routes.device.vehicle.deviceroute.routeFlag',
          template: this._routeFlagColumn,
          filter: {
            field: 'select',
            range: [
              { id: '1', name: 'routes.device.vehicle.deviceroute.state.1' },
              { id: '0', name: 'routes.device.vehicle.deviceroute.state.0' },
            ],
            transform: (val) => val == null || val === '' ? null : val
          },
        },
        {
          id: 'time',
          header: 'routes.device.vehicle.deviceroute.updateTime',
          template: this._timeColumn,
        },
      ];
      this._api = 'deviceroute';
    });
  }

  public get defination() {
    return this._defination;
  }

  public get api() {
    return this._api;
  }

  /** routeFlag：0 不可用，1 可用；兼容 number / string / boolean */
  public routeFlagStateKey(flag: number | string | boolean | null | undefined): string {
    if (flag === 0 || flag === '0' || flag === false) {
      return 'routes.device.vehicle.deviceroute.state.0';
    }
    if (flag === 1 || flag === '1' || flag === true) {
      return 'routes.device.vehicle.deviceroute.state.1';
    }
    return 'routes.device.vehicle.deviceroute.state.unknown';
  }

  /** lishuo 路径状态：行内修改 routeFlag（0/1） */
  public editPathState = async (row: any) => {
    const result = await this._dialogService.open(DevicerouteEditComponent, {
      data: { row },
    });
    if (result) {
      this._template.refresh();
    }
  };
}
