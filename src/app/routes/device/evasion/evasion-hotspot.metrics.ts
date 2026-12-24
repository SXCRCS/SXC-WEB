export interface EvasionDayStat {
  date: string;
  evades: number;
  delaySeconds: number;
}

export interface EvasionRow {
  segment: number;
  from: string | null;
  to: string | null;
  evades: number;
  delaySeconds: number;
  holdSeconds: number;
  queueSeconds: number;
  lostSeconds: number;
  headOn: number;
  noSpot: number;
  forward: number;
  backward: number;
  oneWay: boolean;
  advice: string | null;
  days: EvasionDayStat[];
}

export type EvasionPreset = 7 | 14 | 30;
export type EvasionSortKey = 'lost' | 'hold' | 'queue' | 'delay' | 'perDay' | 'evades' | 'headOn' | 'noSpot' | 'traffic' | 'oneWay';
export type AdviceTone = 'blue' | 'red' | 'orange';

export interface ParsedAdviceItem {
  code: string;
  value: string;
  tone: AdviceTone;
  text: string;
}

export interface DailyTrendBucket {
  date: string;
  shortLabel: string;
  delaySeconds: number;
  evades: number;
  activeSegments: number;
  delayPct: number;
  evadesPct: number;
}

export interface DailyTrendSeries {
  buckets: DailyTrendBucket[];
  maxDelay: number;
  maxEvades: number;
  truncated: boolean;
}

export interface RowSparkPoint {
  date: string;
  delaySeconds: number;
  evades: number;
  heightPct: number;
}

export interface HotspotRankItem {
  rank: number;
  key: string;
  row: EvasionRow;
  label: string;
  layer: string;
  sharePct: number;
  shareText: string;
  barWidthPct: number;
  hasStopped: boolean;
  adviceCount: number;
}

export interface LayerSummaryItem {
  layer: string;
  segmentCount: number;
  delaySeconds: number;
  evades: number;
  headOn: number;
  noSpot: number;
  oneWayCount: number;
  adviceCount: number;
  sharePct: number;
  shareText: string;
  barWidthPct: number;
}

export interface EvasionSummaryStats {
  segmentCount: number;
  totalDelaySeconds: number;
  avgDelayPerDay: number;
  totalEvades: number;
  totalHeadOn: number;
  totalNoSpot: number;
  oneWayCount: number;
  layerCount: number;
  adviceRowCount: number;
  stoppedAdviceCount: number;
  oneWayAdviceCount: number;
  reserveAdviceCount: number;
}

const DAY_MS = 86_400_000;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function parseUtcMs(date: string): number | null {
  if (!DATE_RE.test(date)) return null;
  const ms = Date.parse(`${date}T00:00:00Z`);
  return Number.isFinite(ms) ? ms : null;
}

function isoDateFromUtcMs(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

export function rowKey(x: EvasionRow): string {
  return `${x.segment}|${x.from ?? ''}|${x.to ?? ''}`;
}

/** 格码是 层-列-排，前两位是层 */
export function extractLayer(x: EvasionRow): string {
  return x.from?.slice(0, 2) ?? '';
}

export function formatSegment(x: EvasionRow): string {
  if (!x.from) return String(x.segment);
  return x.from === x.to ? x.from : `${x.from} ~ ${x.to}`;
}

export function computeDayCount(from: string, to: string): number {
  const startMs = parseUtcMs(from);
  const endMs = parseUtcMs(to);
  if (startMs === null || endMs === null || endMs < startMs) return 1;
  return Math.max(1, Math.round((endMs - startMs) / DAY_MS) + 1);
}

export function formatPct(part: number, total: number): string {
  if (!total || part <= 0) return total ? '0%' : '—';
  const v = (part / total) * 100;
  if (v > 0 && v < 0.1) return '<0.1%';
  if (v < 100 && v > 99.9) return '>99.9%';
  return `${v.toFixed(1)}%`;
}

export function parseAdviceItems(
  advice: string | null,
  translateFn: (code: string, value: string) => string
): ParsedAdviceItem[] {
  if (!advice) return [];
  return advice
    .split(';')
    .map(s => s.trim())
    .filter(Boolean)
    .map(item => {
      const idx = item.indexOf(':');
      const code = (idx >= 0 ? item.slice(0, idx) : item).trim();
      const rawValue = idx >= 0 ? item.slice(idx + 1).trim() : '';
      const value = rawValue.replace(/>/g, ' → ');
      const tone: AdviceTone = code === 'stopped' ? 'red' : code === 'reserve' ? 'orange' : 'blue';
      return {
        code,
        value,
        tone,
        text: translateFn(code, value)
      };
    });
}

function splitAdviceCodes(advice: string | null): string[] {
  if (!advice) return [];
  return advice
    .split(';')
    .map(s => s.trim())
    .filter(Boolean)
    .map(item => {
      const idx = item.indexOf(':');
      return (idx >= 0 ? item.slice(0, idx) : item).trim();
    });
}

export function buildDailySeries(
  rows: readonly EvasionRow[],
  from: string,
  to: string,
  maxDays = 31
): DailyTrendSeries {
  const startMs = parseUtcMs(from);
  const endMs = parseUtcMs(to);
  if (startMs === null || endMs === null || endMs < startMs) {
    return { buckets: [], maxDelay: 0, maxEvades: 0, truncated: false };
  }

  const dayCount = Math.round((endMs - startMs) / DAY_MS) + 1;
  const truncated = dayCount > maxDays;
  const span = Math.min(dayCount, maxDays);

  const byDay = new Map<string, { delaySeconds: number; evades: number; activeSegments: number }>();
  for (const r of rows) {
    const seen = new Set<string>();
    for (const d of r.days ?? []) {
      const key = d.date.slice(0, 10);
      let slot = byDay.get(key);
      if (!slot) {
        slot = { delaySeconds: 0, evades: 0, activeSegments: 0 };
        byDay.set(key, slot);
      }
      slot.delaySeconds += d.delaySeconds;
      slot.evades += d.evades;
      if ((d.delaySeconds > 0 || d.evades > 0) && !seen.has(key)) {
        slot.activeSegments++;
        seen.add(key);
      }
    }
  }

  const raw = Array.from({ length: span }, (_, i) => {
    const date = isoDateFromUtcMs(endMs - (span - 1 - i) * DAY_MS);
    const slot = byDay.get(date);
    return {
      date,
      shortLabel: date.slice(5),
      delaySeconds: slot?.delaySeconds ?? 0,
      evades: slot?.evades ?? 0,
      activeSegments: slot?.activeSegments ?? 0
    };
  });

  const maxDelay = Math.max(0, ...raw.map(b => b.delaySeconds));
  const maxEvades = Math.max(0, ...raw.map(b => b.evades));

  const buckets: DailyTrendBucket[] = raw.map(b => ({
    ...b,
    delayPct: maxDelay > 0 ? (b.delaySeconds / maxDelay) * 100 : 0,
    evadesPct: maxEvades > 0 ? (b.evades / maxEvades) * 100 : 0
  }));

  return { buckets, maxDelay, maxEvades, truncated };
}

export function buildRowSparkline(
  row: EvasionRow,
  from: string,
  to: string,
  maxDays = 31
): RowSparkPoint[] {
  const startMs = parseUtcMs(from);
  const endMs = parseUtcMs(to);
  if (startMs === null || endMs === null || endMs < startMs) return [];

  const dayCount = Math.round((endMs - startMs) / DAY_MS) + 1;
  const span = Math.min(dayCount, maxDays);
  const byDay = new Map<string, EvasionDayStat>();
  for (const d of row.days ?? []) {
    byDay.set(d.date.slice(0, 10), d);
  }

  const raw = Array.from({ length: span }, (_, i) => {
    const date = isoDateFromUtcMs(endMs - (span - 1 - i) * DAY_MS);
    const stat = byDay.get(date);
    return {
      date,
      delaySeconds: stat?.delaySeconds ?? 0,
      evades: stat?.evades ?? 0
    };
  });

  const maxDelay = Math.max(0, ...raw.map(p => p.delaySeconds));
  return raw.map(p => ({
    ...p,
    heightPct: maxDelay > 0 ? (p.delaySeconds / maxDelay) * 100 : 0
  }));
}

export function buildHotspotRanks(rows: readonly EvasionRow[], limit = 8): HotspotRankItem[] {
  if (!rows.length) return [];

  const sorted = [...rows].sort((a, b) => {
    if (b.lostSeconds !== a.lostSeconds) return b.lostSeconds - a.lostSeconds;
    const bEvt = b.evades + b.noSpot;
    const aEvt = a.evades + a.noSpot;
    if (bEvt !== aEvt) return bEvt - aEvt;
    return a.segment - b.segment;
  });

  const totalDelay = rows.reduce((sum, r) => sum + r.lostSeconds, 0);
  const totalEvents = rows.reduce((sum, r) => sum + r.evades + r.noSpot, 0);
  const useDelay = totalDelay > 0;
  const metricOf = (r: EvasionRow) => (useDelay ? r.lostSeconds : r.evades + r.noSpot);
  const totalMetric = useDelay ? totalDelay : totalEvents;

  return sorted.slice(0, limit).map((row, idx) => {
    const m = metricOf(row);
    const codes = splitAdviceCodes(row.advice);
    const sharePct = totalMetric > 0 ? (m / totalMetric) * 100 : 0;
    return {
      rank: idx + 1,
      key: rowKey(row),
      row,
      label: formatSegment(row),
      layer: extractLayer(row),
      sharePct,
      shareText: totalMetric > 0 ? formatPct(m, totalMetric) : '—',
      barWidthPct: sharePct,
      hasStopped: codes.includes('stopped'),
      adviceCount: codes.length
    };
  });
}

export function buildLayerSummaries(rows: readonly EvasionRow[]): LayerSummaryItem[] {
  if (!rows.length) return [];

  const map = new Map<string, {
    layer: string;
    segmentCount: number;
    delaySeconds: number;
    evades: number;
    headOn: number;
    noSpot: number;
    oneWayCount: number;
    adviceCount: number;
  }>();

  for (const r of rows) {
    const layer = extractLayer(r);
    let item = map.get(layer);
    if (!item) {
      item = {
        layer,
        segmentCount: 0,
        delaySeconds: 0,
        evades: 0,
        headOn: 0,
        noSpot: 0,
        oneWayCount: 0,
        adviceCount: 0
      };
      map.set(layer, item);
    }
    item.segmentCount++;
    item.delaySeconds += r.lostSeconds;
    item.evades += r.evades;
    item.headOn += r.headOn;
    item.noSpot += r.noSpot;
    if (r.oneWay) item.oneWayCount++;
    item.adviceCount += splitAdviceCodes(r.advice).length;
  }

  const list = [...map.values()].sort((a, b) => {
    if (b.delaySeconds !== a.delaySeconds) return b.delaySeconds - a.delaySeconds;
    const bEvt = b.evades + b.noSpot;
    const aEvt = a.evades + a.noSpot;
    if (bEvt !== aEvt) return bEvt - aEvt;
    return a.layer.localeCompare(b.layer);
  });

  const totalDelay = list.reduce((sum, l) => sum + l.delaySeconds, 0);
  const totalEvents = list.reduce((sum, l) => sum + l.evades + l.noSpot, 0);
  const useDelay = totalDelay > 0;
  const metricOf = (l: typeof list[number]) => (useDelay ? l.delaySeconds : l.evades + l.noSpot);
  const totalMetric = useDelay ? totalDelay : totalEvents;

  return list.map(l => {
    const m = metricOf(l);
    const sharePct = totalMetric > 0 ? (m / totalMetric) * 100 : 0;
    return {
      ...l,
      sharePct,
      shareText: totalMetric > 0 ? formatPct(m, totalMetric) : '—',
      barWidthPct: sharePct
    };
  });
}

export function buildEvasionSummary(rows: readonly EvasionRow[], dayCount: number): EvasionSummaryStats {
  let totalDelaySeconds = 0;
  let totalEvades = 0;
  let totalHeadOn = 0;
  let totalNoSpot = 0;
  let oneWayCount = 0;
  let adviceRowCount = 0;
  let stoppedAdviceCount = 0;
  let oneWayAdviceCount = 0;
  let reserveAdviceCount = 0;
  const layerSet = new Set<string>();

  for (const r of rows) {
    totalDelaySeconds += r.lostSeconds;
    totalEvades += r.evades;
    totalHeadOn += r.headOn;
    totalNoSpot += r.noSpot;
    if (r.oneWay) oneWayCount++;
    const layer = extractLayer(r);
    if (layer) layerSet.add(layer);

    const codes = splitAdviceCodes(r.advice);
    if (codes.length) {
      adviceRowCount++;
      for (const code of codes) {
        if (code === 'stopped') stoppedAdviceCount++;
        else if (code === 'oneWay') oneWayAdviceCount++;
        else if (code === 'reserve') reserveAdviceCount++;
      }
    }
  }

  return {
    segmentCount: rows.length,
    totalDelaySeconds,
    avgDelayPerDay: totalDelaySeconds / Math.max(1, dayCount),
    totalEvades,
    totalHeadOn,
    totalNoSpot,
    oneWayCount,
    layerCount: layerSet.size,
    adviceRowCount,
    stoppedAdviceCount,
    oneWayAdviceCount,
    reserveAdviceCount
  };
}
