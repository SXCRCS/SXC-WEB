import { AfterViewInit, Component, TemplateRef, ViewChild, ChangeDetectionStrategy } from '@angular/core';
import { Clipboard } from '@angular/cdk/clipboard';
import { appSettings } from '@app/core/services/setting.service';
import { DialogService } from '@app/core/services/dialog.service';
import { I18nService } from '@app/core/services/i18n.service';
import { ToastService } from '@app/core/services/toast.service';
import { json } from 'vkbeautify';

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  standalone: false,
  selector: 'app-basic-log',
  templateUrl: './log.component.html',
  styleUrls: ['./log.component.scss'],
  queries: {
    _template: new ViewChild('$crud'),
    _timeColumn: new ViewChild('$time'),
    _requestColumn: new ViewChild('$request'),
    _operatorColumn: new ViewChild('$operator'),
    _requestDialog: new ViewChild('$data')
  }
})
export class LogComponent implements AfterViewInit {

  private _timeColumn: TemplateRef<any>;
  private _requestColumn: TemplateRef<any>;
  private _operatorColumn: TemplateRef<any>;
  private _requestDialog: TemplateRef<any>;
  private _defination: any;
  private _api: string;

  constructor(
    private _clipboard: Clipboard,
    private _dialogService: DialogService,
    private _i18nService: I18nService,
    private _toastService: ToastService
  ) { }

  async ngAfterViewInit(): Promise<void> {
    setTimeout(() => {
      this._defination = [{
        id: 'time',
        header: 'routes.basic.log.time',
        template: this._timeColumn,
        sortable: false,
        filter: { order: 4, field: 'date-range' }
      }, {
        id: 'message',
        header: 'routes.basic.log.message',
        sortable: false,
        filter: { order: 3, field: 'text' }
      }, {
        id: 'request',
        header: 'routes.basic.log.request',
        template: this._requestColumn,
        sortable: false
      }, {
        id: 'ipAddress',
        header: 'routes.basic.log.ip',
        sortable: false,
        filter: { order: 2, field: 'text' }
      }, {
        id: 'operator',
        header: 'routes.basic.log.operator',
        template: this._operatorColumn,
        sortable: false,
        filter: { order: 1, field: 'text' }
      }];
      this._api = 'logs';
    });
  }

  public get defination() {
    return this._defination;
  }

  public get api() {
    return this._api;
  }

  public get avatar() {
    return appSettings.defaultAvatar;
  }

  public data = (raw: string) => {
    if (raw) {
      this._dialogService.show(this._requestDialog, {
        data: raw && json(raw, 2),
        autoFocus: false,
        width: '1000px'
      });
    }
  }

  public copy = (text: string) => {
    if (this._clipboard.copy(text)) {
      this._toastService.show(this._i18nService.translate('shared.notification.success'))
    }
  }
}
