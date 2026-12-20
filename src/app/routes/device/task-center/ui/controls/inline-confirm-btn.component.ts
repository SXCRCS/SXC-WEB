import { ChangeDetectionStrategy, ChangeDetectorRef, Component, DestroyRef, EventEmitter, Input, Output, inject, signal } from '@angular/core';
import { NzIconModule } from 'ng-zorro-antd/icon';

/** Two-step inline danger confirmation button (auto-cancels after 4 seconds, longer for long prompts). */
@Component({
  selector: 'app-inline-confirm-btn',
  standalone: true,
  imports: [NzIconModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (!armed()) {
      <button
        type="button"
        [class]="'inline-trigger tone-' + tone + (size === 'sm' ? ' size-sm' : '')"
        [disabled]="disabled || loading"
        (click)="arm($event)">
        @if (loading) {
          <i nz-icon nzType="loading" nzTheme="outline"></i>
        } @else if (icon) {
          <i nz-icon [nzType]="icon" nzTheme="outline"></i>
        }
        <span>{{ label }}</span>
      </button>
    } @else {
      <span class="confirm-bar" [class.tone-primary]="tone === 'primary'" (click)="$event.stopPropagation()">
        <span class="prompt">{{ confirmText }}</span>
        <button type="button" class="ok-btn" [disabled]="loading" (click)="confirm($event)">
          {{ loading ? '执行中' : '确认' }}
        </button>
        <button type="button" class="cancel-btn" [disabled]="loading" (click)="disarm($event)">取消</button>
      </span>
    }
  `,
  styles: [`
    :host { display: inline-flex; align-items: center; }
    .inline-trigger {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      height: 32px;
      padding: 0 12px;
      border-radius: 7px;
      border: 1px solid var(--app-border);
      background: var(--app-bg-card);
      color: var(--app-text);
      box-shadow: var(--app-shadow);
      font-size: 12.5px;
      font-weight: 600;
      cursor: pointer;
      white-space: nowrap;
      transition: transform .12s cubic-bezier(.22, 1, .36, 1), background-color .18s, border-color .18s, color .18s;
    }
    .inline-trigger.size-sm { height: 27px; padding: 0 10px; font-size: 12px; border-radius: 6px; }
    .inline-trigger:hover:not(:disabled) { color: var(--app-primary); border-color: var(--app-primary); }
    .inline-trigger.tone-primary {
      background: var(--app-primary-bg);
      border-color: var(--app-primary-border);
      color: var(--app-primary);
      box-shadow: none;
    }
    .inline-trigger.tone-primary:hover:not(:disabled) {
      background: var(--app-primary);
      border-color: var(--app-primary);
      color: #fff;
    }
    .inline-trigger.tone-danger {
      background: var(--app-error-bg);
      border-color: color-mix(in srgb, var(--app-error) 38%, transparent);
      color: var(--app-error);
      box-shadow: none;
    }
    .inline-trigger.tone-danger:hover:not(:disabled) { background: var(--app-error); border-color: var(--app-error); color: #fff; }
    .inline-trigger:active:not(:disabled) { transform: scale(.96); }
    .inline-trigger:disabled { opacity: .6; cursor: not-allowed; }
    .confirm-bar {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      padding: 2px 4px 2px 9px;
      border-radius: 8px;
      background: var(--app-error-bg);
      border: 1px solid color-mix(in srgb, var(--app-error) 36%, transparent);
      animation: inline-pop .16s cubic-bezier(.22, 1, .36, 1);
    }
    .confirm-bar.tone-primary {
      background: var(--app-primary-bg);
      border-color: var(--app-primary-border);
    }
    .prompt { font-size: 11.5px; font-weight: 700; color: var(--app-error); }
    .confirm-bar.tone-primary .prompt { color: var(--app-primary); }
    .ok-btn, .cancel-btn {
      height: 22px;
      padding: 0 8px;
      border-radius: 6px;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
      white-space: nowrap;
      transition: transform .12s cubic-bezier(.22, 1, .36, 1), background-color .18s, color .18s;
    }
    .ok-btn:active:not(:disabled), .cancel-btn:active:not(:disabled) { transform: scale(.96); }
    .ok-btn {
      background: var(--app-error-bg);
      border: 1px solid color-mix(in srgb, var(--app-error) 38%, transparent);
      color: var(--app-error);
    }
    .ok-btn:hover:not(:disabled) { background: var(--app-error); color: #fff; }
    .confirm-bar.tone-primary .ok-btn {
      background: var(--app-primary);
      border-color: var(--app-primary);
      color: #fff;
    }
    .confirm-bar.tone-primary .ok-btn:hover:not(:disabled) {
      background: var(--app-primary-hover);
      border-color: var(--app-primary-hover);
      color: #fff;
    }
    .cancel-btn { background: var(--app-bg-card); border: 1px solid var(--app-border); color: var(--app-text); }
    .cancel-btn:hover:not(:disabled) { border-color: var(--app-primary); color: var(--app-primary); }
    @keyframes inline-pop {
      from { opacity: 0; transform: scale(.94); }
      to { opacity: 1; transform: scale(1); }
    }
  `]
})
export class InlineConfirmBtnComponent {
  private readonly destroyRef = inject(DestroyRef);
  private readonly cdr = inject(ChangeDetectorRef);
  private timer: ReturnType<typeof setTimeout> | null = null;

  @Input() label = '';
  @Input() confirmText = '确认执行？';
  @Input() icon = '';
  @Input() tone: 'danger' | 'primary' | 'default' = 'danger';
  @Input() size: 'sm' | 'md' = 'md';
  @Input() disabled = false;
  @Input() loading = false;
  @Output() confirmed = new EventEmitter<void>();

  readonly armed = signal(false);

  constructor() {
    this.destroyRef.onDestroy(() => {
      if (this.timer) clearTimeout(this.timer);
    });
  }

  arm(e: MouseEvent): void {
    e.stopPropagation();
    if (this.disabled || this.loading) return;
    this.armed.set(true);
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.armed.set(false);
      this.cdr.markForCheck();
    }, Math.max(4000, this.confirmText.length * 250));
  }

  confirm(e: MouseEvent): void {
    e.stopPropagation();
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.armed.set(false);
    this.confirmed.emit();
  }

  disarm(e: MouseEvent): void {
    e.stopPropagation();
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.armed.set(false);
  }
}
