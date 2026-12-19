// Input is an already-scoped server aggregate. Never sum the alarm-records window or current snapshots.
export type AnalysisSource = 'kernel' | 'history';
export type Period = 'day' | 'last7' | 'week' | 'month' | 'year';
export const periods: Period[] = ['day', 'last7', 'week', 'month', 'year'];
export interface AnalysisQuery { source: AnalysisSource; period: Period; date?: string; device?: string; }
interface AnalysisDto {
  source: AnalysisSource;
  period: Period;
  device: string | null;
  siteId: string;
  siteOffset: string;
  siteToday: string;
  siteHour: number;
  from: string;
  until: string;
  complete: boolean;
  total: number;
  unknownDevice: number;
  unknownPoint: number;
  unknownCode: number;
  buckets: { key: string; count: number }[];
  devices: { device: string; count: number }[];
  points: { point: string; count: number }[];
  codes: { code: string; count: number }[];
  hours: number[];
}

const day = 86400000;
// UTC is just a timezone-free calendar for already-local site date labels, never browser time.
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const parse = (value: string) => Date.parse(value + 'T00:00:00Z');
export function validDate(value: string): boolean {
  return typeof value === 'string' && /^[1-9]\d{3}-\d\d-\d\d$/.test(value)
    && Number.isFinite(parse(value)) && iso(parse(value)) === value;
}

export function interval(period: Period, anchor: string): [string, string] {
  const t = parse(anchor);
  const d = new Date(t);
  if (period === 'day') return [anchor, iso(t + day)];
  if (period === 'last7') return [iso(t - 6 * day), iso(t + day)];
  if (period === 'week') {
    const monday = t - ((d.getUTCDay() + 6) % 7) * day;
    return [iso(monday), iso(monday + 7 * day)];
  }
  const y = d.getUTCFullYear();
  if (period === 'month') return [iso(Date.UTC(y,d.getUTCMonth(),1)), iso(Date.UTC(y,d.getUTCMonth()+1,1))];
  return [iso(Date.UTC(y,0,1)),iso(Date.UTC(y+1,0,1))];
}

/** 翻页锚点：近 7 天以锚点为末日，整体移动 7 天且不超过今天；其余周期落在相邻周期内。 */
export function neighbours(period: Period, from: string, until: string, today: string) {
  const next = period === 'last7' ? iso(Math.min(parse(until) + 6 * day, parse(today))) : until;
  return { last: iso(parse(until) - day), previous: iso(parse(from) - day), next, hasNext: until <= today };
}

function rank(items: {name: string; count: number}[], unmatched: number, total: number) {
  const names = new Set<string>();
  let sum = unmatched;
  for (const item of items) {
    const id = item.name;
    if (typeof id !== 'string' || !id.trim() || id !== id.trim() || names.has(id) ||
        !Number.isSafeInteger(item.count) || item.count < 1) throw Error('invalid group');
    names.add(id);
    sum += item.count;
  }
  if (sum !== total) throw Error('group coverage');
  items.sort((a,b) => b.count - a.count || a.name.localeCompare(b.name,'zh-CN',{numeric:true}));
  return items.map((item,i) => ({
    ...item, rank: i + 1, percent: percent(item.count, total), fraction: item.count / total * 100
  }));
}
export function percent(n: number, total: number): string {
  if (!total) return '—';
  const v = n / total * 100;
  return v > 0 && v < .1 ? '<0.1%' : v < 100 && v > 99.9 ? '>99.9%' : v.toFixed(1) + '%';
}

export function report(input: unknown, request: AnalysisQuery) {
  const data = input as AnalysisDto;
  const {period,source} = request;
  if (!data || data.complete !== true || data.period !== period || data.source !== source ||
      (data.device ?? '') !== (request.device ?? '') ||
      !validDate(data.siteToday) || typeof data.siteId !== 'string' || !data.siteId.trim() ||
      !Number.isInteger(data.siteHour) || data.siteHour < 0 || data.siteHour > 23 ||
      !/^[+-](?:(?:0\d|1[0-3]):[0-5]\d|14:00)$/.test(data.siteOffset) ||
      ![data.total,data.unknownDevice,data.unknownPoint,data.unknownCode].every(n => Number.isSafeInteger(n) && n >= 0) ||
      ![data.buckets,data.devices,data.points,data.codes,data.hours].every(Array.isArray)) throw Error('invalid scope');
  const date = request.date || data.siteToday;
  if (!validDate(date) || date > data.siteToday) throw Error('invalid date');
  const [from,until] = interval(period,date);
  if (from !== data.from || until !== data.until) throw Error('wrong range');
  const count = period === 'day' ? 24 : period === 'year' ? 12 : (parse(until) - parse(from)) / day;
  if (count !== data.buckets.length) throw Error('incomplete buckets');
  const cutoff = period === 'day' ? data.siteToday+'T'+String(data.siteHour).padStart(2,'0')
    : period === 'year' ? data.siteToday.slice(0,7) : data.siteToday;
  let sum = 0;
  const buckets = data.buckets.map((b,i) => {
    const expected = period === 'day' ? from+'T'+String(i).padStart(2,'0')
      : period === 'year' ? from.slice(0,5)+String(i+1).padStart(2,'0') : iso(parse(from)+i*day);
    if (b.key !== expected || !Number.isSafeInteger(b.count) || b.count < 0 ||
        (expected > cutoff && b.count > 0)) throw Error('invalid bucket');
    sum += b.count;
    return {
      label: period === 'day' ? expected.slice(-2)+':00' : period==='year' ? expected.slice(-2)
        : period==='week' || period==='last7' ? expected.slice(5).replace('-','/') : expected.slice(-2),
      key: expected, value: b.count, future: expected > cutoff, current: expected === cutoff,
      x: i * 100 / (count - 1)
    };
  });
  if (sum !== data.total) throw Error('bucket coverage');
  const devices = rank(data.devices.map(d => ({name:d.device,count:d.count})), data.unknownDevice, data.total);
  const points = rank(data.points.map(d => ({name:d.point,count:d.count})), data.unknownPoint, data.total);
  const codes = rank(data.codes.map(d => ({name:d.code,count:d.count})), data.unknownCode, data.total);
  if (data.hours.length !== 24 || !data.hours.every(n => Number.isSafeInteger(n) && n >= 0) ||
      data.hours.reduce((a,b) => a + b, 0) !== data.total) throw Error('hour coverage');
  const busiest = Math.max(...data.hours);
  const hours = data.hours.map((count,hour) => ({hour, count, height: busiest ? count / busiest * 100 : 0}));
  const peakHour = data.hours.indexOf(busiest);
  const active = buckets.filter(b => !b.future);
  const peak = active.reduce((a,b) => a.value >= b.value ? a : b);
  const step = Math.max(1, Math.ceil(peak.value / 4));
  const ticks = Array.from({length:5},(_,i) => (4-i) * step);
  const trend = buckets.map(b => ({...b, y: 100 - b.value * 100 / (step * 4)}));
  const line = trend.filter(b => !b.future).map(b => b.x + ',' + b.y).join(' ');
  return { siteId:data.siteId, siteOffset:data.siteOffset, siteToday:data.siteToday, date, total:data.total,
    period,source,device:request.device || '',from,until, ...neighbours(period,from,until,data.siteToday),
    unknownDevice:data.unknownDevice, unknownPoint:data.unknownPoint, unknownCode:data.unknownCode,
    devices,points,codes,hours,peakHour,peak,trend,lastActive:active.length-1,line,ticks };
}
export type AnalysisReport = ReturnType<typeof report>;
