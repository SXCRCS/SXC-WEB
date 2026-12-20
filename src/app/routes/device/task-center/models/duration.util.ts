/** Extracts 1-based tier number from a grid cell code like "03-12-08" or "3-12-8". */
export function extractTier(cell?: string | null): number | null {
  if (typeof cell !== 'string') return null;
  const trimmed = cell.trim();
  const match = /^(\d{1,3})-\d{1,3}-\d{1,3}$/.exec(trimmed);
  if (!match) return null;
  const tier = Number(match[1]);
  return Number.isInteger(tier) && tier > 0 ? tier : null;
}

export function calcElapsedSeconds(stamp?: string | null, nowMs = Date.now()): number | null {
  if (typeof stamp !== 'string' || !stamp.trim()) return null;
  const parsed = Date.parse(stamp.trim());
  if (!Number.isFinite(parsed)) return null;
  const diff = Math.floor((nowMs - parsed) / 1000);
  return diff >= 0 && diff < 86400 * 30 ? diff : null;
}

export function formatDuration(seconds: number | null): string {
  if (seconds == null || !Number.isFinite(seconds) || seconds < 0) return '--';
  const s = Math.floor(seconds);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  const remS = s % 60;
  if (m < 60) return `${String(m).padStart(2, '0')}:${String(remS).padStart(2, '0')}`;
  const h = Math.floor(m / 60);
  const remM = m % 60;
  return `${h}h ${String(remM).padStart(2, '0')}m`;
}

export function formatClockTime(stamp?: string | null): string {
  if (typeof stamp !== 'string' || !stamp.trim()) return '--';
  const raw = stamp.trim();
  if (/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}$/.test(raw)) {
    return raw.slice(11, 19);
  }
  const ms = Date.parse(raw);
  if (!Number.isFinite(ms)) return raw;
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

/** 当天只显示时分秒，跨天带上月日（MM-DD HH:mm:ss）；无值或无法解析显示 --。 */
export function formatShortStamp(stamp?: string | null, now = new Date()): string {
  if (typeof stamp !== 'string' || !stamp.trim()) return '--';
  const ms = Date.parse(stamp.trim());
  if (!Number.isFinite(ms)) return '--';
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, '0');
  const clock = `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
  const sameDay = d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
  return sameDay ? clock : `${p(d.getMonth() + 1)}-${p(d.getDate())} ${clock}`;
}
