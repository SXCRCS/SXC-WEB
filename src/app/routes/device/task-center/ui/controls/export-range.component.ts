import { ChangeDetectionStrategy, Component, EventEmitter, Input, Output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TranslatePipe } from '@ngx-translate/core';
import moment from 'moment';
import { SmartActionBtnComponent } from './smart-action-btn.component';

export interface ExportRangeEvent { key: string; from: string; to: string; }

/** 起止日期 + 一个或多个导出按钮；默认今天，含首尾最多 366 天。 */
@Component({
  selector: 'app-export-range',
  standalone: true,
  imports: [FormsModule, TranslatePipe, SmartActionBtnComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <span class="range" [class.bad]="!valid">
      <input type="date" [attr.aria-label]="key + 'from' | translate" [ngModel]="from()" (ngModelChange)="from.set($event)">
      <span>–</span>
      <input type="date" [attr.aria-label]="key + 'to' | translate" [ngModel]="to()" (ngModelChange)="to.set($event)">
    </span>
    @for (a of actions; track a.key) {
      <app-smart-action-btn
        [label]="a.label | translate"
        size="sm"
        [state]="busy === a.key ? 'loading' : 'idle'"
        [disabled]="!valid || !!busy"
        [tooltip]="valid ? '' : (key + 'rangeInvalid' | translate)"
        (clicked)="run.emit({ key: a.key, from: from(), to: to() })" />
    }
  `,
  styles: [`
    :host { display: inline-flex; align-items: center; gap: 8px; flex-wrap: wrap; }
    .range {
      display: inline-flex;
      align-items: center;
      border: 1px solid var(--app-border);
      border-radius: 6px;
      background: var(--app-bg-card);
      color: var(--app-text-2);
    }
    .range.bad { border-color: var(--app-error); }
    input { width: 118px; height: 25px; padding: 0 6px; border: 0; background: transparent; color: var(--app-text); font-size: 12px; }
    :host-context(.theme-dark) input { color-scheme: dark; }
  `]
})
export class ExportRangeComponent {
  @Input({ required: true }) actions: { key: string; label: string }[] = [];
  @Input() busy = '';
  @Output() run = new EventEmitter<ExportRangeEvent>();

  readonly key = 'routes.device.kernelFlow.history.';
  readonly from = signal(moment().format('YYYY-MM-DD'));
  readonly to = signal(moment().format('YYYY-MM-DD'));

  get valid(): boolean {
    const days = moment(this.to()).diff(moment(this.from()), 'days');
    return !!this.from() && !!this.to() && days >= 0 && days < 366;
  }
}
