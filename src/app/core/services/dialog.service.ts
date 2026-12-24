import { Injectable, TemplateRef, Type } from '@angular/core';
import { NzModalRef, NzModalService } from 'ng-zorro-antd/modal';
import { TranslateService } from '@ngx-translate/core';
import { MessageDialogComponent, MessageDialogData } from '@app/shared/components/message-dialog/message-dialog.component';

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

  constructor(
    private _modal: NzModalService,
    // yzc - 不能注入 I18nService：I18nService 创建时加载语言文件 → 错误拦截器 → 本服务 → I18nService，形成循环依赖，生产包里会拿到空对象导致弹框报错、白屏
    private _translate: TranslateService
  ) { }

  /** 告知，用户点确定后继续。失败提示用 ToastService.fail，不用弹窗 */
  public alert(content: string, options?: { title?: string }): Promise<boolean> {
    return this._message({
      title: options?.title || this._translate.instant('shared.dialog.title'),
      content,
      okText: this._translate.instant('shared.dialog.ok')
    });
  }

  /**
   * 确认。okText 写具体动作（“停用”而不是“是”）。
   * danger：不能挽回、会让设备动作或会改 WMS 的操作，确定按钮要按住约 1 秒。
   * 页面上有按钮可以依附时，优先用 ActionButton 的 hold / confirm，不弹窗。
   */
  public confirm(content: string, options?: { title?: string, okText?: string, danger?: boolean }): Promise<boolean> {
    return this._message({
      title: options?.title || this._translate.instant('shared.dialog.title'),
      content,
      okText: options?.okText || this._translate.instant('shared.dialog.ok'),
      cancelText: this._translate.instant('action.back'),
      danger: options?.danger
    });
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

  private _message(data: MessageDialogData): Promise<boolean> {
    return new Promise(resolve => {
      this._modal.create({
        nzContent: MessageDialogComponent,
        nzData: data,
        nzWidth: 440,
        nzBodyStyle: { padding: '0' },
        nzFooter: null,
        nzClosable: false,
        nzMaskClosable: false,
        nzCentered: true
      }).afterClose.subscribe(result => resolve(result === true));
    });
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
