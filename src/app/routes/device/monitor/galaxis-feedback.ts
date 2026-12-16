import { signal } from '@angular/core';

// 《穿梭板与RCS通讯》表二第 52、55 行。两个反馈相互独立；货格库存不参与判断。
export function describeFeedback(palletStatus: unknown, hasRack: unknown) {
  const deck = palletStatus === 0 ? '低位' : palletStatus === 1 ? '高位' : palletStatus === 2 ? '异常' : '未知';
  const above = hasRack === 0 ? '有货' : hasRack === 1 ? '无货' : '未知';
  const label = deck === '异常' ? '托板异常' : deck === '未知' || above === '未知' ? '状态未知'
    : deck === '低位' ? (above === '有货' ? '车在货下' : '空车')
    : (above === '有货' ? '已载货' : '空顶');
  return { deck, above, label };
}

const UNKNOWN = describeFeedback(null, null);
const TIMEOUT_MS = 3000;
interface Sample {
  seq: number;
  at: number;
  value: typeof UNKNOWN;
  expiry: ReturnType<typeof setTimeout>;
  position?: {Tier:unknown; Bay:unknown; Row:unknown; realCell:unknown; currentCell:unknown; state:string};
}

// 只接收 SignalR 本次推送，绝不从初始 devices 或跨帧合并的 raw 中取“当前”反馈。
export class GalaxisFeedback {
  private readonly samples = new Map<string, Sample>();
  private readonly revision = signal(0);

  constructor(private readonly expired?: (id: string) => void) {}
  accept(batch: Record<string, any>): ReadonlySet<string> {
    const fresh = new Set<string>();
    for (const [id, data] of Object.entries(batch)) {
      const state = String(data?.state ?? '').toLowerCase();
      if (state === 'offline' || state === 'disabled') { this.drop(id); continue; }
      const raw = data?.raw;
      if (!raw || raw.deviceType !== 1) continue;
      const seq = raw.seqNo;
      if (seq === 0) continue; // 任务回执不是周期心跳，不能续期
      if (!Number.isInteger(seq) || seq < 1 || seq > 255) { this.drop(id); continue; }
      const now = Date.now();
      const old = this.samples.get(id);
      // 初连可能回放库存快照；在 3 秒内收到两个前进的 1…255 循环序号才确认新鲜。
      const recent = old && now >= old.at && now - old.at < TIMEOUT_MS;
      if (recent && (seq === old.seq || (seq - old.seq + 255) % 255 > 127)) continue;
      if (old) clearTimeout(old.expiry);
      const value = recent ? describeFeedback(raw.palletStatus, raw.hasRack) : UNKNOWN;
      // 仅保留这一帧的报位，不能用前面帧的合并坐标代替本次位置。
      const position = recent ? {Tier:raw.Tier, Bay:raw.Bay, Row:raw.Row, realCell:raw.realCell, currentCell:raw.currentCell, state} : undefined;
      this.samples.set(id, { seq, at: now, value, position, expiry: setTimeout(() => { this.drop(id); this.expired?.(id); }, TIMEOUT_MS) });
      if (recent) fresh.add(id);
      if (value.deck !== old?.value.deck || value.above !== old?.value.above) this.revision.update(n => n + 1);
    }
    return fresh;
  }

  read(id: string) {
    this.revision();
    const sample = this.samples.get(String(id));
    const age = sample ? Date.now() - sample.at : Infinity;
    return sample && age >= 0 && age < TIMEOUT_MS ? sample.value : UNKNOWN;
  }

  readPosition(id: string) {
    const sample = this.samples.get(String(id));
    const age = sample ? Date.now() - sample.at : Infinity;
    return age >= 0 && age < TIMEOUT_MS ? sample?.position : undefined;
  }

  private drop(id: string): void {
    const old = this.samples.get(id);
    if (!old) return;
    clearTimeout(old.expiry);
    this.samples.delete(id);
    this.revision.update(n => n + 1);
  }

  clear = (): void => { for (const id of this.samples.keys()) this.drop(id); };
}
