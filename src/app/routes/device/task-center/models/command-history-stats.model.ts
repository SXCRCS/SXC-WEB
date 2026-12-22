import type { KernelDeviceTaskItem } from './task-center.models';

export type CommandDurationPeriod = 'day' | 'month' | 'year';

export interface CommandHistoryFilters {
  vehicle: string;
  jobId: string;
  routeId: string;
  barcode: string;
  kind: string;
  state: string;
  axis: string;
  cellOrPlc: string;
  dateFrom: string;
  dateTo: string;
}

export interface CommandPeriodRange {
  period: CommandDurationPeriod;
  anchor: string;
  from: string;
  to: string;
  prevAnchor: string;
  nextAnchor: string;
  hasNext: boolean;
  label: string;
  buckets: { key: string; label: string; future: boolean }[];
}

export interface VehicleDurationPoint {
  key: string;
  x: number;
  y: number;
  seconds: number;
}

export interface VehicleDurationSeries {
  rmsId: number;
  label: string;
  color: string;
  totalSeconds: number;
  taskCount: number;
  values: number[];
  points: VehicleDurationPoint[];
  polyline: string;
}

export interface VehicleDurationChartModel {
  period: CommandDurationPeriod;
  from: string;
  to: string;
  label: string;
  totalSeconds: number;
  activeVehicleCount: number;
  bucketKeys: string[];
  bucketLabels: string[];
  bucketFutures: boolean[];
  series: VehicleDurationSeries[];
  ticks: { value: number; label: string; topPercent: number }[];
  unitLabel: string;
  maxAxisSeconds: number;
  peakBucketIndex: number;
  truncated: boolean;
  sourceFallback: boolean;
}

export const VEHICLE_LINE_PALETTE: readonly string[] = [
  '#1677ff', '#13a8a8', '#fa8c16', '#722ed1', '#52c41a', '#eb2f96',
  '#2f54eb', '#faad14', '#08979c', '#f5222d', '#a0d911', '#597ef7'
];

const pad2 = (n: number) => String(n).padStart(2, '0');
const DAY_MS = 86_400_000;

export function todayLocalKey(now = new Date()): string {
  return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
}

function utcDateKey(ms: number): string {
  const d = new Date(ms);
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
}

function validDate(value: string): boolean {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const ms = Date.parse(`${value}T00:00:00Z`);
  return Number.isFinite(ms) && utcDateKey(ms) === value;
}

function addDays(dateKey: string, delta: number): string {
  return utcDateKey(Date.parse(`${dateKey}T00:00:00Z`) + delta * DAY_MS);
}

/** 转为本地日期 YYYY-MM-DD（兼容 ISO UTC 和墙钟字符串）。 */
export function toLocalDateKey(raw: string | null | undefined): string {
  if (!raw) return '';
  if (/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}$/.test(raw.trim())) {
    return raw.trim().slice(0, 10);
  }
  const ms = Date.parse(raw);
  if (!Number.isFinite(ms)) return '';
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

/** 转为本地小时键 YYYY-MM-DDTHH（兼容 ISO UTC 和墙钟字符串）。 */
function toLocalHourKey(raw: string | null | undefined): string {
  if (!raw) return '';
  const trimmed = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}/.test(trimmed) && !/(Z|[+-]\d\d:\d\d)$/.test(trimmed)) {
    return `${trimmed.slice(0, 10)}T${trimmed.slice(11, 13)}`;
  }
  const ms = Date.parse(trimmed);
  if (!Number.isFinite(ms)) return '';
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}`;
}

export function resolveCommandPeriodRange(
  period: CommandDurationPeriod,
  rawAnchor: string,
  today: string
): CommandPeriodRange {
  const anchor = validDate(rawAnchor) ? rawAnchor : today;
  const now = new Date();
  const currentHour = `${today}T${pad2(now.getHours())}`;
  const currentMonth = today.slice(0, 7);
  const d = new Date(Date.parse(`${anchor}T00:00:00Z`));
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth();

  if (period === 'day') {
    return {
      period,
      anchor,
      from: anchor,
      to: anchor,
      prevAnchor: addDays(anchor, -1),
      nextAnchor: addDays(anchor, 1),
      hasNext: addDays(anchor, 1) <= today,
      label: anchor,
      buckets: Array.from({ length: 24 }, (_, h) => {
        const key = `${anchor}T${pad2(h)}`;
        return { key, label: `${pad2(h)}:00`, future: key > currentHour };
      })
    };
  }

  if (period === 'month') {
    const from = `${y}-${pad2(m + 1)}-01`;
    const nextMonth = utcDateKey(Date.UTC(y, m + 1, 1));
    const to = addDays(nextMonth, -1);
    const days = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
    return {
      period,
      anchor,
      from,
      to,
      prevAnchor: utcDateKey(Date.UTC(y, m - 1, 1)),
      nextAnchor: nextMonth,
      hasNext: nextMonth <= today,
      label: `${y}-${pad2(m + 1)}`,
      buckets: Array.from({ length: days }, (_, i) => {
        const key = `${y}-${pad2(m + 1)}-${pad2(i + 1)}`;
        return { key, label: pad2(i + 1), future: key > today };
      })
    };
  }

  const from = `${y}-01-01`;
  const to = `${y}-12-31`;
  const nextYear = `${y + 1}-01-01`;
  return {
    period,
    anchor,
    from,
    to,
    prevAnchor: `${y - 1}-01-01`,
    nextAnchor: nextYear,
    hasNext: nextYear <= today,
    label: String(y),
    buckets: Array.from({ length: 12 }, (_, i) => {
      const key = `${y}-${pad2(i + 1)}`;
      return { key, label: `${i + 1}`, future: key > currentMonth };
    })
  };
}

/** 从 segment 历史记录或设备指令列表聚合每台车的累计作业时长折线图数据。 */
export function buildVehicleDurationChart(
  rows: readonly Record<string, any>[],
  period: CommandDurationPeriod,
  anchor: string,
  today: string,
  truncated: boolean,
  sourceFallback = false
): VehicleDurationChartModel {
  const range = resolveCommandPeriodRange(period, anchor, today);
  const bucketIndex = new Map<string, number>();
  range.buckets.forEach((b, i) => bucketIndex.set(b.key, i));
  const count = range.buckets.length;
  const span = Math.max(1, count - 1);

  const byVehicle = new Map<number, { values: number[]; totalSeconds: number; taskCount: number }>();

  for (const row of rows) {
    const rmsId = Number(row['rmsId']);
    if (!Number.isInteger(rmsId) || rmsId <= 0) continue;

    const rawStamp: string | null = row['sentAt'] ?? row['createdAt'] ?? row['startAt'] ?? null;
    const hourKey = toLocalHourKey(rawStamp);
    if (!hourKey) continue;
    const key = period === 'day' ? hourKey : period === 'month' ? hourKey.slice(0, 10) : hourKey.slice(0, 7);
    const idx = bucketIndex.get(key);
    if (idx === undefined) continue;

    let sec = typeof row['seconds'] === 'number' && Number.isFinite(row['seconds']) ? row['seconds'] : null;
    if (sec === null) {
      const sRaw = row['startAt'] ?? row['startedAt'] ?? row['sentAt'] ?? row['createdAt'];
      const eRaw = row['endAt'] ?? row['finishedAt'];
      if (sRaw && eRaw) {
        const sMs = Date.parse(String(sRaw));
        const eMs = Date.parse(String(eRaw));
        if (Number.isFinite(sMs) && Number.isFinite(eMs) && eMs >= sMs) {
          sec = (eMs - sMs) / 1000;
        }
      }
    }
    const safeSec = sec !== null && sec >= 0 ? sec : 0;

    let entry = byVehicle.get(rmsId);
    if (!entry) {
      entry = { values: new Array<number>(count).fill(0), totalSeconds: 0, taskCount: 0 };
      byVehicle.set(rmsId, entry);
    }
    entry.values[idx] += safeSec;
    entry.totalSeconds += safeSec;
    entry.taskCount += 1;
  }

  const sortedIds = [...byVehicle.keys()].sort((a, b) => a - b);
  let maxVal = 0;
  let totalSeconds = 0;
  const bucketTotals = new Array<number>(count).fill(0);

  for (const id of sortedIds) {
    const entry = byVehicle.get(id)!;
    totalSeconds += entry.totalSeconds;
    entry.values.forEach((v, i) => {
      if (v > maxVal) maxVal = v;
      bucketTotals[i] += v;
    });
  }

  // 自适应单位：秒 / 分钟 / 小时
  let scale = 1;
  let unitLabel = 's';
  if (maxVal >= 7200) {
    scale = 3600;
    unitLabel = 'h';
  } else if (maxVal >= 120) {
    scale = 60;
    unitLabel = 'min';
  }

  const scaledMax = maxVal / scale;
  const niceStep = computeNiceStep(scaledMax / 4);
  const maxAxisScaled = niceStep * 4;
  const maxAxisSeconds = maxAxisScaled * scale;

  const ticks = Array.from({ length: 5 }, (_, i) => {
    const value = (4 - i) * niceStep;
    const text = Number.isInteger(value) ? String(value) : value.toFixed(value < 10 ? 1 : 0);
    return { value, label: `${text}`, topPercent: i * 25 };
  });

  const series: VehicleDurationSeries[] = sortedIds.map((rmsId, idx) => {
    const entry = byVehicle.get(rmsId)!;
    const points: VehicleDurationPoint[] = entry.values.map((sec, i) => ({
      key: range.buckets[i].key,
      x: (i * 100) / span,
      y: maxAxisSeconds > 0 ? 100 - (sec / maxAxisSeconds) * 100 : 100,
      seconds: sec
    }));
    // 只连到最后一个非未来点
    const visiblePts = points.filter((_, i) => !range.buckets[i].future);
    return {
      rmsId,
      label: String(rmsId),
      color: VEHICLE_LINE_PALETTE[idx % VEHICLE_LINE_PALETTE.length],
      totalSeconds: entry.totalSeconds,
      taskCount: entry.taskCount,
      values: entry.values,
      points,
      polyline: visiblePts.map(p => `${p.x.toFixed(2)},${p.y.toFixed(2)}`).join(' ')
    };
  });

  let peakBucketIndex = 0;
  let peakTotal = -1;
  for (let i = 0; i < bucketTotals.length; i++) {
    if (bucketTotals[i] > peakTotal) {
      peakTotal = bucketTotals[i];
      peakBucketIndex = i;
    }
  }

  return {
    period,
    from: range.from,
    to: range.to,
    label: range.label,
    totalSeconds,
    activeVehicleCount: series.length,
    bucketKeys: range.buckets.map(b => b.key),
    bucketLabels: range.buckets.map(b => b.label),
    bucketFutures: range.buckets.map(b => b.future),
    series,
    ticks,
    unitLabel,
    maxAxisSeconds,
    peakBucketIndex,
    truncated,
    sourceFallback
  };
}

function computeNiceStep(raw: number): number {
  if (!Number.isFinite(raw) || raw <= 0) return 1;
  const pow = Math.pow(10, Math.floor(Math.log10(raw)));
  const norm = raw / pow;
  const nice = norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 2.5 ? 2.5 : norm <= 5 ? 5 : 10;
  return nice * pow;
}

export function filterCommandHistoryRows(
  items: readonly KernelDeviceTaskItem[],
  f: CommandHistoryFilters
): KernelDeviceTaskItem[] {
  const veh = f.vehicle.trim();
  const jobQ = f.jobId.trim().toLowerCase();
  const routeQ = f.routeId.trim().toLowerCase();
  const barcodeQ = f.barcode.trim().toLowerCase();
  const cellOrPlcQ = f.cellOrPlc.trim().toLowerCase();
  const dateFrom = f.dateFrom;
  const dateTo = f.dateTo;

  return items.filter(item => {
    if (veh && /^\d+$/.test(veh) && item.rmsId !== Number(veh)) return false;
    if (jobQ) {
      const hitJob = (item.jobId ?? '').toLowerCase().includes(jobQ);
      const hitTask = (item.taskNo ?? '').toLowerCase().includes(jobQ);
      if (!hitJob && !hitTask) return false;
    }
    if (routeQ && !(item.routeId ?? '').toLowerCase().includes(routeQ)) return false;
    if (barcodeQ && !(item.barcode ?? '').toLowerCase().includes(barcodeQ)) return false;
    if (f.kind && item.kind !== f.kind) return false;
    if (f.state && item.state !== f.state) return false;
    if (f.axis !== '' && String(item.axis ?? '') !== f.axis) return false;
    if (cellOrPlcQ) {
      const hitFrom = (item.fromCell ?? '').toLowerCase().includes(cellOrPlcQ);
      const hitTo = (item.toCell ?? '').toLowerCase().includes(cellOrPlcQ);
      const hitPlc = (item.wireCommandId ?? '').toLowerCase().includes(cellOrPlcQ);
      if (!hitFrom && !hitTo && !hitPlc) return false;
    }
    if (dateFrom || dateTo) {
      const day = toLocalDateKey(item.createdAt);
      if (!day) return false;
      if (dateFrom && day < dateFrom) return false;
      if (dateTo && day > dateTo) return false;
    }
    return true;
  });
}
