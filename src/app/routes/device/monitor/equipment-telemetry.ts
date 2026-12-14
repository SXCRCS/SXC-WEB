/** Immutable simulator projection. Timestamps use performance.now(), not the server clock. */
export interface VisualEquipment {
  readonly source: 'sim';
  readonly kind: 'elevator' | 'conveyor';
  readonly deviceId: string;
  readonly seq: number;
  readonly receivedMs: number;
  readonly expiresMs: number;
  readonly status: 'idle' | 'running' | 'finished' | 'fault' | 'offline' | 'unknown' | 'paused';
  /** Last reached floor; position is the simulator's continuous floor coordinate. */
  readonly layer: number | null;
  readonly position: number | null;
  readonly targetLayer: number | null;
  readonly atLayer: boolean;
  readonly loaded: boolean | null;
  readonly direction: -1 | 0 | 1;
  readonly transfer: boolean;
}

export type EquipmentFrame = Readonly<Record<string, VisualEquipment>>;
export const equipmentTtlMs = 1500;
const states = new Set(['idle', 'running', 'finished', 'fault', 'paused']);
const isLayer = (n: number) => Number.isInteger(n) && n >= 1 && n <= 3;

/** This site has four shafts, each with exactly three single-floor conveyors. */
function parseRow(row: any, seq: number, receivedMs: number, expiresMs: number): VisualEquipment | null {
  if (!row || typeof row.deviceId !== 'string' || !states.has(row.status) ||
    typeof row.loaded !== 'boolean' || typeof row.atLayer !== 'boolean' ||
    typeof row.transfer !== 'boolean' || !isLayer(row.layer) ||
    ![-1, 0, 1].includes(row.direction) || (row.targetLayer !== null && !isLayer(row.targetLayer)) ||
    (row.status !== 'running' && (row.direction !== 0 || row.transfer))) return null;
  const { deviceId, kind, layer, position, targetLayer, atLayer, loaded, direction, status, transfer } = row;
  if (kind === 'elevator') {
    if (!/^1500[1-4]$/.test(deviceId) || !Number.isFinite(position) ||
        position < 1 || position > 3 || Math.abs(position - layer) >= 1 ||
        (atLayer && position !== layer) || (transfer && !atLayer) ||
        (direction && (atLayer || targetLayer === null || Math.sign(targetLayer - layer) !== direction ||
          (position !== layer && Math.sign(position - layer) !== direction))) ||
        (status === 'running' && !atLayer && !direction)) return null;
  } else if (kind === 'conveyor') {
    if (!/^[123]200[1-4]$/.test(deviceId) || layer !== +deviceId[0] || position !== layer ||
        !atLayer || (status === 'running' && !direction)) return null;
  } else return null;
  return Object.freeze({ source: 'sim', kind, deviceId, seq, receivedMs, expiresMs, status, layer, position,
    targetLayer, atLayer, loaded, direction, transfer });
}

/** No independent animation clock. Missing/invalid input clears the whole generation. */
export class EquipmentReceiver {
  private epoch = '';
  private readonly retired = new Set<string>();
  private seq = 0;

  accept(value: unknown, started: number, received: number): EquipmentFrame | null {
    const v = value as any;
    if (!v || v.version !== 1 || v.source !== 'sim' || typeof v.epoch !== 'string' ||
        !/^[0-9a-f]{32}$/.test(v.epoch) || this.retired.has(v.epoch) ||
        !Number.isSafeInteger(v.seq) || v.seq < 1 || (v.epoch === this.epoch && v.seq <= this.seq) ||
        !Number.isFinite(started) || !Number.isFinite(received) || received < started ||
        !Number.isSafeInteger(v.ageMs) || v.ageMs < 0 || v.ageMs + received - started >= equipmentTtlMs ||
        !Array.isArray(v.devices) || v.devices.length !== 16) return null;
    // Server measures sample age; include the whole round-trip as a conservative bound.
    const expires = started + equipmentTtlMs - v.ageMs;
    const frame: Record<string, VisualEquipment> = Object.create(null);
    for (const raw of v.devices) {
      const row = parseRow(raw, v.seq, received, expires);
      if (!row || frame[row.deviceId]) return null;
      frame[row.deviceId] = row;
    }
    for (let i = 1; i <= 4; i++) {
      const lift = frame['1500' + i];
      const docks = [1, 2, 3].filter(n => frame[n + '200' + i].transfer);
      if (docks.length > 1 || lift.transfer !== (docks.length === 1) ||
          (lift.transfer && (docks[0] !== lift.layer || lift.loaded === frame[docks[0] + '200' + i].loaded))) return null;
    }
    if (this.epoch && this.epoch !== v.epoch) this.retired.add(this.epoch);
    this.epoch = v.epoch;
    this.seq = v.seq;
    return Object.freeze(frame);
  }
}
