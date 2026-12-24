import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom, timeout } from 'rxjs';
import { webApis } from '@app/core/services/http.service';
import type { KernelRouteData } from '../../monitor/floor-map';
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

  /** 未结束的内核作业（含待派车、待人工）；已结束的在“四向车工单记录”页查。 */
  async fetchJobs(): Promise<unknown> {
    return firstValueFrom(
      this.http
        .get<unknown>(`${this.base}/jobs`, {
          params: { activeOnly: 'true', limit: '500' }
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

  /** 某台车正在执行的路线；车空闲时没有步骤 */
  fetchRoute(vehicle: number): Promise<KernelRouteData | null> {
    return firstValueFrom(
      this.http.get<KernelRouteData | null>(`${this.base}/route`, { params: { rmsId: vehicle } }).pipe(timeout(10_000))
    );
  }

  async fetchSiteRuntime(): Promise<KernelSiteRuntime | null> {
    const raw = await firstValueFrom(
      this.http.get<unknown>(`${this.base}/site-runtime`).pipe(timeout(10_000))
    );
    return normalizeSiteRuntime(raw);
  }

  /** 读取指定楼层已停用的充电位格码，失败时温和返回空数组。 */
  async fetchDisabledChargers(layer: number): Promise<string[]> {
    try {
      const raw = await firstValueFrom(
        this.http
          .get<{ disabledChargers?: unknown }>(`${this.base}/floor-traffic`, {
            params: { layer: String(layer) }
          })
          .pipe(timeout(8_000))
      );
      return Array.isArray(raw?.disabledChargers)
        ? raw.disabledChargers.filter((c): c is string => typeof c === 'string')
        : [];
    } catch {
      return [];
    }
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

  /**
   * 四向车设备指令。带作业号时后端实时表与历史表一起查；不带作业号时 history 为 true 只查历史表 device_task_his，
   * 为 false 只查实时表 device_task（调度台底部面板），不传则两张表一起查。
   */
  async fetchDeviceTasks(params: {
    jobId?: string | null;
    routeId?: string | null;
    rmsId?: number | null;
    history?: boolean;
    limit?: number;
  }): Promise<{ supported: boolean; items: KernelDeviceTaskItem[] }> {
    const query: Record<string, string> = { limit: String(params.limit ?? 50) };
    if (params.jobId) query['jobId'] = params.jobId;
    if (params.routeId) query['routeId'] = params.routeId;
    if (params.rmsId != null) query['rmsId'] = String(params.rmsId);
    if (params.history != null) query['history'] = String(params.history);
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
