import { Injectable, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom, timeout } from 'rxjs';
import { FloorMap, buildFloor } from '../monitor/floor-map';
import { monitorEquipment } from '../monitor/monitor-fleet';

export interface FloorDeviceMeta {
  id: string;
  type: string;
  model?: 'transfer' | 'dispenser';
  pickByCell: boolean;
  layer: number;
}

interface AreaCacheEntry {
  layout: any;
  devices: Record<string, FloorDeviceMeta>;
  layerNames: unknown[];
  rgvIds: string[];
  defaultOriginal: boolean;
  floors: Map<string, FloorMap | null>;
}

/**
 * Shared 2D site layout and FloorMap cache without any Three.js dependency.
 * Guarantees reference stability per (scope, tier, original) so FloorComponent
 * skips SVG FloorWindow rebuilds when switching between tasks on the same floor.
 */
@Injectable({ providedIn: 'root' })
export class SiteFloorCacheService {
  private readonly http = inject(HttpClient);
  private readonly areas: AreaCacheEntry[] = [];
  private loadPromise: Promise<void> | null = null;

  readonly loaded = signal(false);
  readonly error = signal<string>('');

  async ensureLoaded(): Promise<void> {
    if (this.areas.length) {
      this.loaded.set(true);
      return;
    }
    if (this.loadPromise) return this.loadPromise;

    this.loadPromise = (async () => {
      try {
        const data = await firstValueFrom(
          this.http.get<any[]>(`assets/settings/3d.json?timestamp=${Date.now()}`).pipe(timeout(15_000))
        );
        if (
          !Array.isArray(data) ||
          !data.length ||
          data.some(
            area =>
              !area ||
              ![area.layer, area.stock, area.track].some(rows => Array.isArray(rows) && rows.length) ||
              (area.layer != null && !Array.isArray(area.layer)) ||
              (area.device != null && !Array.isArray(area.device))
          )
        ) {
          throw new Error('Invalid map layout');
        }

        this.areas.length = 0;
        for (const rawArea of data) {
          const normalizedDevice = monitorEquipment(rawArea.device);
          const layout = { ...rawArea, device: normalizedDevice };
          const devices: Record<string, FloorDeviceMeta> = Object.create(null);
          for (const item of normalizedDevice) {
            devices[item.id] = {
              id: item.id,
              type: item.type,
              model: item.model,
              pickByCell: item.pickByCell === true,
              layer: item.layer ?? 0
            };
          }
          const rgvIds = normalizedDevice
            .filter((item: any) => item.type === 'rgv')
            .map((item: any) => String(item.id))
            .sort((a: string, b: string) => a.localeCompare(b, undefined, { numeric: true }));

          const defaultOriginal = !this.computeWide(layout);
          this.areas.push({
            layout,
            devices,
            layerNames: Array.isArray(layout.layer) ? layout.layer : [],
            rgvIds,
            defaultOriginal,
            floors: new Map()
          });
        }
        this.error.set('');
        this.loaded.set(true);
      } catch (err: any) {
        this.loadPromise = null;
        this.error.set(typeof err?.message === 'string' && err.message ? err.message : '地图配置加载失败');
        this.loaded.set(false);
      }
    })();

    return this.loadPromise;
  }

  tiers(scopeIndex = 0): number[] {
    const area = this.areas[scopeIndex];
    if (!area) return [];
    const count = Math.max(
      area.layout.layer?.length || 0,
      area.layout.stock?.length || 0,
      area.layout.track?.length || 0
    );
    const result: number[] = [];
    for (let tier = 1; tier <= count; tier++) {
      if (this.getFloor(tier, scopeIndex)) result.push(tier);
    }
    return result;
  }

  layerNames(scopeIndex = 0): unknown[] {
    return this.areas[scopeIndex]?.layerNames ?? [];
  }

  rgvDeviceIds(scopeIndex = 0): string[] {
    return this.areas[scopeIndex]?.rgvIds ?? [];
  }

  defaultOriginal(scopeIndex = 0): boolean {
    return this.areas[scopeIndex]?.defaultOriginal ?? false;
  }

  deviceInfo(id: string, scopeIndex = 0): FloorDeviceMeta | undefined {
    return this.areas[scopeIndex]?.devices[id];
  }

  /**
   * Returns a cached FloorMap reference for (scopeIndex, tier, original).
   * Calling this repeatedly for the same tier returns the exact same object reference.
   */
  getFloor(tier: number | null | undefined, scopeIndex = 0, original?: boolean): FloorMap | null {
    if (!tier || !Number.isInteger(tier) || tier < 1) return null;
    const area = this.areas[scopeIndex];
    if (!area) return null;
    const useOriginal = original ?? area.defaultOriginal;
    const key = `${tier}:${useOriginal ? 'orig' : 'wide'}`;
    if (area.floors.has(key)) {
      return area.floors.get(key) ?? null;
    }
    const map = buildFloor(area.layout, tier - 1, id => area.devices[id] ?? null, useOriginal);
    area.floors.set(key, map);
    return map;
  }

  private computeWide(layout: any): boolean {
    let maxRow = 0;
    let maxBay = 0;
    for (const group of [...(layout.stock || []), ...(layout.track || [])]) {
      for (const [, , row, bay] of group || []) {
        maxRow = Math.max(maxRow, Number(row) || 0);
        maxBay = Math.max(maxBay, Number(bay) || 0);
      }
    }
    return maxRow >= maxBay;
  }
}
