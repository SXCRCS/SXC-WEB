import { Component, ChangeDetectionStrategy } from '@angular/core';
import { ThemeService } from '@app/core/services/theme.service';

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  standalone: false,
  selector: 'app-auth',
  templateUrl: './auth.component.html',
  styleUrls: ['./auth.component.scss']
})
export class AuthComponent {

  constructor(
    private _themeService: ThemeService
  ) {
    window['AndroidShell']?.setStatusBarColor(this._themeService.items.find(item => item.theme === _themeService.current).cbg);
  }

  public get theme(): string {
    return this._themeService.current;
  };

}
