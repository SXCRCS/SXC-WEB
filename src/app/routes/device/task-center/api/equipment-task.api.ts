import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom, timeout } from 'rxjs';
import { HttpService, webApis } from '@app/core/services/http.service';

export interface EquipmentTaskQuery {
  offset?: number;
  limit?: number;
  sort?: string;
  state?: string;
  task?: string;
  originalDevice?: string;
  barcode?: string;
  number?: string;
  /** 不要四向车虚段（LanewayVirtual） */
  excludeVirtual?: boolean;
}

export interface CreateEquipmentTaskPayload {
  type: string;
  device: string;
  forward?: string;
  original?: string;
  destination?: string;
  barcode?: string;
}

@Injectable({ providedIn: 'root' })
export class EquipmentTaskApi {
  private readonly http = inject(HttpService);
  private readonly httpClient = inject(HttpClient);

  list(query: EquipmentTaskQuery = {}): Promise<unknown> {
    const params: Record<string, string> = {
      // 控制单号从小到大，同一张单按执行序号
      sort: query.sort || 'task,index',
      offset: String(query.offset ?? 0),
      limit: String(query.limit ?? 30)
    };
    if (query.excludeVirtual) params['excludeVirtual'] = 'true';
    if (query.state) params['state'] = query.state;
    if (query.task) params['task'] = query.task;
    if (query.originalDevice) params['originalDevice'] = query.originalDevice;
    if (query.barcode) params['barcode'] = query.barcode;
    if (query.number) params['number'] = query.number;
    // 列表轮询需要真正超时并取消请求：HttpService.get 不支持 timeout 选项，这里直接走 HttpClient。
    return firstValueFrom(
      this.httpClient.get<unknown>(`${webApis['default']}/api/instructions`, { params }).pipe(timeout(10_000))
    );
  }

  /** 一张控制单的全部指令，含四向车虚段（判断取消本段会不会连带取消整单） */
  listByTask(task: string): Promise<unknown> {
    return this.http.get('instructions', { task });
  }

  async listDevices(): Promise<string[]> {
    const res = (await this.http.get('devices')) as any;
    const items = Array.isArray(res?.items) ? res.items : [];
    return items.map((d: any) => String(d.id)).filter(Boolean);
  }

  create(payload: CreateEquipmentTaskPayload): Promise<unknown> {
    return this.http.post('instructions', {
      id: 0,
      type: payload.type,
      device: payload.device,
      forward: payload.forward || '',
      original: payload.original || '',
      destination: payload.destination || '',
      barcode: payload.barcode || ''
    });
  }

  resend(id: number): Promise<unknown> {
    return this.http.post('instructions', { id });
  }

  /** id 大于 0 = 本段，小于 0 = 整单 */
  finishOrCancel(id: number, forward: boolean): Promise<unknown> {
    return this.http.delete(`instructions/${id}`, { forward });
  }
}
