import { Injectable } from '@angular/core';
import { NzNotificationService } from 'ng-zorro-antd/notification';

type ToastKind = 'success' | 'info' | 'warning' | 'error';

/**
 * 操作提示。成功、消息、提醒至少停 3 秒，文字越长停得越久；失败一直留到手动关闭。
 * 同样的失败已经在屏幕上时不重复弹。
 */
@Injectable({
  providedIn: 'root'
})
export class ToastService {

  constructor(
    private _notification: NzNotificationService
  ) { }

  public success(title: string, detail = ''): void {
    this.open('success', title, detail);
  }

  public info(title: string, detail = ''): void {
    this.open('info', title, detail);
  }

  public warn(title: string, detail = ''): void {
    this.open('warning', title, detail);
  }

  public fail(title: string, detail = ''): void {
    const key = `${title}\n${detail}`.trim();
    if (key) {
      this.open('error', title, detail, key);
    }
  }

  /** key 相同的提示还在屏幕上时，只更新原来那条 */
  private open(kind: ToastKind, title: string, detail: string, key?: string): void {
    title = String(title ?? '').trim();
    detail = String(detail ?? '').trim();
    this._notification.create(kind, escape(title), escape(detail), {
      nzKey: key,
      nzPlacement: 'top',
      nzClass: `toast-${kind}`,
      nzDuration: kind === 'error' ? 0 : Math.max(3000, (title.length + detail.length) * 150)
    });
  }
}

/** 通知组件按 HTML 渲染文字，接口返回的内容一律当纯文本 */
function escape(text: string): string {
  return text.slice(0, 600).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
