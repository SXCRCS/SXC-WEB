import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom, timeout } from 'rxjs';
import { webApis } from '@app/core/services/http.service';
import type { FlowSnapshot } from '../models/flow.model';
import type { HistoryBatch } from '../models/history-export';
import type { KernelDeviceTaskItem, KernelSiteRuntime, KernelUserOpItem, KernelVehicleSummary } from '../models/task-center.models';
import { FlowApi } from './flow.api';
import { normalizeDeviceTasks, normalizeHistory, normalizeSiteRuntime, normalizeUserOps, normalizeVehicles } from './normalizers';

@Injectable({ providedIn: 'root' })
export class KernelTaskApi {
  private readonly http = inject(HttpClient);
  private readonly flowApi = inject(FlowApi);

  private get base() {
    return `${webApis['default']}/api/kernel`;
  }

  /** 内核实时流程（调度工作台）。 */
  fetchFlows(): Promise<FlowSnapshot> {
    return firstValueFrom(this.flowApi.snapshot('legacy'));
  }

  /** 指定控制单号的业务留痕（业务单据页按当前页单号读取）。 */
  fetchBusinessFlows(controlIds: readonly number[]): Promise<FlowSnapshot> {
    return firstValueFrom(this.flowApi.business(controlIds));
  }

  async fetchJobs(activeOnly = false, limit = 200): Promise<unknown> {
    return firstValueFrom(
      this.http
        .get<unknown>(`${this.base}/jobs`, {
          params: { activeOnly: String(activeOnly), limit: String(limit) }
        })
        .pipe(timeout(10_000))
    );
  }

  async fetchVehicles(): Promise<KernelVehicleSummary[]> {
    const raw = await firstValueFrom(
      this.http.get<unknown>(`${this.base}/vehicles`).pipe(timeout(10_000))
    );
    return normalizeVehicles(raw);
  }

  async fetchSiteRuntime(): Promise<KernelSiteRuntime | null> {
    const raw = await firstValueFrom(
      this.http.get<unknown>(`${this.base}/site-runtime`).pipe(timeout(10_000))
    );
    return normalizeSiteRuntime(raw);
  }

  async fetchUserOps(limit = 100): Promise<KernelUserOpItem[]> {
    const raw = await firstValueFrom(
      this.http
        .get<unknown>(`${this.base}/user-ops`, { params: { limit: String(limit) } })
        .pipe(timeout(10_000))
    );
    return normalizeUserOps(raw);
  }

  /** 车任务 / 分段历史（含首尾日期），仅导出使用。 */
  async fetchTaskHistory(detail: string, from: string, to: string): Promise<HistoryBatch> {
    const raw = await firstValueFrom(
      this.http.get<unknown>(`${this.base}/task-history`, { params: { detail, from, to } }).pipe(timeout(60_000))
    );
    return normalizeHistory(raw);
  }

  async fetchDeviceTasks(params: {
    jobId?: string | null;
    rmsId?: number | null;
    limit?: number;
  }): Promise<{ supported: boolean; items: KernelDeviceTaskItem[] }> {
    const query: Record<string, string> = { limit: String(params.limit ?? 50) };
    if (params.jobId) query['jobId'] = params.jobId;
    if (params.rmsId != null) query['rmsId'] = String(params.rmsId);
    try {
      const raw = await firstValueFrom(
        this.http.get<unknown>(`${this.base}/device-tasks`, { params: query }).pipe(timeout(8_000))
      );
      return { supported: true, items: normalizeDeviceTasks(raw) };
    } catch (err: any) {
      const status = Number(err?.status);
      if ([404, 405, 501].includes(status)) {
        return { supported: false, items: [] };
      }
      throw err;
    }
  }
}
