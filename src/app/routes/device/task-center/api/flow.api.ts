import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { map, timeout } from 'rxjs';
import { webApis } from '@app/core/services/http.service';
import { readSnapshot, RecoveryRequest, RecoveryReceipt, SnapshotSource } from '../models/flow.model';

/** flows 最近窗口条数（后端 limit 允许 1..100）。 */
export const FLOW_WINDOW = 50;

/** 复用 RCS 原 HttpClient 身份与会话拦截器；不读取令牌，不走旧任务聚合。 */
@Injectable({ providedIn: 'root' })
export class FlowApi {
  private readonly http = inject(HttpClient);
  private get url() { return webApis['default'] + '/api/kernel/flows'; }

  /** 最近窗口：legacy 为内核实时流程，business 为最近的业务留痕（注意力面板）。 */
  snapshot(source: SnapshotSource) {
    return this.read(source, { limit: FLOW_WINDOW });
  }

  /** 按控制单号读取业务留痕：GET flows/business?controlIds=1,2,3（1~100 个正整数）。 */
  business(controlIds: readonly number[]) {
    return this.read('business', { controlIds: controlIds.join(',') });
  }

  recover(request: RecoveryRequest) {
    // 请求超时只表示没有收到回执，不得自动重发写入。
    return this.http.post<RecoveryReceipt>(this.url + '/recover', request).pipe(timeout(15000));
  }

  private read(source: SnapshotSource, params: Record<string, string | number>) {
    return this.http.get<unknown>(this.url + (source === 'business' ? '/business' : ''), { params })
      .pipe(timeout(10000), map(value => readSnapshot(value, source)));
  }
}
