import { Injectable } from '@angular/core';

export interface SpringTuning {
  stiffness?: number;
  damping?: number;
}

export type SpringValues = Record<string, number>;

export interface SpringOptions extends SpringTuning {
  /** 起始值；不传则从当前位置和速度继续，动到一半也能直接转向 */
  from?: SpringValues;
  /** 毫秒 */
  delay?: number;
  /** 单个数值单独调弹性 */
  per?: Record<string, SpringTuning>;
  /** 数值到样式的换算；默认 x / y / scale / opacity。只用 transform 和 opacity，才能由合成器执行 */
  style?: (values: SpringValues) => { transform: string, opacity?: number };
}

/** 滑块停靠的一段：沿滑动方向的起点和长度 */
export interface Span {
  start: number;
  size: number;
}

export interface SlideOptions {
  axis: 'x' | 'y';
  /** 移动方向上先到的一侧 */
  lead?: SpringTuning;
  /** 后跟上的一侧，比 lead 软，移动时被拉长 */
  trail?: SpringTuning;
  /** 拉长的上限，以停靠长度计；不传不限 */
  maxStretch?: number;
}

interface Sample {
  position: SpringValues;
  velocity: SpringValues;
}

interface Motion {
  animation: Animation;
  delay: number;
  samples: Sample[];
}

const SAMPLE_MS = 1000 / 60;
const STEPS_PER_SAMPLE = 4;
const MAX_SAMPLES = 120;
const IDENTITY: SpringValues = { x: 0, y: 0, scale: 1, opacity: 1 };

const defaultStyle = (values: SpringValues) => {
  const { x, y, scale, opacity } = { ...IDENTITY, ...values };
  return { transform: `translate3d(${x}px, ${y}px, 0) scale(${scale})`, opacity: Math.min(1, Math.max(0, opacity)) };
};

/**
 * 弹簧动效：先把整段弹簧轨迹算好，再交给浏览器合成器播放，页面忙着加载时动画也不会卡住。
 * 轨迹留着备查，中途改目标时取当时的位置和速度接着走，不排队也不重播。
 * 播完不留行内样式；目标不是原位的元素由调用方自己写好最终样式。
 */
@Injectable({
  providedIn: 'root'
})
export class MotionService {

  private readonly _reduced = matchMedia('(prefers-reduced-motion: reduce)');
  private readonly _motions = new WeakMap<HTMLElement, Motion>();

  /** 系统要求减少动画 */
  public get reduced(): boolean {
    return this._reduced.matches;
  }

  public spring(element: HTMLElement, to: SpringValues, options: SpringOptions = {}): void {
    const current = options.from ? undefined : this.current(element);
    this.stop(element);
    if (this.reduced) {
      return;
    }
    const start: Sample = { position: {}, velocity: {} };
    for (const key of Object.keys(to)) {
      start.position[key] = options.from?.[key] ?? current?.position[key] ?? IDENTITY[key] ?? to[key];
      start.velocity[key] = current?.velocity[key] ?? 0;
    }
    const samples = simulate(start, to, options);
    const style = options.style ?? defaultStyle;
    const delay = options.delay ?? 0;
    const animation = element.animate(samples.map(sample => ({ ...style(sample.position) })), {
      duration: (samples.length - 1) * SAMPLE_MS,
      delay,
      fill: 'backwards'
    });
    this._motions.set(element, { animation, delay, samples });
  }

  /**
   * 选中滑块：前沿快、后沿慢。元素自身已经放在 to 的位置和长度上，这里只补上从 from 过去的过程；
   * 动到一半再换目标时从当前位置转向。
   */
  public slide(element: HTMLElement, from: Span, to: Span, options: SlideOptions): void {
    const { axis, lead = { stiffness: 560, damping: 42 }, trail = { stiffness: 190, damping: 25 }, maxStretch = Infinity } = options;
    const forward = to.start >= from.start;
    const letter = axis.toUpperCase();
    this.spring(element, { start: to.start, end: to.start + to.size }, {
      from: this.moving(element) ? undefined : { start: from.start, end: from.start + from.size },
      per: forward ? { start: trail, end: lead } : { start: lead, end: trail },
      style: value => {
        const size = Math.min(Math.max(2, value.end - value.start), to.size * maxStretch);
        const start = forward ? value.end - size : value.start;
        return { transform: `translate${letter}(${start}px) scale${letter}(${size / to.size})` };
      }
    });
  }

  /** 操作成功后，一个小光点从按钮走到结果所在的位置，再轻轻弹一下：看得出改动落在了哪里 */
  public async trace(from: HTMLElement, to: HTMLElement, color: string): Promise<void> {
    if (this.reduced || !from.isConnected || !to.isConnected) {
      return;
    }
    const [a, b] = [from, to].map(element => element.getBoundingClientRect());
    const dot = document.createElement('i');
    dot.style.cssText = `position:fixed;left:-3px;top:-3px;width:6px;height:6px;border-radius:50%;background:${color};box-shadow:0 0 8px 2px ${color};pointer-events:none;z-index:1100`;
    document.body.append(dot);
    const at = (x: number, y: number, opacity: number) => ({ transform: `translate(${x}px, ${y}px)`, opacity });
    const [x1, y1, x2, y2] = [a.x + a.width / 2, a.y, b.x + b.width / 2, b.y + b.height / 2];
    const lift = Math.min(y1, b.y) - 8;
    await dot.animate([at(x1, y1, 0), at(x1, lift, 1), at(x2, lift, 1), at(x2, y2, 0)],
      { duration: 420, easing: 'cubic-bezier(.45, 0, .35, 1)' }).finished.catch((): void => undefined);
    dot.remove();
    this.spring(to, { scale: 1 }, { from: { scale: 1.14 }, stiffness: 420, damping: 22 });
  }

  public moving(element: HTMLElement): boolean {
    return this._motions.get(element)?.animation.playState === 'running';
  }

  public stop(element: HTMLElement): void {
    this._motions.get(element)?.animation.cancel();
    this._motions.delete(element);
  }

  private current(element: HTMLElement): Sample | undefined {
    if (!this.moving(element)) {
      return undefined;
    }
    const motion = this._motions.get(element);
    const index = Math.round((Number(motion.animation.currentTime) - motion.delay) / SAMPLE_MS);
    return motion.samples[Math.min(Math.max(index, 0), motion.samples.length - 1)];
  }
}

function simulate(start: Sample, to: SpringValues, options: SpringOptions): Sample[] {
  const samples = [start];
  const dt = SAMPLE_MS / 1000 / STEPS_PER_SAMPLE;
  for (let rest = false; !rest && samples.length < MAX_SAMPLES;) {
    const { position, velocity } = structuredClone(samples.at(-1));
    rest = true;
    for (const key of Object.keys(to)) {
      const stiffness = options.per?.[key]?.stiffness ?? options.stiffness ?? 240;
      const damping = options.per?.[key]?.damping ?? options.damping ?? 27;
      for (let i = 0; i < STEPS_PER_SAMPLE; i++) {
        velocity[key] += (stiffness * (to[key] - position[key]) - damping * velocity[key]) * dt;
        position[key] += velocity[key] * dt;
      }
      // 缩放和透明度的量级是 0~1，静止阈值要比像素细
      const precision = key === 'scale' || key === 'opacity' ? .002 : .15;
      rest &&= Math.abs(to[key] - position[key]) < precision && Math.abs(velocity[key]) < precision * 15;
    }
    samples.push({ position, velocity });
  }
  samples.push({ position: { ...to }, velocity: Object.fromEntries(Object.keys(to).map(key => [key, 0])) });
  return samples;
}
