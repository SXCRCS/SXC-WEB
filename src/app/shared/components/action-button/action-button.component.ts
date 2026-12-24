import {
  ChangeDetectionStrategy, Component, DestroyRef, ElementRef, NgZone, computed, effect, inject, input, signal, untracked, viewChild
} from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { NzButtonModule } from 'ng-zorro-antd/button';
import { NzIconModule } from 'ng-zorro-antd/icon';
import { NzPopconfirmModule } from 'ng-zorro-antd/popconfirm';
import { NzTooltipModule } from 'ng-zorro-antd/tooltip';
import { MotionService } from '@app/core/services/motion.service';

/** 操作的结果。cancelled：用户中途放弃或条件不满足，没有执行，按钮直接复原 */
export type ActionResult = 'done' | 'failed' | 'cancelled';
export type ActionState = 'idle' | 'busy' | 'done' | 'failed';

const DONE_STAY_MS = 1600;
const TAP_MS = 260;
const TAP_TIP_MS = 2600;
const RELEASE_RATE = -3.5;

/**
 * 会执行操作的按钮：进行中、成功、失败都显示在按钮原位，几种文字叠在同一格，切换时宽度不变。
 * - run：执行函数，返回结果；只有明确返回 'done' 才显示成功；结果不明（超时、断网）返回 'cancelled'，由提示说明，别让人直接重试
 * - hold：危险操作，按住约 1 秒才执行；hint 写后果
 * - confirm：影响能挽回的操作，点击后在按钮旁边问一句
 * - locked：当前不能执行的原因，有值时锁定按钮
 * 普通按钮直接用 nz-button，不需要本组件。
 */
@Component({
  selector: 'app-action-button',
  standalone: true,
  imports: [TranslatePipe, NzButtonModule, NzIconModule, NzPopconfirmModule, NzTooltipModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './action-button.component.html',
  styleUrl: './action-button.component.scss'
})
export class ActionButtonComponent {

  readonly label = input.required<string>();
  readonly icon = input('');
  readonly tone = input<'primary' | 'default' | 'subtle' | 'danger'>('default');
  readonly size = input<'sm' | 'md'>('md');
  readonly disabled = input(false);
  readonly busyLabel = input('');
  readonly doneLabel = input('');
  readonly hint = input('');
  readonly confirm = input('');
  readonly hold = input(false);
  readonly locked = input<string | null | undefined>('');
  readonly run = input<() => Promise<ActionResult>>();
  /** 按钮所属的对象（车号、任务号）。同一位置换了对象时清掉上一个的进度和结果 */
  readonly key = input<unknown>();
  /** 成功后光点走向的元素，通常是同一行的状态标签 */
  readonly traceTo = input<HTMLElement | null>(null);

  private readonly _button = viewChild.required('button', { read: ElementRef });
  private readonly _fill = viewChild<ElementRef<HTMLElement>>('fill');
  private readonly _motion = inject(MotionService);
  private readonly _zone = inject(NgZone);

  protected readonly current = signal<ActionState>('idle');
  protected readonly tapped = signal(false);
  protected readonly blocked = computed(() => this.disabled() || !!this.locked());
  protected readonly nzType = computed(() => this.tone() === 'primary' ? 'primary' : this.tone() === 'subtle' ? 'text' : 'default');

  private _doneTimer: ReturnType<typeof setTimeout>;
  private _tapTimer: ReturnType<typeof setTimeout>;
  private _hold: Animation[] | null = null;
  private _pressedAt = 0;
  private _destroyed = false;

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this._destroyed = true;
      clearTimeout(this._doneTimer);
      clearTimeout(this._tapTimer);
      this.dropHold();
    });
    effect(() => {
      this.key();
      untracked(() => {
        clearTimeout(this._doneTimer);
        this.dropHold();
        this.current.set('idle');
      });
    });
    effect(() => {
      if (this.blocked()) {
        untracked(() => this.dropHold());
      }
    });
    let previous: ActionState;
    effect(() => {
      const state = this.current();
      if (previous && previous !== state) {
        untracked(() => this.changed(state));
      }
      previous = state;
    });
  }

  protected click(): void {
    if (!this.hold() && !this.confirm()) {
      this.execute();
    }
  }

  protected async execute(): Promise<void> {
    const run = this.run();
    // 按住或确认框打开期间，按钮可能已经被锁定
    if (!run || this.current() === 'busy' || this.blocked()) {
      return;
    }
    const key = this.key();
    clearTimeout(this._doneTimer);
    this.current.set('busy');
    let result: ActionResult = 'failed';
    try {
      result = await run();
    }
    finally {
      if (!this._destroyed && key === this.key()) {
        this.current.set(result === 'cancelled' ? 'idle' : result);
        if (result === 'done') {
          this._doneTimer = setTimeout(() => this.current.set('idle'), DONE_STAY_MS);
        }
      }
    }
  }

  // —— 按住确认：一段固定时长的动画，松手改成倒放，播到头才执行 ——

  protected press(event: Event): void {
    if (!this.hold() || this.blocked() || this.current() === 'busy') {
      return;
    }
    if (event instanceof KeyboardEvent) {
      event.preventDefault();
      if (event.repeat) {
        return;
      }
    }
    else if (event instanceof PointerEvent) {
      if (event.button !== 0) {
        return;
      }
      this._button().nativeElement.setPointerCapture(event.pointerId);
    }
    this._pressedAt = performance.now();
    this._zone.runOutsideAngular(() => {
      this._hold ??= this.startHold();
      this._hold.forEach(animation => animation.updatePlaybackRate(1));
    });
  }

  protected release(): void {
    if (!this._hold) {
      return;
    }
    if (performance.now() - this._pressedAt < TAP_MS) {
      this.tapped.set(true);
      clearTimeout(this._tapTimer);
      this._tapTimer = setTimeout(() => this.tapped.set(false), TAP_TIP_MS);
    }
    this._hold.forEach(animation => animation.updatePlaybackRate(RELEASE_RATE));
  }

  private startHold(): Animation[] {
    const fill = this._fill().nativeElement;
    const duration = parseFloat(getComputedStyle(fill).getPropertyValue('--app-dur-hold'));
    const timing: KeyframeAnimationOptions = { duration, fill: 'both' };
    // 底色向右推进，里面的反色文字反向移动同样距离，看起来文字不动、颜色随底色翻转
    const animations = [
      fill.animate([{ transform: 'translateX(-101%)' }, { transform: 'none' }], timing),
      fill.firstElementChild.animate([{ transform: 'translateX(101%)' }, { transform: 'none' }], timing)
    ];
    animations[0].onfinish = () => {
      const full = animations[0].playbackRate > 0;
      this.dropHold();
      if (full) {
        this._zone.run(() => this.execute());
      }
    };
    return animations;
  }

  private dropHold(): void {
    this._hold?.forEach(animation => animation.cancel());
    this._hold = null;
  }

  private changed(state: ActionState): void {
    const button: HTMLElement = this._button().nativeElement;
    const face = button.querySelector<HTMLElement>(`[data-face="${state}"]`);
    this._zone.runOutsideAngular(() => {
      this._motion.spring(face, { y: 0, opacity: 1 }, { from: { y: 9, opacity: 0 }, stiffness: 420, damping: 30 });
      if (state === 'done' && this.traceTo()) {
        this._motion.trace(button, this.traceTo(), 'var(--app-success)');
      }
      if (state === 'failed') {
        this._motion.spring(button, { x: 0 }, { from: { x: -7 }, stiffness: 900, damping: 20 });
      }
    });
  }
}
