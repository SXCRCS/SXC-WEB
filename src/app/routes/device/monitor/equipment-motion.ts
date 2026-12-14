import type { VisualEquipment } from './equipment-telemetry';

/** Display-only interpolation. Never infer a destination, a load or an arrival. */
export class EquipmentMotion {
  private lastReceived = -Infinity;
  private slide?: { from: number; start: number; end: number };
  private start = 0;
  private canAnimate = false;
  sample?: VisualEquipment;
  /** One-based, nullable and allowed to be fractional between landings. */
  position: number | null = null;
  directionPhase: number | null = null;

  constructor(
    private readonly kind: VisualEquipment['kind'],
    private readonly id: string,
    private readonly layers: number[], // one-based landings, ascending
    private readonly reduceMotion: () => boolean
  ) {}

  private usable(v: VisualEquipment, now: number): boolean {
    if (v?.source !== 'sim' || v.kind !== this.kind || v.deviceId !== this.id ||
        !Number.isFinite(v.receivedMs) || v.receivedMs > now || !Number.isFinite(v.expiresMs) ||
        v.expiresMs <= now || !Number.isInteger(v.seq) || v.seq < 0 ||
        !['idle', 'running', 'paused', 'fault', 'finished'].includes(v.status) ||
        ![-1, 0, 1].includes(v.direction)) return false;
    if (this.kind === 'conveyor') return v.layer === this.layers[0];
    if (v.layer !== null && !this.layers.includes(v.layer)) return false;
    if (v.targetLayer !== null && !this.layers.includes(v.targetLayer)) return false;
    if (v.position === null) return !v.atLayer || v.layer !== null;
    return Number.isFinite(v.position) && v.position >= this.layers[0] &&
      v.position <= this.layers[this.layers.length - 1] &&
      (!v.atLayer || v.position === v.layer);
  }

  private clear(): void {
    this.sample = undefined;
    this.canAnimate = false;
    this.slide = undefined;
    this.position = this.directionPhase = null;
  }

  /** Full-frame input. A missing device, explicit offline or stale packet never moves. */
  accept(v: VisualEquipment | undefined, now: number): void {
    if (v && v.receivedMs < this.lastReceived) {
      this.tick(now);
      return;
    }
    if (!v || !this.usable(v, now)) {
      if (v && Number.isFinite(v.receivedMs) && v.receivedMs <= now) {
        this.lastReceived = Math.max(this.lastReceived, v.receivedMs);
      }
      this.clear();
      return;
    }
    if (v.receivedMs === this.lastReceived && (!this.sample || this.sample.seq >= v.seq)) {
      this.tick(now);
      return;
    }
    this.tick(now);
    const prior = this.sample, previous = this.position;
    this.sample = v;
    this.lastReceived = v.receivedMs;
    this.slide = undefined;
    this.canAnimate = v.status === 'running' && v.direction !== 0 && !this.reduceMotion();

    if (this.kind === 'conveyor') {
      if (!prior || prior.status !== 'running' || prior.direction !== v.direction) this.start = now;
    } else {
      const next = v.position ?? (v.atLayer ? v.layer : null);
      this.position = next;
      if (prior && this.canAnimate && !v.atLayer && previous !== null && next !== null &&
          Math.sign(next - previous) === v.direction && Math.abs(next - previous) <= 1) {
        // Bounded smoothing between *received* samples. Never use the target as a sample.
        const duration = Math.min(160, v.receivedMs - prior.receivedMs, v.expiresMs - now);
        if (duration > 0) this.slide = { from: previous, start: now, end: now + duration };
      }
    }
    this.tick(now);
  }

  get animated(): boolean {
    return !!this.slide || this.directionPhase !== null;
  }

  tick(now: number): void {
    const v = this.sample;
    if (!v) return;
    if (now >= v.expiresMs) { this.clear(); return; }
    if (this.kind === 'conveyor') {
      this.directionPhase = this.canAnimate && !this.reduceMotion() ?
        (((now - this.start) % 1050) / 1050 - .5) * v.direction : null;
    } else if (this.slide) {
      const { start, end, from } = this.slide;
      const a = this.reduceMotion() ? 1 : Math.min(1, Math.max(0, (now - start) / (end - start)));
      this.position = from + (v.position - from) * a;
      if (a === 1) this.slide = undefined;
    }
  }
}
