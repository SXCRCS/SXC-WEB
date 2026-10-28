import { AfterViewInit, Component, ViewChild, ChangeDetectionStrategy } from '@angular/core';
import { DialogService } from '@app/core/services/dialog.service';
import { I18nService } from '@app/core/services/i18n.service';
import { ToastService } from '@app/core/services/toast.service';
import { CrudComponent } from '@app/routes/.templates/crud/crud.component';
import { RoleMenuComponent } from './menu/menu.component';

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  standalone: false,
  selector: 'app-basic-role',
  templateUrl: './role.component.html',
  queries: {
    _template: new ViewChild('$crud')
  }
})
export class RoleComponent implements AfterViewInit {

  private _template: CrudComponent;
  private _defination: any;

  constructor(
    private _dialogService: DialogService,
    private _i18nService: I18nService,
    private _toastService: ToastService
  ) { }

  ngAfterViewInit(): void {
    setTimeout(() => {
      this._defination = [{
        id: 'name',
        header: 'routes.basic.role.name',
        filter: { field: 'text' },
        editor: { field: 'text', required: true }
      }, {
        id: 'remark',
        header: 'routes.basic.role.remark',
        editor: { field: 'text' }
      }];
    });
  }

  public get defination() {
    return this._defination;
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

  public menu = async (id: number) => {
    var res: any = await this._dialogService.open(RoleMenuComponent, { data: id });
    if (res && !res.success) {
      this._template.refresh();
    }
  }
};
