import { ChangeDetectionStrategy, Component, Input, signal } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import moment from 'moment';
import { ActionButtonComponent, ActionResult } from '@app/shared/components/action-button/action-button.component';
import { DateRangeComponent } from '@app/shared/components/date/date-range.component';

export interface ExportRangeEvent { key: string; from: string; to: string; }

/** 起止日期 + 一个或多个导出按钮；默认今天，含首尾最多 366 天。 */
@Component({
  selector: 'app-export-range',
  standalone: true,
  imports: [TranslatePipe, ActionButtonComponent, DateRangeComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-date-range
      [from]="from()"
      [to]="to()"
      [invalid]="!valid"
      [label]="(key + 'from' | translate) + ' – ' + (key + 'to' | translate)"
      (rangeChange)="from.set($event.from); to.set($event.to)" />
    @for (a of actions; track a.key) {
      <app-action-button
        [label]="a.label | translate"
        size="sm"
        [disabled]="!valid"
        [hint]="valid ? '' : (key + 'rangeInvalid' | translate)"
        [run]="() => run({ key: a.key, from: from(), to: to() })" />
    }
  `,
  styles: [`
    :host { display: inline-flex; align-items: center; gap: 8px; flex-wrap: wrap; }
  `]
})
export class ExportRangeComponent {
  @Input({ required: true }) actions: { key: string; label: string }[] = [];
  @Input({ required: true }) run: (range: ExportRangeEvent) => Promise<ActionResult>;

  readonly key = 'routes.device.kernelFlow.history.';
  readonly from = signal(moment().format('YYYY-MM-DD'));
  readonly to = signal(moment().format('YYYY-MM-DD'));

  get valid(): boolean {
    const days = moment(this.to()).diff(moment(this.from()), 'days');
    return !!this.from() && !!this.to() && days >= 0 && days < 366;
  }
}
