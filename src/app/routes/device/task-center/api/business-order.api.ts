import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom, timeout } from 'rxjs';
import { HttpService, webApis } from '@app/core/services/http.service';
import type { HistoryBatch } from '../models/history-export';
import { normalizeHistory } from './normalizers';

export interface BusinessOrderQuery {
  offset?: number;
  limit?: number;
  sort?: string;
  controlID?: string;
  barcode?: string;
  status?: string;
  type?: string;
  startCode?: string;
  endCode?: string;
}

@Injectable({ providedIn: 'root' })
export class BusinessOrderApi {
  private readonly http = inject(HttpService);
  private readonly httpClient = inject(HttpClient);

  /** 未完成的业务单；已完成、已取消的在历史任务记录里查 */
  listOpen(query: BusinessOrderQuery = {}): Promise<unknown> {
    const params: Record<string, string> = {
      open: 'true',
      sort: query.sort || '~beginTime',
      offset: String(query.offset ?? 0),
      limit: String(query.limit ?? 30)
    };
    if (query.controlID) params['controlID'] = query.controlID;
    if (query.barcode) params['barcode'] = query.barcode;
    if (query.status) params['status'] = query.status;
    if (query.type) params['type'] = query.type;
    if (query.startCode) params['startCode'] = query.startCode;
    if (query.endCode) params['endCode'] = query.endCode;
    // 列表轮询需要真正超时并取消请求：HttpService.get 不支持 timeout 选项，这里直接走 HttpClient。
    return firstValueFrom(
      this.httpClient.get<unknown>(`${webApis['default']}/api/control`, { params }).pipe(timeout(10_000))
    );
  }

  /** 已完成 / 已取消控制单的历史（含首尾日期），历史任务记录页使用。 */
  async history(from: string, to: string): Promise<HistoryBatch> {
    const raw = await firstValueFrom(
      this.httpClient.get<unknown>(`${webApis['default']}/api/control/history`, { params: { from, to } }).pipe(timeout(60_000))
    );
    return normalizeHistory(raw);
  }

  create(device: string, barcode: string): Promise<unknown> {
    return this.http.post('control', { device, barcode });
  }
}
