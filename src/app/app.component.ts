import { Component, ChangeDetectionStrategy } from '@angular/core';
import { I18nService } from '@app/core/services/i18n.service';
import { MediaService } from '@app/core/services/media.service';
import { PressFeedbackService } from '@app/core/services/press-feedback.service';
import { ThemeService } from '@app/core/services/theme.service';

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  standalone: false,
  selector: 'body',
  template: '<router-outlet></router-outlet>',
  host: {
    '[class]': '_class'
  }
})
export class AppComponent {

  constructor(
    _i18nService: I18nService, // 启动时实例化以初始化默认语言
    _pressFeedbackService: PressFeedbackService, // 启动时实例化以挂上全站按压回弹
    private _mediaService: MediaService,
    private _themeService: ThemeService
  ) {
    window['AndroidShell']?.setStatusBarColor(this._themeService.items.find(item => item.theme === _themeService.current).cbg);
    this._mediaService.onchange.subscribe((e: string) => this._class = `media-${this._media = e} theme-${this._theme}`);
    this._themeService.onchange.subscribe((e: string) => this._class = `theme-${this._theme = e} media-${this._media}`);
  }

  private _class: string = `media-${this._mediaService.current} theme-${this._themeService.current}`;
  private _media: string = this._mediaService.current;
  private _theme: string = this._themeService.current;

}
