import { Injectable } from '@angular/core';
import { NzMessageService } from 'ng-zorro-antd/message';

@Injectable({
  providedIn: 'root'
})
export class ToastService {

  constructor(
    private _message: NzMessageService
  ) { }

  public show(message: string): void {
    this._message.create('info', message, { nzDuration: Math.max(3000, (message?.length ?? 0) * 150) });
  }
}
