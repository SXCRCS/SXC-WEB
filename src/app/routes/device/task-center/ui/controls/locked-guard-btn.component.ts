import { ChangeDetectionStrategy, Component, EventEmitter, Input, Output } from '@angular/core';
import { NzIconModule } from 'ng-zorro-antd/icon';
import { NzTooltipModule } from 'ng-zorro-antd/tooltip';

@Component({
  selector: 'app-locked-guard-btn',
  standalone: true,
  imports: [NzIconModule, NzTooltipModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <button
      type="button"
      class="guard-btn"
      [class.is-locked]="locked"
      [disabled]="locked || loading"
      nz-tooltip
      [nzTooltipTitle]="locked ? reason : ''"
      (click)="!locked && !loading && clicked.emit()">
      <i nz-icon [nzType]="loading ? 'loading' : locked ? 'lock' : icon" nzTheme="outline"></i>
      <span>{{ label }}</span>
    </button>
  `,
  styles: [`
    :host { display: inline-flex; }
    .guard-btn {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      height: 30px;
      padding: 0 11px;
      border-radius: var(--app-radius, 6px);
      border: 1px solid var(--app-border);
      background: var(--app-bg-card);
      color: var(--app-text-2);
      font-size: 12px;
      font-weight: 500;
      cursor: pointer;
      white-space: nowrap;
      transition: transform .12s ease, border-color .15s ease, color .15s ease, background-color .15s ease;
    }
    .guard-btn:hover:not(:disabled) {
      border-color: var(--app-primary);
      color: var(--app-primary);
      background: var(--app-primary-bg);
    }
    .guard-btn:active:not(:disabled) { transform: scale(.96); }
    .guard-btn.is-locked,
    .guard-btn:disabled {
      opacity: .55;
      background: var(--app-bg);
      color: var(--app-text-3);
      border-style: dashed;
      cursor: not-allowed;
    }
  `]
})
export class LockedGuardBtnComponent {
  @Input() label = '';
  @Input() icon = 'stop';
  @Input() locked = false;
  @Input() loading = false;
  @Input() reason = '当前状态不可执行此操作';
  @Output() clicked = new EventEmitter<void>();
}
