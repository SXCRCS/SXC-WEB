import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom, timeout } from 'rxjs';
import { webApis } from '@app/core/services/http.service';
import { environment } from '../../../../../environments/environment';
import {
  MockWmsLayer,
  MockWmsPlan,
  MockWmsPlanRequest,
  MockWmsSubmitRequest,
  MockWmsSubmitResult
} from '../models/mock-wms-task.model';

@Injectable({ providedIn: 'root' })
export class MockWmsTaskApi {
  private readonly http = inject(HttpClient);

  private get base(): string {
    return `${webApis['default']}/api/wms-simulation`;
  }

  /** 开发环境显示；构建出来的默认不显示，联调时在 srv.json 里配 testTools: true。 */
  isEnabled(): boolean {
    return !environment.production || (webApis as Record<string, unknown>)['testTools'] === true;
  }

  defaultWhArea(): string {
    return webApis['whArea'] || 'H1';
  }

  loadLayer(layer: number): Promise<MockWmsLayer> {
    return firstValueFrom(this.http.get<MockWmsLayer>(`${this.base}/layers/${layer}`).pipe(timeout(10_000)));
  }

  plan(req: MockWmsPlanRequest): Promise<MockWmsPlan> {
    const { bay, ...params } = req;
    return firstValueFrom(
      this.http
        .get<MockWmsPlan>(`${this.base}/plan`, { params: bay == null ? params : { ...params, bay } })
        .pipe(timeout(10_000))
    );
  }

  /** 走 WMS 的接单接口，和真实 WMS 下单一样；同一任务号重发不会重复建单。 */
  async submitSingleTask(req: MockWmsSubmitRequest): Promise<MockWmsSubmitResult> {
    try {
      const reply = await firstValueFrom(
        this.http
          .post<{ code: number; msg: string }>(`${webApis['default']}/api/wcs/thirdParty/receiveWmsTask`, req)
          .pipe(timeout(15_000))
      );
      return { ok: reply.code === 0, msg: reply.msg };
    } catch (err: any) {
      return { ok: false, msg: err?.message ?? '' };
    }
  }
}
