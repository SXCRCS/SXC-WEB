import { Component, ChangeDetectionStrategy } from '@angular/core';
import { debounce } from 'lodash-es';
import { HttpService } from '@app/core/services/http.service';
import { I18nService } from '@app/core/services/i18n.service';
import { ToastService } from '@app/core/services/toast.service';

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  standalone: false,
  selector: 'app-basic-params',
  templateUrl: './param.component.html',
  styleUrls: ['./param.component.scss']
})
export class ParamComponent {

  private _section: string = 'section1';
  private _debounce: any = debounce((key: string, value: any) => this._httpService.post('params', { key, value })
    .catch(() => this._toastService.fail(this._i18nService.translate('shared.notification.fail'))), 1000);
  private _params: {
    p1?: string // 示例
  } = {};

  constructor(
    private _httpService: HttpService,
    private _i18nService: I18nService,
    private _toastService: ToastService
  ) {
    this._httpService.join(
      this._httpService.get('params?key=p1') // 示例
    ).then((res: string[]) => {
      this._params.p1 = res[0];              // 示例
    });
  }

  public get section() {
    return this._section;
  }

  public get p1() {         // 示例
    return this._params.p1; // 示例
  }                         // 示例

  public set p1(value: string) {                              // 示例
    (this._params.p1 = value) && this._debounce('p1', value); // 示例
  }                                                           // 示例

  public onScroll(e: HTMLElement): void {
    this._section = e.classList[0];
  }

  public scrollInto(e: HTMLElement): void {
    e.scrollIntoView({ behavior: 'smooth' });
  }
}
