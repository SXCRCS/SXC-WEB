// 来自 AlarmRecordsController：内核是带时区的瞬时点；设备旧表是仓库墙钟。
// 仅为墙钟做日历差运算借用 UTC，不把仓库时间换到浏览器本地时区。
export type AlarmSource = 'kernel' | 'current' | 'history';
type Label = (name: string) => string;
type Moment = { display: string; seconds: number; fraction: number };
const int32 = (n: number) => Number.isInteger(n) && n >= -2147483648 && n <= 2147483647;
const pad = (n: number) => String(n).padStart(2, '0');

export function localAlarmTime(date: Date): string {
  return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate()) +
    ' ' + pad(date.getHours()) + ':' + pad(date.getMinutes()) + ':' + pad(date.getSeconds());
}

function readTime(raw: string, kernel: boolean): Moment | undefined {
  if (typeof raw !== 'string' || raw.length > 33) return;
  const m = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d):(\d\d)(?:\.(\d{1,7}))?(Z|[+-]\d\d:\d\d)?$/.exec(raw);
  if (!m || kernel !== !!m[8]) return;
  const [, y, , , h, min, s, f = '', zone = 'Z'] = m;
  if (+y < 1000 || +h > 23 || +min > 59 || +s > 59) return;
  const wall = raw.slice(0, 19);
  const calendar = new Date(wall + 'Z');
  if (!Number.isFinite(calendar.valueOf()) || calendar.toISOString().slice(0, 19) !== wall) return;
  const date = kernel ? new Date(wall + zone) : calendar;
  if (!Number.isFinite(date.valueOf())) return;
  const display = kernel ? localAlarmTime(date) : wall.replace('T', ' ');
  // 保留 .NET 的 7 位小数进行先后比较，避免截为毫秒后把倒序误判成同时。
  return { display, seconds: date.valueOf() / 1000, fraction: Number(f.padEnd(7, '0')) };
}

function span(start: Moment, end: Moment, t: Label): string | undefined {
  const seconds = end.seconds - start.seconds - Number(end.fraction < start.fraction);
  if (seconds < 0) return;
  if (!seconds && end.fraction !== start.fraction) return t('subSecond');
  const days = Math.floor(seconds / 86400);
  const clock = [Math.floor(seconds / 3600) % 24, Math.floor(seconds / 60) % 60, seconds % 60].map(pad).join(':');
  return days ? days + ' ' + t('dayUnit') + ' ' + clock : clock;
}

export function alarmMetrics(source: AlarmSource, x: {at?: string; clearedAt?: string; layer?: number; cellIdx?: number; cellCode?: string; location?: string}, t: Label) {
  const kernel = source === 'kernel';
  const start = readTime(x.at, kernel);
  const end = source === 'current' ? undefined : readTime(x.clearedAt, kernel);
  // Current.at 是设备状态时间；未清除日志也不能当作故障仍在持续。绝不减 Date.now()。
  let duration = t('unknownDuration');
  let measured = false;
  if (source !== 'current') {
    if ((x.at && !start) || (x.clearedAt && !end)) duration = t('badTime');
    else if (start && end) {
      const value = span(start, end, t);
      measured = value !== undefined;
      duration = value ?? t('badTime');
    } else if (start) duration = t('notTimed');
  }
  // 当时最后确认格，不是阻塞目标。原表无版本化地图，不能以当前 3d.json 反查历史坐标。
  // 新记录自带格码（设备记录为当时位置）；旧记录只有层和格索引。
  const position = [];
  if (x.cellCode || x.location) position.push(x.cellCode || x.location);
  else if (kernel) {
    if (int32(x.layer)) position.push(x.layer + ' ' + t('floorUnit'));
    if (int32(x.cellIdx) && x.cellIdx >= 0) position.push(t('cellIndex') + ' ' + x.cellIdx);
  }
  return {
    start: start?.display || '', end: end?.display || '',
    point: position.join(' · ') || t('unknownPoint'), knownPoint: !!position.length,
    duration, measured
  };
}
