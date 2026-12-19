import { Injectable, inject } from '@angular/core';
import moment from 'moment';
import { buildErrorXlsxBlob, saveErrorXlsx } from '@app/shared/utilities/error-excel-export';
import { DialogService } from './dialog.service';
import { I18nService } from './i18n.service';
import { ToastService } from './toast.service';

/** 报表导出的公共收尾：空数据提示、生成并保存 xlsx、成功与截断提示。取数和列定义由各页面自己负责。 */
@Injectable({ providedIn: 'root' })
export class ExportService {
  private readonly i18n = inject(I18nService);
  private readonly toast = inject(ToastService);
  private readonly dialog = inject(DialogService);

  async save(name: string, headers: string[], rows: unknown[][], truncated = false): Promise<void> {
    if (!rows.length) {
      this.toast.show(this.i18n.translate('shared.export.empty'));
      return;
    }
    // 设备条码可能带控制字符，写进 XML 会让 Excel 打不开，先去掉。
    const cells = rows.map(row => row.map(x => String(x ?? '').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '')));
    const sheet = name.replace(/[\\/?*[\]:]/g, ' ').slice(0, 31);
    const saved = await saveErrorXlsx(buildErrorXlsxBlob(sheet, headers, cells), `${name}_${moment().format('YYYYMMDDHHmmss')}.xlsx`);
    if (!saved) return;
    if (truncated) this.dialog.actionAlert(this.i18n.translate('shared.export.truncated', { count: rows.length }));
    else this.toast.show(this.i18n.translate('shared.export.success'));
  }

  /** 取数失败提示；这些状态码已由 ErrorInterceptor 弹过，不重复提示。 */
  fail(e: any): void {
    if ([0, 401, 403, 419, 428, 500, 555].includes(e?.status)) return;
    const reason = typeof e?.error?.message === 'string' ? e.error.message.trim().slice(0, 200) : '';
    this.dialog.actionAlert([this.i18n.translate('shared.export.failed'), reason].filter(Boolean).join(' '));
  }
}
