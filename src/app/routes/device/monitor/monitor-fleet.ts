import { cellId } from './floor-map';

const TYPES_ONLINE = new Set(['idle', 'running', 'charging', 'hand', 'error', 'warning', 'wait', 'pause']);
const BAD_IDS = new Set(['__proto__', 'prototype', 'constructor']);
export const objectData = (value: unknown): value is Record<string, any> => !!value && typeof value === 'object' && !Array.isArray(value);
export const validDeviceId = (value: unknown): boolean => (typeof value === 'string' || typeof value === 'number') &&
  /^[A-Za-z0-9_.-]{1,80}$/.test(String(value)) && !BAD_IDS.has(String(value));
export const isRgvKind = (type: unknown) => typeof type === 'string' && type.toLowerCase() === 'rgv';
export const galaxisKind = (raw: any) => raw?.deviceType === 1 || raw?.deviceType === '1';
export const stableVehicleState = (state: unknown) => {
  const value = typeof state === 'string' ? state.trim().toLowerCase() : '';
  return TYPES_ONLINE.has(value) || value === 'disabled' ? value : 'offline';
};
/** 提升机设备参数里各层的轿厢格（coord{层}，如 02-07-01） */
export function liftCells(parameter: unknown): string[] {
  let value = parameter;
  try { if (typeof value === 'string') value = JSON.parse(value); } catch { return []; }
  return objectData(value) ? Object.entries(value)
    .filter(([key, cell]) => /^coord\d+$/.test(key) && typeof cell === 'string').map(([, cell]) => String(cell)) : [];
}
export function allowedRgv(ids: ReadonlySet<string>, id: string, kind?: unknown, raw?: unknown): boolean {
  return validDeviceId(id) && (ids.size > 0 ? ids.has(id) : isRgvKind(kind) || galaxisKind(raw));
}
// A malformed optional piece of equipment must not break the complete map.
export function monitorEquipment(items: any): any[] {
  const seen = new Set<string>();
  return (Array.isArray(items) ? items : []).flatMap(item => {
    if (!objectData(item) || !validDeviceId(item.id) || typeof item.type !== 'string' || !item.type.trim()) return [];
    const id = String(item.id), kind = item.type.trim(), lower = kind.toLowerCase();
    const type = ['rgv', 'conveyor', 'elevator'].includes(lower) ? lower : lower === 'railcar' ? 'railCar' : kind;
    if (seen.has(id)) return [];
    const { pos, size } = item;
    if (type !== 'rgv' && (!objectData(pos) || !objectData(size) ||
        ![pos.x, pos.y, size.x, size.y].every(v => typeof v === 'number' && Number.isFinite(v)))) return [];
    if (type === 'railCar' && (!objectData(item.rail) || !Number.isFinite(item.rail.from) ||
        !Number.isFinite(item.rail.to) || item.rail.to <= item.rail.from)) return [];
    seen.add(id);
    return [{ ...item, id, type }];
  });
}
export function placedRgvRaw(source: unknown, contains: (tier: number, key: string) => boolean, strict = false) {
  const raw: Record<string, any> = objectData(source) ? { ...source } : {};
  const candidates = [[Number(raw.Tier), Number(raw.Bay), Number(raw.Row)]];
  if (!strict) for (const value of [raw.realCell, raw.currentCell]) {
    if (typeof value === 'string' && /^\d{1,2}-\d{1,2}-\d{1,2}$/.test(value)) candidates.push(value.split('-').map(Number));
  }
  const coord = candidates.find(x => x.every(n => Number.isSafeInteger(n) && n > 0 && n <= 99) &&
    contains(x[0], cellId(x[0], x[1], x[2])));
  if (!coord) {
    for (const key of ['Tier', 'Bay', 'Row', 'currentLayer', 'currentCell', 'realCell', 'CurrentCell']) delete raw[key];
    return { raw, positionUnknown: true };
  }
  [raw.Tier, raw.Bay, raw.Row] = coord;
  return { raw, positionUnknown: false };
}
