import { alarmMetrics, AlarmSource } from './alarm-record-metrics';

/** 报警明细行：alarm-records 与 alarm-export 的 items 相同。 */
export interface Alarm {
  id: string | number;
  device?: string;
  siteId?: string;
  level?: string;
  kind?: string;
  code?: string | number;
  type?: string;
  message?: string;
  at: string;
  clearedAt?: string;
  routeId?: string;
  layer?: number;
  cellIdx?: number;
  cellCode?: string;
  axis?: string;
  taskNo?: string;
  barcode?: string;
  location?: string;
  taskInfo?: string;
}
export interface AlarmBatch { source: AlarmSource; truncated: boolean; items: Alarm[]; }
export type Status = 'all' | 'open' | 'cleared';
export interface Row extends Alarm {
  start: string;
  end: string;
  point: string;
  knownPoint: boolean;
  duration: string;
  measured: boolean;
  label: string;
  facing: string;
  search: string;
  status: Status;
}
export type Translate = (key: string, params?: {}) => string;

const key = 'routes.device.alarms.';
const faultPrefix = 'vehicle.fault.';

export function validBatch(batch: AlarmBatch, source: AlarmSource): boolean {
  return batch?.source === source && Array.isArray(batch.items) && typeof batch.truncated === 'boolean' &&
    !batch.items.some(x => x?.id == null || (x.at != null && typeof x.at !== 'string') ||
      (x.clearedAt != null && typeof x.clearedAt !== 'string'));
}

/** 报警码的中文/英文名；没有收录时返回空串，由调用处显示原码。内核码本身就是多语言键。 */
export function alarmName(code: unknown, type: string | undefined, t: Translate): string {
  const raw = String(code ?? '');
  if (raw.startsWith(faultPrefix)) return t('alarmAnalysis.vehicleFault', { code: raw.slice(faultPrefix.length) });
  const lookup = type ? 'routes.device.types.' + type.replace(/^./, c => c.toLowerCase()) + '.error.' + raw : raw;
  const name = lookup ? t(lookup) : '';
  return typeof name === 'string' && name !== lookup ? name : '';
}

export function levelLabel(level: string | undefined, t: Translate): string {
  return ['Info', 'Warning', 'Critical', 'Debug'].includes(level) ? t(key + level) : level || '—';
}

export function formatAlarm(source: AlarmSource, x: Alarm, t: Translate): Row {
  const metrics = alarmMetrics(source, x, name => t(key + name));
  const label = source === 'kernel' ? x.message || alarmName(x.code, undefined, t) || x.kind || ''
    : (x.type && alarmName(x.code, x.type, t)) || t(key + 'deviceError');
  const facing = x.axis === 'Main' || x.axis === 'Cross' ? t(key + 'axis' + x.axis) : x.axis || '';
  return { ...x, label, facing, ...metrics, status: source !== 'current' && x.clearedAt ? 'cleared' : 'open',
    search: [x.device, x.id, x.code, x.kind, x.siteId, x.routeId, label, metrics.point, x.location, x.taskNo, x.barcode, x.taskInfo]
      .join(' ').toLowerCase() };
}

/** 报警明细导出的列，记录页和分析页共用。 */
export function alarmSheet(rows: Row[], t: Translate): { headers: string[]; rows: unknown[][] } {
  const columns = ['start', 'end', 'duration', 'device', 'level', 'event', 'code', 'point', 'axis', 'taskNo', 'barcode', 'taskInfo'];
  return {
    headers: columns.map(name => t(key + name)),
    rows: rows.map(r => [r.start, r.end, r.duration, r.device || t(key + 'system'), r.level && levelLabel(r.level, t),
      r.label, r.code, r.knownPoint ? r.point : '', r.facing, r.taskNo, r.barcode, r.taskInfo])
  };
}
