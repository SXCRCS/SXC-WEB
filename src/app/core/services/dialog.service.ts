import { Injectable, TemplateRef, Type } from '@angular/core';
import { NzModalRef, NzModalService } from 'ng-zorro-antd/modal';
import { TranslateService } from '@ngx-translate/core';
import { DialogPromptComponent } from '@app/shared/components/dialog-prompt/dialog-prompt.component';

/**
 * 原对话框配置的兼容参数。dialog.service 对外保持原来的调用方式，
 * 内部已改为 NzModalService。
 */
export interface DialogConfig<D = any> {
  data?: D;
  width?: string | number;
  height?: string | number;
  maxWidth?: string | number;
  maxHeight?: string | number;
  autoFocus?: boolean;
  restoreFocus?: boolean;
  disableClose?: boolean;
  panelClass?: string | string[];
}

@Injectable({
  providedIn: 'root'
})
export class DialogService {

  private readonly actionMessages = new Set<string>();
  private actionQueue: Promise<void> = Promise.resolve();

  constructor(
    private _modal: NzModalService,
    // yzc - 不能注入 I18nService：I18nService 创建时加载语言文件 → 错误拦截器 → 本服务 → I18nService，形成循环依赖，生产包里会拿到空对象导致弹框报错、白屏
    private _translate: TranslateService
  ) { }

  // NzModalService.info renders a string using innerHTML. Treat API feedback as text,
  // and never stack identical dialogs from concurrent/repeated responses.
  public actionAlert(message: string): void {
    const text = String(message).trim().slice(0, 600);
    if (!text || this.actionMessages.has(text)) return;
    this.actionMessages.add(text);
    const escaped = text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    this.actionQueue = this.actionQueue.then(async () => {
      try { await this.alert(escaped); }
      finally { this.actionMessages.delete(text); }
    }).catch(() => { this.actionMessages.delete(text); });
  }

  public alert(content: string, options?: {
    title?: string
  }): Promise<any> {
    return new Promise(resolve => {
      // yzc - alert 改为 NzModalService.info，内容字符串按 HTML 渲染
      const modal = this._modal.info({
        nzTitle: options?.title || this._translate.instant('shared.dialog.title'),
        nzContent: content,
        nzWidth: 600,
        nzOkText: this._translate.instant('shared.dialog.ok').toUpperCase(),
        nzCancelText: null,
        nzMaskClosable: false,
        nzCentered: true
      });
      modal.afterClose.subscribe(() => resolve(true));
    });
  }

  public confirm(content: string, options?: {
    title?: string
  }): Promise<any> {
    return new Promise((resolve, reject) => {
      const modal = this._modal.confirm({
        nzTitle: options?.title || this._translate.instant('shared.dialog.title'),
        nzContent: content,
        nzWidth: 600,
        nzOkText: this._translate.instant('shared.dialog.yes').toUpperCase(),
        nzCancelText: this._translate.instant('shared.dialog.no').toUpperCase(),
        nzMaskClosable: false,
        nzCentered: true,
        // yzc - NZ 11 默认 nzOnOk 返回 undefined，确定/取消关闭结果都是 undefined；确定必须显式返回 true，否则所有确认操作都不会执行
        nzOnOk: () => true
      });
      modal.afterClose.subscribe(result => {
        if (result === true) {
          resolve(true);
        }
        else {
          reject();
        }
      });
    }).catch(() => { });
  }

  public prompt(content: string, value?: string, options?: {
    title?: string,
    type?: 'text' | 'select' | 'number' | 'password',
    range?: number[] | {},
    required?: boolean
  }): Promise<any> {
    return new Promise((resolve, reject) => {
      const modal = this._modal.create({
        nzTitle: options?.title || this._translate.instant('shared.dialog.edit'),
        nzContent: DialogPromptComponent,
        nzWidth: 600,
        nzFooter: null,
        nzClosable: false,
        nzMaskClosable: false
      });
      // NG-ZORRO 22 已移除 nzComponentParams，创建后立即赋值（早于首次变更检测），语义与原来一致
      Object.assign(modal.componentInstance, {
        content: content,
        value: value,
        title: options?.title,
        type: options?.type,
        range: options?.range,
        required: options?.required
      });
      modal.afterClose.subscribe(result => {
        if (result && result.submit) {
          resolve(result.data || '');
        }
        else {
          reject();
        }
      });
    }).catch(() => { });
  }

  public open<T, D = any>(component: Type<T>, config?: DialogConfig<D>): Promise<any> {
    return new Promise(resolve => {
      const modal = this._modal.create(this._componentOptions(component, config));
      if (config?.data !== undefined) {
        // NG-ZORRO 22 已移除 nzComponentParams，创建后立即赋值
        Object.assign(modal.componentInstance, { data: config.data });
      }
      modal.afterClose.subscribe(result => resolve(result));
    });
  }

  public show<T, D = any, R = any>(template: TemplateRef<T>, config?: DialogConfig<D>): NzModalRef<T, R> {
    return this._modal.create({
      nzContent: template,
      nzData: config?.data,
      nzWidth: config?.width || '600px',
      nzFooter: null,
      nzClosable: false,
      nzMaskClosable: !config?.disableClose
    });
  }

  public close(): void {
    this._modal.closeAll();
  }

  private _componentOptions<T>(component: Type<T>, config?: DialogConfig<any>) {
    const options: any = {
      nzContent: component,
      nzWidth: config?.width || '600px',
      nzFooter: null,
      nzClosable: false,
      nzMaskClosable: !config?.disableClose,
      nzAutofocus: config?.autoFocus === true ? 'auto' : null
    };
    if (config?.panelClass) {
      options.nzWrapClassName = typeof config.panelClass === 'string' ?
        config.panelClass :
        config.panelClass.join(' ');
    }
    if (config?.height || config?.maxWidth || config?.maxHeight) {
      options.nzStyle = {
        ...(config.height ? { height: config.height } : {}),
        ...(config.maxWidth ? { maxWidth: config.maxWidth } : {}),
        ...(config.maxHeight ? { maxHeight: config.maxHeight } : {}),
        ...(config.height === '100vh' ? { top: '0px', paddingBottom: '0px' } : {})
      };
      options.nzBodyStyle = {
        padding: '0',
        height: '100%',
        overflow: 'hidden'
      };
    }
    return options;
  }
}
