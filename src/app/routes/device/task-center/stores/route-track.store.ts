import { Injectable, inject, signal } from '@angular/core';
import type { FloorMap, KernelRouteData } from '../../monitor/floor-map';
import { SiteFloorCacheService } from '../../device-core/site-floor-cache.service';
import { KernelTaskApi } from '../api/kernel-task.api';
import { cellCode } from '../models/cell-code';

/** 要显示路线的任务。没有派车或已经结束时 vehicle 为空，只取地图 */
export interface RouteTarget {
  jobId: string | null;
  vehicle: number | null;
  /** 用来判断楼层的格码，按优先顺序 */
  cells: (string | null | undefined)[];
}

/** 展开行里的路线小图数据：跟随页面自己的轮询更新，不另起定时器。随页面提供，不是全局单例 */
@Injectable()
export class RouteTrackStore {
  private readonly api = inject(KernelTaskApi);
  private readonly floors = inject(SiteFloorCacheService);
  private sequence = 0;
  private jobId: string | null = null;

  readonly route = signal<KernelRouteData | null>(null);
  readonly floor = signal<FloorMap | null>(null);

  async show(target: RouteTarget | null): Promise<void> {
    const sequence = ++this.sequence;
    if (!target || target.jobId !== this.jobId) {
      this.route.set(null);
      this.floor.set(null);
    }
    this.jobId = target?.jobId ?? null;
    if (!target) return;
    const [route] = await Promise.all([
      target.vehicle == null ? null : this.api.fetchRoute(target.vehicle).catch(() => null),
      this.floors.ensureLoaded().catch((): void => undefined)
    ]);
    if (sequence !== this.sequence) return;
    // 车可能已经在跑下一单，只认属于这条任务的路线
    this.route.set(route && target.jobId && route.jobId === target.jobId ? route : null);
    const cell = target.cells.map(cellCode).find(Boolean);
    this.floor.set(cell ? this.floors.getFloor(Number(cell.split('-')[0])) : null);
  }
}
