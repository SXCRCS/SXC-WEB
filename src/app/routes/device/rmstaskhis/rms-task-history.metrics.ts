export interface RmsTaskHisRow {
  taskNo: number;
  relativeTaskNo: number;
  taskKind: number;
  taskLevel: number;
  startCell: string | null;
  endCell: string | null;
  rmsNo: number;
  /** 999 完成，900 取消，901 人工完成 */
  status: number;
  palletBarcode: string | null;
  remark: string | null;
  jobId: string | null;
  createTime: string | null;
  startTime: string | null;
  endTime: string | null;
}

export type VehicleSharePeriod = 'day' | 'week' | 'year';
export type CompletionPeriod = 'day' | 'month' | 'year';
export type RangePeriod = 'day' | 'week' | 'month' | 'year';

export const CHART_PALETTE: readonly string[] = [
  '#1677ff', '#13a8a8', '#fa8c16', '#722ed1', '#52c41a', '#eb2f96',
  '#2f54eb', '#faad14', '#08979c', '#f5222d', '#a0d911', '#597ef7'
];

export const DONUT_RADIUS = 38;
export const DONUT_CIRCUMFERENCE = 2 * Math.PI * DONUT_RADIUS;

export interface ResolvedRange {
  period: RangePeriod;
  anchor: string;
  fromDate: string;
  toDate: string;
  endTimeFrom: string;
  endTimeTo: string;
  prevAnchor: string;
  nextAnchor: string;
  hasNext: boolean;
  label: string;
}

export interface VehicleShareSlice {
  key: string;
  rmsNo: number;
  label: string;
  count: number;
  percent: number;
  percentText: string;
  color: string;
  dashArray: string;
  dashOffset: number;
}

export interface VehicleShareReport {
  period: VehicleSharePeriod;
  fromDate: string;
  toDate: string;
  totalCount: number;
  serverTotal: number;
  vehicleCount: number;
  truncated: boolean;
  slices: VehicleShareSlice[];
}

export interface CompletionBucket {
  key: string;
  label: string;
  total: number;
  autoCompleted: number;
  manualCompleted: number;
  cancelled: number;
  rate: number | null;
  x: number;
  y: number | null;
  future: boolean;
}

export interface CompletionRateReport {
  period: CompletionPeriod;
  fromDate: string;
  toDate: string;
  totalCount: number;
  serverTotal: number;
  autoCompleted: number;
  manualCompleted: number;
  cancelled: number;
  autoRate: number | null;
  autoRateText: string;
  manualShare: number;
  cancelledShare: number;
  autoShare: number;
  truncated: boolean;
  buckets: CompletionBucket[];
  segments: string[];
  activeIndex: number;
}

const pad2 = (n: number) => String(n).padStart(2, '0');
const DAY_MS = 86_400_000;

export function formatUtcDate(ms: number): string {
  const d = new Date(ms);
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
}

export function isValidDateKey(value: string): boolean {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const ms = Date.parse(`${value}T00:00:00Z`);
  return Number.isFinite(ms) && formatUtcDate(ms) === value;
}

/** 站点墙钟（不带时区）解析为无时区 UTC 毫秒，避免浏览器时区和夏令时干扰时长计算。 */
export function parseWallClockMs(raw: string | null | undefined): number | null {
  if (typeof raw !== 'string') return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2}):(\d{2})/.exec(raw.trim());
  if (!m) return null;
  const [, y, mo, d, h, mi, s] = m;
  const ms = Date.UTC(Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi), Number(s));
  return Number.isFinite(ms) ? ms : null;
}

/** 计算开始时间到结束时间的时长（秒），任一缺失或结束早于开始返回 null。 */
export function calcWallDurationSeconds(start: string | null | undefined, end: string | null | undefined): number | null {
  const s = parseWallClockMs(start);
  const e = parseWallClockMs(end);
  if (s == null || e == null) return null;
  const diff = Math.round((e - s) / 1000);
  return diff >= 0 ? diff : null;
}

export function formatTaskDuration(seconds: number | null | undefined): string {
  if (seconds == null || !Number.isFinite(seconds) || seconds < 0) return '—';
  const total = Math.floor(seconds);
  if (total < 60) return `${total}s`;
  const m = Math.floor(total / 60);
  const remS = total % 60;
  if (m < 60) return `${m}m ${pad2(remS)}s`;
  const h = Math.floor(m / 60);
  const remM = m % 60;
  return `${h}h ${pad2(remM)}m ${pad2(remS)}s`;
}

export function formatWallTime(raw: string | null | undefined): string {
  return raw ? raw.replace('T', ' ').slice(0, 19) : '';
}

export function addDaysToDateKey(dateKey: string, delta: number): string {
  return formatUtcDate(Date.parse(`${dateKey}T00:00:00Z`) + delta * DAY_MS);
}

export function resolveRange(period: RangePeriod, rawAnchor: string, today: string): ResolvedRange {
  const anchor = isValidDateKey(rawAnchor) ? rawAnchor : today;
  const baseMs = Date.parse(`${anchor}T00:00:00Z`);
  const d = new Date(baseMs);
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth();

  let fromDate: string;
  let endExclusive: string;
  let prevAnchor: string;
  let nextAnchor: string;
  let label: string;

  if (period === 'day') {
    fromDate = anchor;
    endExclusive = addDaysToDateKey(anchor, 1);
    prevAnchor = addDaysToDateKey(anchor, -1);
    nextAnchor = endExclusive;
    label = anchor;
  } else if (period === 'week') {
    fromDate = addDaysToDateKey(anchor, -6);
    endExclusive = addDaysToDateKey(anchor, 1);
    prevAnchor = addDaysToDateKey(fromDate, -1);
    const nextCandidate = addDaysToDateKey(anchor, 7);
    nextAnchor = nextCandidate > today ? today : nextCandidate;
    label = `${fromDate} ~ ${anchor}`;
  } else if (period === 'month') {
    fromDate = `${y}-${pad2(m + 1)}-01`;
    endExclusive = formatUtcDate(Date.UTC(y, m + 1, 1));
    prevAnchor = formatUtcDate(Date.UTC(y, m - 1, 1));
    nextAnchor = endExclusive;
    label = `${y}-${pad2(m + 1)}`;
  } else {
    fromDate = `${y}-01-01`;
    endExclusive = `${y + 1}-01-01`;
    prevAnchor = `${y - 1}-01-01`;
    nextAnchor = `${y + 1}-01-01`;
    label = String(y);
  }

  const toDate = addDaysToDateKey(endExclusive, -1);
  return {
    period,
    anchor,
    fromDate,
    toDate,
    endTimeFrom: `${fromDate}T00:00:00`,
    endTimeTo: `${endExclusive}T00:00:00`,
    prevAnchor,
    nextAnchor,
    hasNext: endExclusive <= today,
    label
  };
}

export function formatPercent(part: number, total: number): string {
  if (!total) return '—';
  const v = (part / total) * 100;
  if (v > 0 && v < 0.1) return '<0.1%';
  if (v < 100 && v > 99.9) return '>99.9%';
  return `${v.toFixed(1)}%`;
}

export function buildVehicleShareReport(
  rows: readonly RmsTaskHisRow[],
  serverTotal: number,
  period: VehicleSharePeriod,
  anchor: string,
  today: string,
  unassignedLabel: string
): VehicleShareReport {
  const range = resolveRange(period, anchor, today);
  const counts = new Map<number, number>();
  for (const r of rows) {
    const key = r.rmsNo > 0 ? r.rmsNo : 0;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const totalCount = rows.length;
  const sorted = [...counts.entries()].sort((a, b) => {
    if (b[1] !== a[1]) return b[1] - a[1];
    if (a[0] === 0) return 1;
    if (b[0] === 0) return -1;
    return a[0] - b[0];
  });

  // 按车号稳定分配色板（未分配固定中性灰），避免切换周期时车辆颜色乱跳
  const assignedIds = [...new Set(sorted.map(([id]) => id).filter(id => id > 0))].sort((a, b) => a - b);
  const colorByRms = new Map<number, string>();
  assignedIds.forEach((id, idx) => colorByRms.set(id, CHART_PALETTE[idx % CHART_PALETTE.length]));

  let offset = 0;
  const slices: VehicleShareSlice[] = sorted.map(([rmsNo, count]) => {
    const ratio = totalCount ? count / totalCount : 0;
    const len = ratio * DONUT_CIRCUMFERENCE;
    const isFull = sorted.length === 1 && count > 0;
    const slice: VehicleShareSlice = {
      key: String(rmsNo),
      rmsNo,
      label: rmsNo > 0 ? `${rmsNo}` : unassignedLabel,
      count,
      percent: ratio * 100,
      percentText: formatPercent(count, totalCount),
      color: rmsNo > 0 ? (colorByRms.get(rmsNo) ?? CHART_PALETTE[0]) : '#8c8c8c',
      dashArray: isFull ? `${DONUT_CIRCUMFERENCE} 0` : `${len} ${Math.max(0, DONUT_CIRCUMFERENCE - len)}`,
      dashOffset: -offset
    };
    offset += len;
    return slice;
  });

  return {
    period,
    fromDate: range.fromDate,
    toDate: range.toDate,
    totalCount,
    serverTotal,
    vehicleCount: sorted.filter(([id]) => id > 0).length,
    truncated: serverTotal > rows.length,
    slices
  };
}

export function buildCompletionRateReport(
  rows: readonly RmsTaskHisRow[],
  serverTotal: number,
  period: CompletionPeriod,
  anchor: string,
  today: string
): CompletionRateReport {
  const range = resolveRange(period, anchor, today);
  const now = new Date();
  const currentHour = `${today}T${pad2(now.getHours())}`;
  const currentMonth = today.slice(0, 7);

  let keys: { key: string; label: string; future: boolean }[];
  if (period === 'day') {
    keys = Array.from({ length: 24 }, (_, h) => {
      const key = `${range.fromDate}T${pad2(h)}`;
      return { key, label: `${pad2(h)}:00`, future: key > currentHour };
    });
  } else if (period === 'month') {
    const [y, m] = range.fromDate.split('-').map(Number);
    const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
    keys = Array.from({ length: days }, (_, i) => {
      const key = `${y}-${pad2(m)}-${pad2(i + 1)}`;
      return { key, label: pad2(i + 1), future: key > today };
    });
  } else {
    const y = range.fromDate.slice(0, 4);
    keys = Array.from({ length: 12 }, (_, i) => {
      const key = `${y}-${pad2(i + 1)}`;
      return { key, label: `${i + 1}`, future: key > currentMonth };
    });
  }

  const bucketMap = new Map<string, CompletionBucket>();
  const span = Math.max(1, keys.length - 1);
  const buckets: CompletionBucket[] = keys.map((k, idx) => {
    const b: CompletionBucket = {
      key: k.key,
      label: k.label,
      total: 0,
      autoCompleted: 0,
      manualCompleted: 0,
      cancelled: 0,
      rate: null,
      x: (idx * 100) / span,
      y: null,
      future: k.future
    };
    bucketMap.set(k.key, b);
    return b;
  });

  let autoCompleted = 0;
  let manualCompleted = 0;
  let cancelled = 0;

  for (const r of rows) {
    if (r.status === 999) autoCompleted++;
    else if (r.status === 901) manualCompleted++;
    else if (r.status === 900) cancelled++;

    const rawTime = formatWallTime(r.endTime || r.startTime || r.createTime);
    if (!rawTime) continue;
    const bucketKey = period === 'day'
      ? `${rawTime.slice(0, 10)}T${rawTime.slice(11, 13)}`
      : period === 'month'
        ? rawTime.slice(0, 10)
        : rawTime.slice(0, 7);
    const b = bucketMap.get(bucketKey);
    if (!b) continue;
    b.total++;
    if (r.status === 999) b.autoCompleted++;
    else if (r.status === 901) b.manualCompleted++;
    else if (r.status === 900) b.cancelled++;
  }

  // 生成跳过空桶的分段折线，避免无任务时段伪造为 0%
  const segments: string[] = [];
  let currentSeg: string[] = [];
  let lastDataIdx = -1;

  for (let i = 0; i < buckets.length; i++) {
    const b = buckets[i];
    if (b.total > 0) {
      b.rate = (b.autoCompleted / b.total) * 100;
      b.y = 100 - b.rate;
      currentSeg.push(`${b.x.toFixed(2)},${b.y.toFixed(2)}`);
      lastDataIdx = i;
    } else if (currentSeg.length > 0) {
      if (currentSeg.length >= 2) segments.push(currentSeg.join(' '));
      currentSeg = [];
    }
  }
  if (currentSeg.length >= 2) segments.push(currentSeg.join(' '));

  const totalCount = rows.length;
  const autoRate = totalCount ? (autoCompleted / totalCount) * 100 : null;
  let lastNonFutureIdx = 0;
  for (let i = buckets.length - 1; i >= 0; i--) {
    if (!buckets[i].future) { lastNonFutureIdx = i; break; }
  }
  const activeIndex = lastDataIdx >= 0 ? lastDataIdx : lastNonFutureIdx;

  return {
    period,
    fromDate: range.fromDate,
    toDate: range.toDate,
    totalCount,
    serverTotal,
    autoCompleted,
    manualCompleted,
    cancelled,
    autoRate,
    autoRateText: totalCount ? `${autoRate!.toFixed(1)}%` : '—',
    autoShare: totalCount ? (autoCompleted / totalCount) * 100 : 0,
    manualShare: totalCount ? (manualCompleted / totalCount) * 100 : 0,
    cancelledShare: totalCount ? (cancelled / totalCount) * 100 : 0,
    truncated: serverTotal > rows.length,
    buckets,
    segments,
    activeIndex: Math.max(0, activeIndex)
  };
}
