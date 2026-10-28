// add for KUn
import { Component, ElementRef, ViewChild, ChangeDetectionStrategy } from '@angular/core';
import { DialogService } from '@app/core/services/dialog.service';
import { HttpService } from '@app/core/services/http.service';
import { I18nService } from '@app/core/services/i18n.service';
import { RouterService } from '@app/core/services/router.service';

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  standalone: false,
  selector: 'app-card-login',
  templateUrl: './card-login.component.html',
  styleUrls: ['./card-login.component.scss']
})
export class CardLoginComponent {

  private _loading = false;

  @ViewChild('cardInput')
  private _cardInput: ElementRef<HTMLInputElement>;

  constructor(
    private _dialogService: DialogService,
    private _httpService: HttpService,
    private _i18nService: I18nService,
    private _routerService: RouterService
  ) { }

  public get loading(): boolean {
    return this._loading;
  }

  public onCardSwipe(event: KeyboardEvent): void {
    event.preventDefault();
    const input = event.target as HTMLInputElement;
    const cardNo = input.value.trim();
    input.value = '';
    if (cardNo && !this._loading) {
      this.loginWithCard(cardNo);
    }
  }

  public refocus(): void {
    setTimeout(() => this._cardInput?.nativeElement?.focus());
  }

  private async loginWithCard(cardNo: string): Promise<void> {
    this._loading = true;
    const res: any = await this._httpService.post('sessions', {
      account: cardNo,
      password: cardNo
    }).catch(e => {
      this._loading = false;
      this.refocus();
      switch (e.status) {
        case 401:
          this._dialogService.alert(this._i18nService.translate('layouts.auth.login.fail'));
          break;
        case 423:
          this._dialogService.alert(this._i18nService.translate('layouts.auth.login.frozen'));
          break;
      }
    });
    if (res) {
      this._loading = false;
      localStorage.setItem('token', res.token);
      this._routerService.navigate('/');
    }
  }
}
