import type { DialogService } from '@app/core/services/dialog.service';
import type { I18nService } from '@app/core/services/i18n.service';

// GET only. A failed read is not an ambiguous command submission.
export const monitorRead = { responseType: 'json' as const, timeout: 10_000 };

export function requireItems(body: any): void {
  if (body?.done === false || !Array.isArray(body?.items)) {
    throw { error: body };
  }
}

export function readIssue(error: any, label: string, i18n: I18nService, dialog: DialogService): string {
  const body = error?.error;
  const detail = typeof body?.message === 'string' ? body.message.trim() : '';
  const timedOut = [408, 504].includes(error?.status) || [body?.name, error?.name].includes('TimeoutError');
  // Only render a short operator-facing reason. Never echo raw HTTP bodies, HTML or local exceptions.
  const safe = (body?.done === false || (error?.status >= 400 && error?.status < 500) || error?.status === 503)
    && !/[<>\r\n]/.test(detail) ? detail.slice(0, 240) : '';
  const message = [i18n.translate(label), safe || (timedOut ? i18n.translate('shared.notification.readTimeout') : '')]
    .filter(Boolean).join(' · ');
  // The existing interceptor already owns connection, session and server alerts.
  if (![0, 401, 403, 419, 428, 500, 555].includes(error?.status)) dialog.actionAlert(message);
  return message;
}
