import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { NzDatePickerModule } from 'ng-zorro-antd/date-picker';
import { outside, toDate, toText } from './date-text';

export interface DateRange { from: string; to: string; }

/** 起止日期，值是 "2026-12-21" 这种文字；两端都选定后才通知一次，清空时两端都是 '' */
@Component({
  selector: 'app-date-range',
  standalone: true,
  imports: [FormsModule, NzDatePickerModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <nz-range-picker
      [nzSize]="size() === 'sm' ? 'small' : 'default'"
      [nzAllowClear]="clearable()"
      [nzDisabled]="disabled()"
      [nzDisabledDate]="disabledDate()"
      [nzStatus]="invalid() ? 'error' : ''"
      [attr.aria-label]="label() || null"
      [ngModel]="dates()"
      (ngModelChange)="change($event)" />
  `,
  styles: [`
    :host { display: inline-flex; max-width: 100%; }
    nz-range-picker { width: 232px; max-width: 100%; }
  `]
})
export class DateRangeComponent {
  readonly from = input<string | null>('');
  readonly to = input<string | null>('');
  readonly min = input('');
  readonly max = input('');
  readonly size = input<'sm' | 'md'>('sm');
  readonly label = input('');
  readonly disabled = input(false);
  readonly clearable = input(false);
  readonly invalid = input(false);
  readonly rangeChange = output<DateRange>();

  protected readonly dates = computed(() => {
    const range = [toDate(this.from()), toDate(this.to())];
    return range.some(Boolean) ? range : [];
  });
  protected readonly disabledDate = computed(() => outside(this.min(), this.max()));

  protected change(dates: Date[]): void {
    const [from, to] = [toText(dates?.[0]), toText(dates?.[1])];
    if (!!from === !!to) {
      this.rangeChange.emit({ from, to });
    }
  }
}
