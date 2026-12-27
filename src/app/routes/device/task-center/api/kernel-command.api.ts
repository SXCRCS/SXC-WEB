import { Injectable, inject } from '@angular/core';
import { HttpService } from '@app/core/services/http.service';
import { I18nService } from '@app/core/services/i18n.service';
import type { RecoveryRequest } from '../models/flow.model';
import { problem } from '../models/flow.model';
import type { CommandReceipt, ManualCommandRequest } from '../models/task-center.models';
import { FlowApi } from './flow.api';
import { firstValueFrom } from 'rxjs';

function cleanText(value: unknown): string {
  return typeof value === 'string' ? value.trim().slice(0, 320) : '';
}

/**
 * Centralized kernel write gateway respecting ErrorInterceptor semantics:
 * - POST /api/kernel/manual & /api/kernel/flows/recover NEVER retry on timeout.
 * - Explicitly distinguishes ok / refused / unconfirmed outcomes.
 */
@Injectable({ providedIn: 'root' })
export class KernelCommandApi {
  private readonly http = inject(HttpService);
  private readonly i18n = inject(I18nService);
  private readonly flowApi = inject(FlowApi);

  async executeManual(req: ManualCommandRequest): Promise<CommandReceipt> {
    const bodyPayload: Record<string, any> = {
      action: req.action,
      reason: req.reason || `任务工作台操作: ${req.action}`
    };
    if (req.vehicle != null) bodyPayload['vehicle'] = req.vehicle;
    if (req.cell) bodyPayload['cell'] = req.cell;
    if (req.jobId) bodyPayload['jobId'] = req.jobId;
    if (req.loaded !== undefined) bodyPayload['loaded'] = req.loaded;
    if (req.redispatch !== undefined) bodyPayload['redispatch'] = req.redispatch;
    if (req.backMm != null) bodyPayload['backMm'] = req.backMm;
    if (req.immediate !== undefined) bodyPayload['immediate'] = req.immediate;

    try {
      const res = (await this.http.post('kernel/manual', bodyPayload)) as {
        done?: boolean;
        message?: string;
        operationId?: string | null;
      };
      if (res?.done === true) {
        return {
          outcome: 'ok',
          message: cleanText(res.message) || '指令已受理并执行',
          operationId: res.operationId ?? null
        };
      }
      if (res?.done === false) {
        return {
          outcome: 'refused',
          message: this.formatRefusal(res)
        };
      }
      return {
        outcome: 'unconfirmed',
        message: '未收到明确受理回执，请勿重复下发，请刷新列表核实结果'
      };
    } catch (e: any) {
      return this.classifyError(e);
    }
  }

  async recoverFlow(req: RecoveryRequest): Promise<CommandReceipt> {
    try {
      const res = await firstValueFrom(this.flowApi.recover(req));
      if (res?.done === true) {
        return {
          outcome: 'ok',
          message: cleanText(res.message) || '已通知内核恢复执行',
          operationId: res.operationId ?? null
        };
      }
      return {
        outcome: 'refused',
        message: cleanText(res?.message) || '内核拒绝恢复该流程'
      };
    } catch (e: any) {
      const status = Number(e?.status);
      if ([401, 403, 419].includes(status)) {
        return { outcome: 'refused', silent: true, message: problem(e, true) };
      }
      const timeoutOrServer = e?.name === 'TimeoutError' || [408, 504].includes(status) || !(status >= 400 && status < 500);
      return {
        outcome: timeoutOrServer ? 'unconfirmed' : 'refused',
        message: problem(e, true)
      };
    }
  }

  private classifyError(e: any): CommandReceipt {
    const status = Number(e?.status);
    const body = e?.error;
    const message = body?.done === false ? cleanText(body.message) : '';

    if (status === 503 && body?.issued === false && message) {
      return { outcome: 'refused', message };
    }
    if (e?.name === 'TimeoutError' || status === 408 || status === 504) {
      return {
        outcome: 'unconfirmed',
        message: [message, '请求超时：系统可能已受理该指令，请勿重复提交，请刷新核实。'].filter(Boolean).join(' · ')
      };
    }
    if (!(status >= 400 && status < 500)) {
      return {
        outcome: 'unconfirmed',
        message: [message, '未确认是否执行成功，请先刷新列表核实，切勿重复发送。'].filter(Boolean).join(' · ')
      };
    }
    const code = String(body?.errorMessage ?? '').trim();
    if ([401, 403, 419].includes(status) || (status === 428 && !['10001', '10007'].includes(code))) {
      return { outcome: 'refused', silent: true, message: '', code };
    }
    return {
      outcome: 'refused',
      message: this.formatRefusal(body),
      code
    };
  }

  private formatRefusal(body: any): string {
    const code = String(body?.errorMessage ?? '').trim();
    const translated = ['10001', '10003', '10005', '10007', '10009'].includes(code)
      ? this.i18n.translate('routes.device.monitor.move' + code)
      : '';
    const label = translated && !translated.startsWith('routes.') ? translated : '';
    const validation = Object.values(body?.errors ?? {}).flat().find(v => !!cleanText(v));
    const message = cleanText(body?.message) || cleanText(validation);
    const detail = typeof body?.attemptedValue === 'number'
      ? String(body.attemptedValue)
      : cleanText(body?.attemptedValue);
    return [...new Set([label, message, detail].filter(Boolean))].join(' · ').slice(0, 590) || '操作被内核拒绝';
  }
}
