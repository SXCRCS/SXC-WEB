import { signal } from '@angular/core';
import { buildFloor, cellId } from './floor-map';

export interface CapacityMeter {
  tier: number; total: number; occupied: number; missing: number; percent: number;
}
export interface CapacitySummary {
  warehouse: CapacityMeter;
  floors: CapacityMeter[];
  status: 'loading' | 'ready' | 'error' | 'offline';
  refreshing: boolean;
}
type Cell = { loaded?: boolean; excluded?: boolean };
const cellCode = /^\d{2}-\d{2}-\d{2}$/;
const flag = (value: unknown) => value === true || value === 1 ? true : value === false || value === 0 ? false : undefined;

// Full layout, not the selected projection. A shelf beneath an equipment footprint
// or explicitly listed as track must not count even if stock ranges overlap.
export function storageShelves(layout: any): Set<string>[] {
  return Array.from({ length: layout?.layer?.length ?? 0 }, (_, i) => {
    const shelf = new Set<string>();
    const map = buildFloor(layout, i, () => null, true);
    if (!map) return shelf;
    for (const cell of map.cells.values()) {
      if (cell.track || cell.charging) continue;
      const covered = map.equipment.some(unit => cell.x >= unit.x && cell.x < unit.x + unit.width &&
        cell.y >= unit.y && cell.y < unit.y + unit.height);
      if (!covered) shelf.add(cell.id);
    }
    for (const [firstRow, firstBay, lastRow, lastBay] of layout.track?.[i] || []) {
      for (let bay = firstBay; bay <= lastBay; bay++) {
        for (let row = firstRow; row <= lastRow; row++) shelf.delete(cellId(i + 1, bay, row));
      }
    }
    return shelf;
  });
}

// Current GET /cells provides id + loaded; the map defines storage locations.
// Accept explicit eligibility flags if present, never infer it from vehicle state,
// pallet barcodes, run_status or an RGV reservation.
function readCell(row: any): Cell {
  const result: Cell = {};
  const type = row.cellType ?? row.cell_type;
  if (type !== undefined || row.enabled != null || row.disabled != null || row.is_delete != null) {
    result.excluded = (type !== undefined && Number(type) !== 1) ||
      flag(row.enabled) === false || flag(row.disabled) === true || flag(row.is_delete) === true;
  }
  if ('loaded' in row) result.loaded = flag(row.loaded);
  return result;
}

function meter(tier: number, total: number, occupied: number, missing: number): CapacityMeter {
  return { tier, total, occupied, missing, percent: total && !missing ? 100 * occupied / total : 0 };
}

export class WarehouseCapacity {
  private shelves: Set<string>[] = [];
  private records = new Map<string, Cell>();
  private pending?: Map<string, Cell>;
  private failed = false;
  private online = true;
  private initialized = false;
  loaded = new Set<string>();
  readonly summary = signal<CapacitySummary>({
    floors: [], warehouse: meter(0, 0, 0, 0), status: 'loading', refreshing: false
  });

  reset(layout: any): void {
    this.pending = undefined;
    this.failed = this.initialized = false;
    this.records.clear();
    this.loaded = new Set();
    this.shelves = storageShelves(layout);
    this.publish();
  }

  connected(value: boolean): void {
    this.online = value;
    if (!value) this.pending = undefined;
    this.publish();
  }

  // Reconcile on reconnect or explicit refresh. Deltas received while the HTTP
  // snapshot was in flight take precedence. Ignore stale replies after scope changes.
  async read(fetch: () => Promise<unknown>): Promise<Record<string, { loaded: boolean }> | null> {
    if (this.pending) return null;
    const during = this.pending = new Map<string, Cell>();
    this.publish();
    try {
      const rows = await fetch();
      if (this.pending !== during) return null;
      if (!Array.isArray(rows)) throw new Error('Invalid cell inventory');
      const next = new Map<string, Cell>();
      for (const row of rows) {
        if (typeof row?.id !== 'string' || !cellCode.test(row.id)) continue;
        // Duplicate codes are ambiguous; don't guess or double count.
        next.set(row.id, next.has(row.id) ? {} : readCell(row));
      }
      during.forEach((change, id) => next.set(id, { ...next.get(id), ...change }));
      this.records = next;
      this.loaded = new Set(this.loaded);
      const data: Record<string, { loaded: boolean }> = {};
      next.forEach(({ loaded }, id) => {
        if (loaded == null) return; // last known glyph remains; totals explicitly incomplete
        loaded ? this.loaded.add(id) : this.loaded.delete(id);
        data[id] = { loaded };
      });
      this.initialized = true;
      this.failed = false;
      return data;
    } catch {
      if (this.pending === during) this.failed = true;
      return null;
    } finally {
      if (this.pending === during) {
        this.pending = undefined;
        this.publish();
      }
    }
  }

  // Called on monitor broadcasts only. No re-count or Angular signal churn
  // on the much more frequent vehicle telemetry.
  accept(data: Record<string, any>): void {
    let dirty = false;
    for (const id in data) {
      if (!cellCode.test(id)) continue;
      const row = data[id];
      if (!row || typeof row !== 'object') { delete data[id]; continue; }
      const old = this.records.get(id);
      const delta = readCell(row);
      const next = { ...old, ...delta };
      if (next.loaded == null || !('loaded' in row)) delete data[id]; // not a 3D load update
      else {
        row.loaded = next.loaded;
        next.loaded ? this.loaded.add(id) : this.loaded.delete(id);
      }
      if (this.pending) this.pending.set(id, { ...this.pending.get(id), ...delta });
      if (next.loaded !== old?.loaded || next.excluded !== old?.excluded) {
        this.records.set(id, next);
        dirty = true;
      }
    }
    if (dirty) this.publish();
  }

  private publish(): void {
    let all = 0, used = 0, unknown = 0;
    const floors = this.shelves.map((shelf, index) => {
      let total = 0, occupied = 0, missing = 0;
      for (const id of shelf) {
        const cell = this.records.get(id);
        if (cell?.excluded) continue;
        total++;
        if (cell?.loaded == null) missing++;
        else if (this.loaded.has(id)) occupied++;
      }
      all += total; used += occupied; unknown += missing;
      return meter(index + 1, total, occupied, missing);
    });
    const status = this.failed || (!this.initialized && !this.online && !this.pending)
      ? 'error' : !this.initialized ? 'loading' : this.online ? 'ready' : 'offline';
    this.summary.set({ status, refreshing: !!this.pending, floors, warehouse: meter(0, all, used, unknown) });
  }
}
