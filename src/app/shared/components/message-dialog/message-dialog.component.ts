import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { NzButtonModule } from 'ng-zorro-antd/button';
import { NZ_MODAL_DATA, NzModalRef } from 'ng-zorro-antd/modal';
import { ActionButtonComponent, ActionResult } from '../action-button/action-button.component';

export interface MessageDialogData {
  title: string;
  /** 按 HTML 渲染，接口返回的文字由调用方转义 */
  content: string;
  okText: string;
  /** 没有取消按钮的是告知，不是确认 */
  cancelText?: string;
  /** 危险操作：标题变红，确定按钮要按住 */
  danger?: boolean;
}

/** DialogService 的告知和确认弹窗 */
@Component({
  selector: 'app-message-dialog',
  standalone: true,
  imports: [NzButtonModule, ActionButtonComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h3 [class.danger]="data.danger">{{ data.title }}</h3>
    <div class="body" [innerHTML]="data.content"></div>
    <footer>
      @if (data.cancelText) {
        <button nz-button type="button" (click)="close(false)">{{ data.cancelText }}</button>
      }
      @if (data.danger) {
        <app-action-button tone="danger" [label]="data.okText" [hold]="true" [run]="accept" />
      } @else {
        <button nz-button nzType="primary" type="button" (click)="close(true)">{{ data.okText }}</button>
      }
    </footer>
  `,
  styles: [`
    :host { display: block; color: var(--app-text); }
    h3 { margin: 0; padding: 14px 20px; font-size: 15px; font-weight: 600; border-bottom: 1px solid var(--app-border-split); }
    h3.danger { color: var(--app-error-text); background: var(--app-error-bg); }
    .body { max-height: 60vh; padding: 16px 20px; overflow: auto; line-height: 1.7; white-space: pre-line; }
    footer { display: flex; justify-content: flex-end; gap: 8px; padding: 12px 20px; border-top: 1px solid var(--app-border-split); }
  `]
})
export class MessageDialogComponent {
  protected readonly data = inject<MessageDialogData>(NZ_MODAL_DATA);
  private readonly _modal = inject(NzModalRef);

  protected readonly accept = async (): Promise<ActionResult> => {
    this.close(true);
    return 'cancelled';
  };

  protected close(result: boolean): void {
    this._modal.close(result);
  }
}
