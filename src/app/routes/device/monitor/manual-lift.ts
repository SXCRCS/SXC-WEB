import { HttpService } from '@app/core/services/http.service';
import { I18nService } from '@app/core/services/i18n.service';
import { CommandReceipt } from '../task-center/models/task-center.models';

export type ManualLiftAction = 'PickUp' | 'DropOff' | 'GoCharge' | 'EndCharge';

/** 动作对应的文案前缀：vehicleController.<前缀>Confirm / Rejected / Success */
export function manualActionKey(action: ManualLiftAction): string {
  return 'vehicleController.' + action.replace(/^./, c => c.toLowerCase());
}

function cleanText(value: unknown): string {
  return typeof value === 'string' ? value.trim().slice(0, 320) : '';
}

function formatRefusal(body: any, i18n: I18nService, action: ManualLiftAction): string {
  const code = String(body?.errorMessage ?? '').trim();
  const label = ['10001', '10003', '10007', '10009'].includes(code)
    ? i18n.translate('routes.device.monitor.move' + code)
    : '';
  const validation = Object.values(body?.errors ?? {}).flat().find(v => !!cleanText(v));
  const message = cleanText(body?.message) || cleanText(validation);
  const detail = typeof body?.attemptedValue === 'number'
    ? String(body.attemptedValue)
    : cleanText(body?.attemptedValue);
  const fallback = i18n.translate(manualActionKey(action) + 'Rejected');
  const reason = label || message || cleanText(code) || fallback;
  return [...new Set([reason, message, detail].filter(Boolean))].join(' · ').slice(0, 590);
}

export async function executeManualLift(
  http: HttpService,
  i18n: I18nService,
  vehicleId: number | string,
  action: ManualLiftAction,
  reason: string
): Promise<CommandReceipt> {
  const vehicle = Number(vehicleId);
  if (!Number.isInteger(vehicle) || vehicle <= 0) {
    return { outcome: 'refused', message: i18n.translate('routes.device.monitor.move10009') };
  }
  try {
    const result = await http.post('kernel/manual', {
      action,
      vehicle,
      reason
    }) as { done?: boolean; message?: string };
    if (result?.done === false) {
      return { outcome: 'refused', message: formatRefusal(result, i18n, action) };
    }
    if (result?.done !== true) {
      return { outcome: 'unconfirmed', message: i18n.translate('vehicleController.actionUnknown') };
    }
    const fallbackOk = i18n.translate(manualActionKey(action) + 'Success');
    return { outcome: 'ok', message: cleanText(result.message) || fallbackOk };
  } catch (e: any) {
    const status = Number(e?.status);
    const body = e?.error;
    const message = body?.done === false ? cleanText(body.message) : '';
    if (status === 503 && body?.issued === false && message) {
      return { outcome: 'refused', message };
    }
    if (e?.name === 'TimeoutError' || status === 408 || status === 504) {
      return {
        outcome: 'unconfirmed',
        message: [message, i18n.translate('vehicleController.actionTimeout')].filter(Boolean).join(' · ')
      };
    }
    if (!(status >= 400 && status < 500)) {
      return {
        outcome: 'unconfirmed',
        message: [message, i18n.translate('vehicleController.actionUnknown')].filter(Boolean).join(' · ')
      };
    }
    const code = String(body?.errorMessage ?? '');
    if ([401, 403, 419].includes(status) || (status === 428 && !['10001', '10007'].includes(code))) {
      return { outcome: 'refused', silent: true, message: '' };
    }
    return { outcome: 'refused', message: formatRefusal(body, i18n, action) };
  }
}
