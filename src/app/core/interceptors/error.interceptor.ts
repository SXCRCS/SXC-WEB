import { Injectable, Injector } from '@angular/core';
import { HttpRequest, HttpHandler, HttpEvent, HttpInterceptor } from '@angular/common/http';
import { Router } from '@angular/router';
import { Observable, throwError } from 'rxjs';
import { map, tap, timeout } from 'rxjs/operators';
import { TranslateService } from '@ngx-translate/core';
import { DialogService } from '@app/core/services/dialog.service';
import { ToastService } from '@app/core/services/toast.service';

@Injectable()
export class ErrorInterceptor implements HttpInterceptor {

  constructor(
    // 直接注入某些依赖会引发循环依赖的错误，因此使用 Injector。例如：const router = this.injector.get(Router)
    private _injector: Injector,
    private _translateService: TranslateService,
    private _dialogService: DialogService,
    private _toastService: ToastService
  ) { }

  private _status: { [key: number]: boolean } = {};

  private actionReason(e: any): string {
    const t = (key: string) => this._translateService.instant(key);
    const body = e?.error;
    const message = typeof body?.message === 'string' ? body.message.trim().slice(0, 320) : '';
    if (e?.name === 'TimeoutError' || [408, 504].includes(e?.status)) return t('shared.notification.actionTimeout');
    if (!(e?.status >= 400 && e.status < 500)) {
      return [body?.done === false ? message : '', t('shared.notification.actionUnknown')].filter(Boolean).join(' · ');
    }
    if (message) return message;
    const validation = Object.values(body?.errors ?? {}).flat().find(v => typeof v === 'string' && v.trim());
    if (typeof validation === 'string') return validation;
    const code = String(body?.errorMessage ?? '').trim();
    const key = 'server.' + code;
    const label = /^\d{1,10}$/.test(code) ? t(key) : '';
    const detail = ['string','number'].includes(typeof body?.attemptedValue) ? body.attemptedValue : '';
    return [label && label !== key ? label + ' (' + code + ')' : code || t('shared.notification.fail'), detail]
      .filter(v => v !== '').join(' · ');
  }

  intercept(request: HttpRequest<unknown>, next: HttpHandler): Observable<HttpEvent<unknown>> {
    const sessionAtRequest = localStorage.getItem('token');
    const postMove = request.method === 'POST' && request.url.endsWith('/api/kernel/manual');
    const recovery = request.method === 'POST' && request.url.endsWith('/api/kernel/flows/recover');
    const barcodeRead = request.method === 'POST' && /\/api\/(?:devices\/scanner-barcode|cells\/barcode)(?:\?|$)/i.test(request.url);
    const deviceWrite = /^(POST|PUT|PATCH|DELETE)$/.test(request.method) &&
      /\/api\/(?:rmstask|instructions|control|devices|forbidden|deviceroute|cells)(?:\/|\?|$)/i.test(request.url);
    let events = next.handle(request);
    if (deviceWrite || postMove) {
      // Unsubscribe only. The server may already have accepted a command; do not retry.
      events = events.pipe(timeout({ each: 20_000 }), map(event => {
        if (deviceWrite && event.type === 4 && (event.body as any)?.done === false) {
          throw { status: 409, error: event.body };
        }
        return event;
      }));
    }
    return events
      .pipe(
        tap(
          e => window['handle'](e),
          e => {
            // Preserve native session/permission/password handling. A kernel 428 isn't a password change.
            const kernelRefusal = postMove && e.status === 428 &&
              ['10001', '10007'].includes(String(e.error?.errorMessage));
            if (kernelRefusal || ![401, 403, 419, 428].includes(e.status)) {
              if (postMove) return; // the move dialog owns its result, including ambiguous admission
              if (recovery) return; // 流程弹窗统一处理，不能把未确认的 555 展示为“请重试”
              if (barcodeRead) {
                const detail = typeof e.error?.message === 'string' ? e.error.message.trim().slice(0, 320) : '';
                const reason = ((e.status >= 400 && e.status < 500) || e.error?.done === false) ? detail : '';
                this._toastService.fail(reason || this._translateService.instant('shared.notification.barcodeReadFailed'));
                return;
              }
              if (deviceWrite) {
                this._toastService.fail(this.actionReason(e));
                return;
              }
            }
            if (!this._status[e.status]) {
              this._status[e.status] = true;
              switch (e.status) {
                case 0:
                  this._dialogService.alert(this._translateService.instant('shared.notification.disconnected')).then(() => {
                    delete this._status[0];
                  });
                  break;
                case 401:
                  if (localStorage.getItem('token') !== sessionAtRequest) {
                    delete this._status[401];
                    break;
                  }
                  // 直接注入 Router 会造成循环依赖，所以：
                  const router = this._injector.get(Router);
                  if (router.url != '/auth/login') {
                    this._dialogService.alert(this._translateService.instant('shared.notification.timeout')).then(() => {
                      delete this._status[401];
                      if (localStorage.getItem('token') !== sessionAtRequest) return;
                      localStorage.removeItem('token');
                      this._dialogService.close();
                      router.navigateByUrl('/auth/login');
                    });
                  }
                  break;
                case 403:
                  this._dialogService.alert(this._translateService.instant('shared.notification.unauthorized')).then(() => {
                    delete this._status[403];
                  });
                  break;
                case 419:
                  this._injector.get(Router).navigateByUrl('/auth/expire');
                  delete this._status[419];
                  break;
                case 428:
                  this._injector.get(Router).navigateByUrl('/auth/initial');
                  delete this._status[428];
                  break;
                case 500:
                  this._dialogService.alert(this._translateService.instant('shared.notification.server')).then(() => {
                    delete this._status[500];
                  });
                  break;
                case 555:
                  this._dialogService.alert(this._translateService.instant('shared.notification.deadlock')).then(() => {
                    delete this._status[555];
                  });
                  break;
              }
            }
            return throwError(e);
          })
      );
  }
}
