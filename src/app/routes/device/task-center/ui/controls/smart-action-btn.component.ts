import { ChangeDetectionStrategy, Component, EventEmitter, Input, Output } from '@angular/core';
import { NzIconModule } from 'ng-zorro-antd/icon';
import { NzTooltipModule } from 'ng-zorro-antd/tooltip';

@Component({
  selector: 'app-smart-action-btn',
  standalone: true,
  imports: [NzIconModule, NzTooltipModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <button
      type="button"
      class="smart-btn"
      [class]="'smart-btn tone-' + tone + ' size-' + size + (state === 'done' ? ' is-done' : '')"
      [disabled]="disabled || state === 'loading'"
      nz-tooltip
      [nzTooltipTitle]="tooltip || null"
      (click)="clicked.emit($event)">
      @if (state === 'loading') {
        <i nz-icon nzType="loading" nzTheme="outline" class="spin"></i>
      } @else if (state === 'done') {
        <i nz-icon nzType="check-circle" nzTheme="fill"></i>
      } @else if (icon) {
        <i nz-icon [nzType]="icon" nzTheme="outline"></i>
      }
      <span>{{ state === 'done' ? doneLabel : state === 'loading' && loadingLabel ? loadingLabel : label }}</span>
    </button>
  `,
  styles: [`
    :host { display: inline-flex; }
    .smart-btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 5px;
      border: 1px solid var(--app-border);
      background: var(--app-bg-card);
      color: var(--app-text);
      box-shadow: var(--app-shadow);
      font-weight: 600;
      cursor: pointer;
      white-space: nowrap;
      transition: transform .12s cubic-bezier(.22, 1, .36, 1), background-color .18s, border-color .18s, color .18s, box-shadow .18s;
    }
    .smart-btn.size-md { height: 32px; padding: 0 12px; font-size: 12.5px; border-radius: 7px; }
    .smart-btn.size-sm { height: 27px; padding: 0 10px; font-size: 12px; border-radius: 6px; }
    .smart-btn:hover:not(:disabled) { border-color: var(--app-primary); color: var(--app-primary); }
    .smart-btn:active:not(:disabled) { transform: scale(.96); }
    .smart-btn:disabled { cursor: not-allowed; }
    .smart-btn:disabled:not(.is-done) { opacity: .72; }
    .smart-btn.tone-primary {
      background: var(--app-primary);
      border-color: var(--app-primary);
      color: #fff;
      box-shadow: 0 2px 6px color-mix(in srgb, var(--app-primary) 28%, transparent);
    }
    .smart-btn.tone-primary:hover:not(:disabled) { background: var(--app-primary-hover); border-color: var(--app-primary-hover); color: #fff; }
    .smart-btn.tone-subtle { background: transparent; border-color: transparent; box-shadow: none; color: var(--app-text-2); }
    .smart-btn.tone-subtle:hover:not(:disabled) { background: var(--app-bg-hover); color: var(--app-primary); }
    .smart-btn.tone-danger {
      background: var(--app-error-bg);
      border-color: color-mix(in srgb, var(--app-error) 38%, transparent);
      color: var(--app-error);
      box-shadow: none;
    }
    .smart-btn.tone-danger:hover:not(:disabled) { background: var(--app-error); border-color: var(--app-error); color: #fff; }
    .smart-btn.tone-warn {
      background: var(--app-warning-bg);
      border-color: color-mix(in srgb, var(--app-orange, #fa8c16) 38%, transparent);
      color: var(--app-orange, #fa8c16);
      box-shadow: none;
    }
    .smart-btn.tone-warn:hover:not(:disabled) { background: var(--app-orange, #fa8c16); border-color: var(--app-orange, #fa8c16); color: #fff; }
    .smart-btn.is-done, .smart-btn.is-done:hover {
      background: var(--app-success);
      border-color: var(--app-success);
      color: #fff;
    }
  `]
})
export class SmartActionBtnComponent {
  @Input() label = '';
  @Input() loadingLabel = '';
  @Input() doneLabel = '已生效';
  @Input() icon = '';
  @Input() tooltip = '';
  @Input() tone: 'primary' | 'default' | 'subtle' | 'danger' | 'warn' = 'default';
  @Input() size: 'sm' | 'md' = 'md';
  @Input() state: 'idle' | 'loading' | 'done' = 'idle';
  @Input() disabled = false;
  @Output() clicked = new EventEmitter<MouseEvent>();
}
