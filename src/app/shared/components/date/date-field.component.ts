import { ChangeDetectionStrategy, Component, computed, input, model } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { NzDatePickerModule } from 'ng-zorro-antd/date-picker';
import { outside, toDate, toText } from './date-text';

/** 单个日期，值是 "2026-12-21" 这种文字，空为 '' */
@Component({
  selector: 'app-date-field',
  standalone: true,
  imports: [FormsModule, NzDatePickerModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <nz-date-picker
      [nzSize]="size() === 'sm' ? 'small' : 'default'"
      [nzAllowClear]="clearable()"
      [nzDisabled]="disabled()"
      [nzDisabledDate]="disabledDate()"
      [nzShowToday]="!max()"
      [attr.aria-label]="label() || null"
      [ngModel]="date()"
      (ngModelChange)="value.set(text($event))" />
  `,
  styles: [`
    :host { display: inline-flex; }
    nz-date-picker { width: 128px; }
  `]
})
export class DateFieldComponent {
  readonly value = model<string>('');
  readonly min = input('');
  readonly max = input('');
  readonly size = input<'sm' | 'md'>('sm');
  readonly label = input('');
  readonly disabled = input(false);
  readonly clearable = input(false);

  protected readonly date = computed(() => toDate(this.value()));
  protected readonly disabledDate = computed(() => outside(this.min(), this.max()));
  protected readonly text = toText;
}
