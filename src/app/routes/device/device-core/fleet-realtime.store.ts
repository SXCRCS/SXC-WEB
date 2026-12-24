import { Injectable, NgZone, inject, signal } from '@angular/core';
import { HttpService } from '@app/core/services/http.service';
import { SignalrService } from '@app/core/services/signalr.service';
import { cloneDeep } from 'lodash-es';
import { FloorMap, FloorVehicle, cellId, vehicleDisplayState } from '../monitor/floor-map';
import { GalaxisFeedback } from '../monitor/galaxis-feedback';
import { monitorRead } from '../monitor/monitor-read';
import {
  allowedRgv,
  galaxisKind,
  isRgvKind,
  liftCells,
  objectData,
  placedRgvRaw,
  stableVehicleState,
  validDeviceId
} from '../monitor/monitor-fleet';
import { SiteFloorCacheService } from './site-floor-cache.service';

export interface VehicleRealtimeSnapshot {
  id: string;
  state: string;
  loaded: boolean;
  enabled: boolean;
  positionUnknown: boolean;
  raw: Record<string, any>;
}

/**
 * Ref-counted singleton holding one shared SignalR 'monitor' hub connection,
 * cell cargo occupancy, and normalized live vehicle states for task pages.
 * Keeps zero Three.js dependencies and disconnects automatically when unused.
 */
@Injectable({ providedIn: 'root' })
export class FleetRealtimeStore {
  private readonly http = inject(HttpService);
  private readonly signalr = inject(SignalrService);
  private readonly floorCache = inject(SiteFloorCacheService);
  private readonly zone = inject(NgZone);

  private refCount = 0;
  private stopTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private cellPollTimer: ReturnType<typeof setTimeout> | null = null;
  private hub: any = null;
  private started = false;
  /** 启停代次：stop() 后旧 start()/连接的异步续体一律作废，避免立即 acquire() 时重复连接。 */
  private generation = 0;

  private scopeRgv = new Set<string>();
  private galaxisRgv = new Set<string>();
  private legacyRgv = new Set<string>();
  private deviceTypes: Record<string, string> = Object.create(null);
  private rgvLive: Record<string, boolean> = Object.create(null);
  private pendingBroadcast: Record<string, any> | null = null;
  private snapshot: Record<string, VehicleRealtimeSnapshot> = Object.create(null);

  private readonly liftFeedback = new GalaxisFeedback(id => this.expireVehicle(id));
  /** 轿厢格 → 提升机编号；提升机上报的"轿厢有物"；轿厢有物但没有四向车的起始时刻 */
  private readonly liftCellsMap = new Map<string, string>();
  private readonly liftOccupied = new Map<string, boolean>();
  private readonly liftCargoSince = new Map<string, number>();

  readonly connected = signal(false);
  readonly loadedCells = signal<Set<string>>(new Set());
  readonly vehicles = signal<Readonly<Record<string, VehicleRealtimeSnapshot>>>({});
  /** 非四向车设备（输送线/移栽/提升机/轨道车/扫码器）实时状态变更版本号 */
  readonly equipmentVersion = signal(0);
  readonly lastUpdatedAt = signal(0);

  /** 读取单台 Galaxis 穿梭板的实时托板/货架反馈（仅认 SignalR 新鲜周期帧，3 秒超时自动退回未知）。 */
  readLiftFeedback(id: string) {
    return this.liftFeedback.read(String(id));
  }

  acquire(): () => void {
    this.refCount++;
    if (this.stopTimer) {
      clearTimeout(this.stopTimer);
      this.stopTimer = null;
    }
    if (!this.started) {
      void this.start();
    }
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.refCount = Math.max(0, this.refCount - 1);
      if (this.refCount === 0 && !this.stopTimer) {
        this.stopTimer = setTimeout(() => {
          if (this.refCount === 0) this.stop();
        }, 1500);
      }
    };
  }

  /**
   * Projects live vehicle positions onto a specific FloorMap without mutating the FloorMap itself.
   */
  projectFloorVehicles(
    map: FloorMap | null,
    record: Readonly<Record<string, VehicleRealtimeSnapshot>> = this.vehicles()
  ): FloorVehicle[] {
    if (!map) return [];
    const list: FloorVehicle[] = [];
    const ids = Object.keys(record).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    for (const id of ids) {
      const entry = record[id];
      const coord = this.extractCoordinate(entry?.raw);
      if (!coord || coord.tier !== map.tier || coord.bay <= 0 || coord.row <= 0) continue;
      const code = cellId(coord.tier, coord.bay, coord.row);
      const cell = map.cells.get(code);
      if (!cell) continue;
      list.push({
        id,
        cell: cell.id,
        x: cell.x,
        y: cell.y,
        state: vehicleDisplayState(entry),
        loaded: !!entry?.loaded
      });
    }
    return list;
  }

  async refreshCells(): Promise<void> {
    if (!this.started || (typeof document !== 'undefined' && document.hidden)) return;
    try {
      const rows = await this.http.get('cells', undefined, monitorRead);
      if (!Array.isArray(rows) || !this.started) return;
      const next = new Set<string>();
      for (const row of rows as any[]) {
        if (typeof row?.id === 'string' && /^\d{2}-\d{2}-\d{2}$/.test(row.id) && (row.loaded === true || row.loaded === 1)) {
          next.add(row.id);
        }
      }
      this.loadedCells.set(next);
    } catch {
      // Soft failure: preserve existing loaded cells on transient polling errors.
    }
  }

  private async start(): Promise<void> {
    if (this.started) return;
    this.started = true;
    const gen = ++this.generation;

    await this.floorCache.ensureLoaded();
    if (gen !== this.generation) return;

    this.scopeRgv = new Set(this.floorCache.rgvDeviceIds(0));
    this.liftCellsMap.clear();
    this.liftOccupied.clear();
    this.liftCargoSince.clear();
    this.snapshot = Object.create(null);
    for (const id of this.scopeRgv) {
      this.snapshot[id] = {
        id,
        state: 'offline',
        loaded: false,
        enabled: false,
        positionUnknown: true,
        raw: {}
      };
    }

    await Promise.allSettled([this.bootstrapDevices(), this.bootstrapVehicles(), this.refreshCells()]);
    if (gen !== this.generation) return;

    if (this.pendingBroadcast) {
      this.applyBroadcast(this.pendingBroadcast);
      this.pendingBroadcast = null;
    } else {
      this.publishVehicles();
    }

    await this.connectHub(gen);
    if (gen !== this.generation) return;
    this.scheduleCellPoll();
  }

  private stop(): void {
    this.started = false;
    this.generation++;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.cellPollTimer) {
      clearTimeout(this.cellPollTimer);
      this.cellPollTimer = null;
    }
    this.liftFeedback.clear();
    this.liftCellsMap.clear();
    this.liftOccupied.clear();
    this.liftCargoSince.clear();
    this.floorCache.resetDeviceStates(0);
    this.equipmentVersion.update(v => v + 1);
    this.connected.set(false);
    try {
      this.hub?.stop();
    } catch {
      // Ignore hub stop errors during teardown.
    }
    this.hub = null;
    this.pendingBroadcast = null;
  }

  private scheduleCellPoll(): void {
    if (this.cellPollTimer) clearTimeout(this.cellPollTimer);
    if (!this.started) return;
    // 轮询放在 zone 外：refreshCells 只更新 signal。
    this.cellPollTimer = this.zone.runOutsideAngular(() => setTimeout(async () => {
      await this.refreshCells();
      this.scheduleCellPoll();
    }, 15_000));
  }

  private async bootstrapDevices(): Promise<void> {
    try {
      const res: any = await this.http.get('devices', undefined, monitorRead);
      if (!Array.isArray(res?.items) || !this.started) return;
      const equipmentUpdates: Record<string, any> = Object.create(null);
      for (const item of res.items) {
        if (!objectData(item) || !validDeviceId(item.id)) continue;
        const id = String(item.id);
        const mapType = this.floorCache.deviceInfo(id)?.type;
        const rgv = mapType !== 'railCar' && (isRgvKind(item.type) || this.scopeRgv.has(id));
        if (rgv && !allowedRgv(this.scopeRgv, id, item.type)) continue;
        let raw: any = {};
        try {
          raw = typeof item.data === 'string' ? JSON.parse(item.data) : item.data;
        } catch {
          raw = {};
        }
        if (!objectData(raw)) raw = {};
        const status = {
          raw,
          loaded: item.loaded,
          state: typeof item.state === 'string' ? item.state.toLowerCase() : 'offline',
          error: item.error,
          instruction: item.instruction,
          enabled: item.enabled !== undefined ? !!item.enabled : true
        };
        if (mapType === 'elevator') {
          for (const cell of liftCells(item.parameter)) this.liftCellsMap.set(cell, id);
        }
        if (mapType === 'railCar' || !rgv) {
          equipmentUpdates[id] = status;
          continue;
        }
        this.deviceTypes[id] = 'Rgv';
        if (galaxisKind(raw)) this.galaxisRgv.add(id);
        else if (isRgvKind(item.type)) this.legacyRgv.add(id);
        const placed = this.placeRgv(raw);
        this.snapshot[id] = {
          id,
          raw: placed.raw,
          loaded: !!item.loaded,
          state: 'offline',
          enabled: item.enabled !== undefined ? !!item.enabled : true,
          positionUnknown: placed.positionUnknown
        };
      }
      this.applyLiftCargo(equipmentUpdates);
      let equipChanged = false;
      for (const [id, status] of Object.entries(equipmentUpdates)) {
        if (this.floorCache.updateDeviceState(id, status, 0)) {
          equipChanged = true;
        }
      }
      if (equipChanged) {
        this.equipmentVersion.update(v => v + 1);
      }
    } catch {
      // Keep running with whatever live SignalR broadcasts arrive.
    }
  }

  private async bootstrapVehicles(): Promise<void> {
    try {
      const res: any = await this.http.get('vehiclesview', undefined, monitorRead);
      if (!Array.isArray(res?.items) || !this.started) return;
      for (const vehicle of res.items) {
        if (!objectData(vehicle) || !validDeviceId(vehicle.rmsId)) continue;
        const id = String(vehicle.rmsId);
        if (!allowedRgv(this.scopeRgv, id, 'Rgv') || this.rgvLive[id]) continue;
        this.deviceTypes[id] ??= 'Rgv';
        const prior = this.snapshot[id];
        const placed = this.placeRgv({
          ...prior?.raw,
          BatteryStatus: vehicle.battey,
          currentCell: vehicle.currentCell,
          realCell: vehicle.realCell
        });
        this.snapshot[id] = {
          id,
          raw: placed.raw,
          loaded: prior?.loaded ?? false,
          state: 'offline',
          enabled: vehicle.connected == null ? (prior?.enabled ?? true) : Number(vehicle.connected) === 1,
          positionUnknown: placed.positionUnknown
        };
      }
    } catch {
      // Optional view fallback; ignore failures cleanly.
    }
  }

  private async connectHub(gen: number): Promise<void> {
    if (gen !== this.generation) return;
    try {
      const hub = await this.signalr.connect('monitor', {
        broadcast: (payload: any) => {
          if (gen !== this.generation) return;
          let data = payload;
          try {
            data = typeof data === 'string' ? JSON.parse(data) : data;
          } catch {
            return;
          }
          if (!objectData(data)) return;
          const cleaned = Object.fromEntries(
            Object.entries(data).filter(([k, v]) => validDeviceId(k) && objectData(v))
          );
          if (!this.floorCache.loaded()) {
            this.pendingBroadcast = this.pendingBroadcast || {};
            for (const key of Object.keys(cleaned)) {
              if (galaxisKind((cleaned[key] as any)?.raw)) continue;
              this.pendingBroadcast[key] = this.mergeRawData(this.pendingBroadcast[key], cleaned[key]);
            }
            return;
          }
          this.applyBroadcast(cleaned);
        }
      });

      if (gen !== this.generation) {
        hub?.stop();
        return;
      }
      this.hub = hub;
      this.hub.onreconnecting(() => {
        this.connected.set(false);
        this.clearPositions();
      });
      this.hub.onclose(() => {
        this.connected.set(false);
        this.clearPositions();
        // 自动重连放弃后（不是本 store 主动 stop）仍有订阅者时，按 5 秒节奏重新建连。
        if (this.hub === hub && gen === this.generation && this.refCount > 0) {
          this.hub = null;
          this.scheduleReconnect(gen);
        }
      });
      this.hub.onreconnected(() => {
        this.connected.set(true);
        void this.refreshCells();
      });
      this.connected.set(true);
      void this.refreshCells();
    } catch {
      this.connected.set(false);
      this.scheduleReconnect(gen);
    }
  }

  private scheduleReconnect(gen: number): void {
    if (gen !== this.generation) return;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    // 重连定时器放在 zone 外：hub 回调只更新 signal。
    this.reconnectTimer = this.zone.runOutsideAngular(() => setTimeout(() => {
      this.reconnectTimer = null;
      void this.connectHub(gen);
    }, 5000));
  }

  private applyBroadcast(data: Record<string, any>): void {
    const cellSet = new Set(this.loadedCells());
    let cellChanged = false;
    for (const [key, change] of Object.entries(data)) {
      if (/^\d{2}-\d{2}-\d{2}$/.test(key) && typeof change?.loaded === 'boolean') {
        if (change.loaded) {
          if (!cellSet.has(key)) { cellSet.add(key); cellChanged = true; }
        } else if (cellSet.delete(key)) {
          cellChanged = true;
        }
      }
    }
    if (cellChanged) this.loadedCells.set(cellSet);

    const fleetFrames = Object.fromEntries(
      Object.entries(data).filter(([id, change]) =>
        this.floorCache.deviceInfo(id)?.type !== 'railCar' &&
        allowedRgv(this.scopeRgv, id, this.deviceTypes[id], change?.raw)
      )
    );
    const fresh = this.liftFeedback.accept(fleetFrames);
    let vehicleChanged = false;
    const equipmentUpdates: Record<string, any> = Object.create(null);

    for (const key of Object.keys(data)) {
      const change = data[key];
      if (!objectData(change)) continue;
      const reported = typeof change.state === 'string' ? change.state.trim().toLowerCase() : '';
      const info = this.floorCache.deviceInfo(key);
      const isRailCar = info?.type === 'railCar';
      const rgv =
        !isRailCar &&
        (this.scopeRgv.has(key) ||
          isRgvKind(this.deviceTypes[key]) ||
          galaxisKind(change.raw) ||
          !!this.snapshot[key]);

      if (isRailCar || (!rgv && info)) {
        const normalizedChange: Record<string, any> = { ...change };
        if (reported) normalizedChange['state'] = reported;
        else delete normalizedChange['state'];
        if (typeof normalizedChange['enabled'] === 'string') {
          if (normalizedChange['enabled'] === 'disable') normalizedChange['enabled'] = false;
          else if (normalizedChange['enabled'] === 'enable') normalizedChange['enabled'] = true;
          else delete normalizedChange['enabled'];
        }
        equipmentUpdates[key] = this.mergeRawData(info?.data, normalizedChange);
        continue;
      }

      if (!rgv || !allowedRgv(this.scopeRgv, key, this.deviceTypes[key], change.raw)) continue;

      this.deviceTypes[key] ??= 'Rgv';
      const prior = this.snapshot[key];
      const firstGalaxis = galaxisKind(change.raw) && !this.galaxisRgv.has(key);
      if (galaxisKind(change.raw)) this.galaxisRgv.add(key);
      const isGalaxis = this.galaxisRgv.has(key);

      let next: VehicleRealtimeSnapshot | null = null;
      if (reported === 'offline' || reported === 'disabled') {
        next = this.unlocated(key, reported);
      } else if (isGalaxis) {
        if (!fresh.has(key)) {
          const seq = change.raw?.seqNo;
          if (galaxisKind(change.raw) && seq !== 0 && (change.raw?.deviceType !== 1 || !Number.isInteger(seq) || seq < 1 || seq > 255)) {
            next = this.unlocated(key);
          } else if (firstGalaxis) {
            next = this.unlocated(key);
          } else if (typeof change.enabled === 'boolean' && prior) {
            next = { ...prior, enabled: change.enabled };
          } else {
            continue;
          }
        } else {
          const placed = this.placeRgv(change.raw, true);
          next = {
            id: key,
            raw: placed.raw,
            loaded: change.loaded !== undefined ? !!change.loaded : (prior?.loaded ?? false),
            enabled: typeof change.enabled === 'boolean' ? change.enabled : (prior?.enabled || !this.legacyRgv.has(key)),
            positionUnknown: placed.positionUnknown,
            state: placed.positionUnknown ? 'offline' : stableVehicleState(reported || prior?.state)
          };
        }
      } else {
        const merged = this.mergeRawData(prior, change);
        const positionFrame =
          objectData(change.raw) && ['Tier', 'Bay', 'Row', 'realCell', 'currentCell'].some(f => f in change.raw);
        const point = this.placeRgv(positionFrame ? change.raw : merged.raw);
        const canReport = positionFrame || (prior && !['offline', 'disabled'].includes(prior.state));
        const mergedRaw = point.positionUnknown ? placedRgvRaw({ ...merged.raw, ...point.raw }, () => false).raw : { ...merged.raw, ...point.raw };
        next = {
          id: key,
          raw: mergedRaw,
          loaded: change.loaded !== undefined ? !!change.loaded : (prior?.loaded ?? false),
          enabled: typeof change.enabled === 'boolean' ? change.enabled : (prior?.enabled ?? true),
          positionUnknown: point.positionUnknown,
          state: this.legacyRgv.has(key) && canReport && !point.positionUnknown
            ? stableVehicleState(reported || prior?.state)
            : 'offline'
        };
      }

      if (next) {
        this.rgvLive[key] = true;
        this.snapshot[key] = next;
        vehicleChanged = true;
      }
    }

    if (vehicleChanged) {
      this.publishVehicles();
    }

    this.applyLiftCargo(equipmentUpdates);
    let equipChanged = false;
    for (const [id, status] of Object.entries(equipmentUpdates)) {
      if (this.floorCache.updateDeviceState(id, status, 0)) {
        equipChanged = true;
      }
    }
    if (equipChanged) {
      this.equipmentVersion.update(v => v + 1);
    }
  }

  /**
   * 提升机的"轿厢有物"分不出车和托盘：轿厢里有四向车时不算有货。
   * 车的位置比提升机信号晚到约半秒，没有车要持续 1.5 秒才算有货，避免车进出轿厢时闪一下。
   */
  private applyLiftCargo(updates: Record<string, any>): void {
    const withCar = new Set(
      Object.values(this.snapshot).map(v =>
        v?.positionUnknown ? undefined : this.liftCellsMap.get(cellId(v?.raw?.Tier, v?.raw?.Bay, v?.raw?.Row))
      )
    );
    for (const id of new Set(this.liftCellsMap.values())) {
      const reported = updates[id]?.loaded;
      if (reported !== undefined && reported !== null) this.liftOccupied.set(id, !!reported);
      if (!this.liftOccupied.get(id) || withCar.has(id)) this.liftCargoSince.delete(id);
      else if (!this.liftCargoSince.has(id)) this.liftCargoSince.set(id, Date.now());
      const since = this.liftCargoSince.get(id);
      const loaded = since !== undefined && Date.now() - since >= 1500;
      const priorLoaded = !!this.floorCache.deviceInfo(id)?.data?.['loaded'];
      if (updates[id] || loaded !== priorLoaded) {
        const base = updates[id] ?? this.floorCache.deviceInfo(id)?.data ?? {};
        updates[id] = { ...base, loaded };
      }
    }
  }

  private expireVehicle(id: string): void {
    if (!this.started || !this.snapshot[id] || !this.galaxisRgv.has(id)) return;
    this.snapshot[id] = this.unlocated(id);
    delete this.rgvLive[id];
    this.publishVehicles();
  }

  private clearPositions(): void {
    this.liftFeedback.clear();
    this.liftCargoSince.clear();
    this.floorCache.resetDeviceStates(0);
    this.equipmentVersion.update(v => v + 1);
    for (const id of Object.keys(this.snapshot)) {
      this.snapshot[id] = this.unlocated(id);
    }
    this.rgvLive = Object.create(null);
    this.publishVehicles();
  }

  private unlocated(id: string, state = 'offline'): VehicleRealtimeSnapshot {
    const prior = this.snapshot[id];
    const cleared = placedRgvRaw(prior?.raw, () => false);
    return {
      id,
      raw: cleared.raw,
      loaded: false,
      enabled: prior?.enabled ?? false,
      positionUnknown: true,
      state
    };
  }

  private placeRgv(raw: unknown, strict = false) {
    const validTiers = this.floorCache.tiers(0).length || 99;
    return placedRgvRaw(raw, (tier, key) => {
      if (tier < 1 || tier > validTiers) return false;
      const map = this.floorCache.getFloor(tier, 0, true);
      return map?.cells.has(key) === true;
    }, strict);
  }

  private extractCoordinate(raw: any): { tier: number; bay: number; row: number } | null {
    const tier = Number(raw?.Tier);
    const bay = Number(raw?.Bay);
    const row = Number(raw?.Row);
    if (Number.isInteger(tier) && tier > 0) {
      return {
        tier,
        bay: Number.isInteger(bay) && bay > 0 ? bay : 0,
        row: Number.isInteger(row) && row > 0 ? row : 0
      };
    }
    for (const code of [raw?.realCell, raw?.currentCell]) {
      const parts = String(code || '').split('-').map(Number);
      if (parts.length === 3 && parts.every(n => Number.isInteger(n) && n > 0)) {
        return { tier: parts[0], bay: parts[1], row: parts[2] };
      }
    }
    const layer = Number(raw?.currentLayer);
    return Number.isInteger(layer) && layer > 0 ? { tier: layer, bay: 0, row: 0 } : null;
  }

  private mergeRawData(prev: any, next: any): any {
    const merged = Object.assign({}, prev, cloneDeep(next));
    if (prev?.raw && next?.raw) {
      merged.raw = Object.assign({}, prev.raw, cloneDeep(next.raw));
    }
    return merged;
  }

  private publishVehicles(): void {
    this.vehicles.set({ ...this.snapshot });
    this.lastUpdatedAt.set(Date.now());
  }
}
