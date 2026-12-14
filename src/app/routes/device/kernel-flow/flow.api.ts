import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { map, timeout } from 'rxjs';
import { webApis } from '@app/core/services/http.service';
import { readSnapshot, Source, RecoveryRequest, RecoveryReceipt } from './flow.model';

/** 复用 RCS 原 HttpClient 身份与会话拦截器；不读取令牌，不走旧任务聚合。 */
@Injectable({providedIn: 'root'})
export class FlowApi {
  private readonly http = inject(HttpClient);
  private get url() { return webApis['default'] + '/api/kernel/flows'; }

  snapshot(source: Source | 'legacy') {
    return this.http.get<unknown>(this.url + (source === 'business' ? '/business' : ''), { params: {limit: 50} })
      .pipe(timeout(10000), map(value => readSnapshot(value, source)));
  }

  recover(request: RecoveryRequest) {
    // 请求超时只表示没有收到回执，不得自动重发写入。
    return this.http.post<RecoveryReceipt>(this.url + '/recover', request).pipe(timeout(15000));
  }
}
