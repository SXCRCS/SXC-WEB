import { ChangeDetectionStrategy, ChangeDetectorRef, Component, inject, OnDestroy, OnInit } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { TranslatePipe } from '@ngx-translate/core';
import { finalize, Subscription, timeout } from 'rxjs';
import { NzSkeletonModule } from 'ng-zorro-antd/skeleton';
import { DateFieldComponent } from '@app/shared/components/date/date-field.component';
import { NzButtonModule } from 'ng-zorro-antd/button';
import { NzIconModule } from 'ng-zorro-antd/icon';
import { ActionButtonComponent, ActionResult } from '@app/shared/components/action-button/action-button.component';
import { SegmentComponent, SegmentItemDirective } from '@app/shared/components/segment/segment.component';
import { ExportService } from '@app/core/services/export.service';
import { webApis } from '@app/core/services/http.service';
import { I18nService } from '@app/core/services/i18n.service';
import { neighbours, Period, periods, validDate } from './alarm-analysis.model';

interface VehicleCharge {
  rmsId: number;
  charges: number;
  fullCharges: number;
  minutes: number;
  lastChargeAt: string | null;
  lastFullAt: string | null;
  battery: number | null;
  charging: boolean;
}
interface ChargeItem {
  jobId: string;
  rmsId: number;
  chargerCode: string | null;
  startAt: string | null;
  endAt: string | null;
  startSoc: number | null;
  endSoc: number | null;
  /** Finished 充完 / Interrupted 中途结束 / Charging 还在充 */
  result: string;
}
interface ChargeStats {
  period: Period;
  siteId: string;
  siteToday: string;
  from: string;
  until: string;
  vehicles: VehicleCharge[];
  items: ChargeItem[];
  truncated: boolean;
}

/** 充电统计：各车充电次数、满充次数与最近充电记录，周期口径与报警分析一致。 */
@Component({
  selector: 'app-charge-stats',
  standalone: true,
  imports: [TranslatePipe, NzButtonModule, NzIconModule, NzSkeletonModule, DateFieldComponent, ActionButtonComponent, SegmentComponent, SegmentItemDirective],
  templateUrl: './charge-stats.component.html',
  styleUrls: ['./alarm-analysis.page.scss', './charge-stats.page.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class ChargeStatsComponent implements OnInit, OnDestroy {
  private http = inject(HttpClient);
  private change = inject(ChangeDetectorRef);
  private i18n = inject(I18nService);
  private exporter = inject(ExportService);
  private request?: Subscription;
  readonly key = 'chargeStats.';
  readonly common = 'alarmAnalysis.';
  readonly periods = periods;
  readonly vehicleColumns = ['vehicle', 'battery', 'charges', 'fullCharges', 'duration', 'lastCharge', 'lastFull'];
  readonly itemColumns = ['vehicle', 'charger', 'startAt', 'endAt', 'startSoc', 'endSoc', 'result'];
  period: Period = 'last7';
  date = '';
  today = '';
  loading = false;
  error = '';
  data?: ChargeStats & ReturnType<typeof neighbours>;

  ngOnInit(): void { this.load(); }
  ngOnDestroy(): void { this.request?.unsubscribe(); }

  load(period = this.period, date = this.date): Promise<ActionResult> {
    this.request?.unsubscribe();
    this.period = period;
    this.date = date;
    this.data = undefined;
    this.error = '';
    if (date && !validDate(date)) {
      this.error = this.common + 'invalidDate';
      return Promise.resolve('failed');
    }
    this.loading = true;
    let result: ActionResult = 'cancelled';
    let done: (r: ActionResult) => void;
    const settled = new Promise<ActionResult>(resolve => done = resolve);
    this.request = this.http.get<ChargeStats>(webApis['default'] + '/api/kernel/charge-stats', {params: {period, ...(date && {date})}})
      .pipe(timeout(12000), finalize(() => {
        this.loading = false;
        this.change.markForCheck();
        done(result);
      }))
      .subscribe({
        next: data => {
          if (data?.period !== period || ![data.from, data.until, data.siteToday].every(validDate) ||
              !Array.isArray(data.vehicles) || !Array.isArray(data.items)) {
            this.error = this.key + 'invalid';
            result = 'failed';
            return;
          }
          result = 'done';
          this.today = data.siteToday;
          this.data = {...data, ...neighbours(period, data.from, data.until, data.siteToday)};
        },
        error: () => {
          result = 'failed';
          this.error = this.key + 'failed';
        }
      });
    return settled;
  }

  time(value: string | null): string { return value ? value.replace('T', ' ') : ''; }
  soc(value: number | null): string { return value == null ? '' : value + '%'; }
  span(minutes: number): string {
    const total = Math.round(minutes || 0);
    return Math.floor(total / 60) + 'h ' + String(total % 60).padStart(2, '0') + 'm';
  }

  private vehicleCells(v: VehicleCharge): unknown[] {
    return [v.rmsId, this.soc(v.battery), v.charges, v.fullCharges, this.span(v.minutes), this.time(v.lastChargeAt), this.time(v.lastFullAt)];
  }
  itemCells(x: ChargeItem): unknown[] {
    return [x.rmsId, x.chargerCode, this.time(x.startAt), this.time(x.endAt), this.soc(x.startSoc), this.soc(x.endSoc),
      this.i18n.translate(this.key + 'result' + x.result)];
  }

  export(kind: 'vehicles' | 'items'): Promise<ActionResult> {
    const r = this.data;
    const summary = kind === 'vehicles';
    const columns = summary ? this.vehicleColumns : this.itemColumns;
    const name = [this.i18n.translate(this.key + kind), r.from, r.last].join('_');
    return this.exporter.saveReport(name, columns.map(c => this.i18n.translate(this.key + c)),
      summary ? r.vehicles.map(v => this.vehicleCells(v)) : r.items.map(x => this.itemCells(x)), !summary && r.truncated);
  }
}
