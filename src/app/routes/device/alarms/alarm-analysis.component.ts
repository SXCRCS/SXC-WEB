import { ChangeDetectionStrategy, ChangeDetectorRef, Component, inject, OnDestroy, OnInit } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { TranslatePipe } from '@ngx-translate/core';
import { finalize, Subscription, timeout } from 'rxjs';
import { DialogService } from '@app/core/services/dialog.service';
import { webApis } from '@app/core/services/http.service';
import { I18nService } from '@app/core/services/i18n.service';
import { AnalysisReport, AnalysisSource, Period, percent, report, validDate } from './alarm-analysis.model';

@Component({
  selector: 'app-alarm-analysis',
  standalone: true,
  imports: [TranslatePipe],
  templateUrl: './alarm-analysis.component.html',
  styleUrls: ['./alarm-analysis.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class AlarmAnalysisComponent implements OnInit, OnDestroy {
  private http = inject(HttpClient);
  private change = inject(ChangeDetectorRef);
  private i18n = inject(I18nService);
  private dialogs = inject(DialogService);
  private request?: Subscription;
  readonly key = 'alarmAnalysis.';
  readonly sources: AnalysisSource[] = ['kernel','history'];
  readonly periods: Period[] = ['day','week','month','year'];
  readonly percent = percent;
  source: AnalysisSource = 'kernel';
  period: Period = 'day';
  date = '';
  today = '';
  loading = false;
  error = '';
  data?: AnalysisReport;
  cursor = 0;

  ngOnInit(): void { this.load(); }
  ngOnDestroy(): void { this.request?.unsubscribe(); }

  load(source = this.source, period = this.period, date = this.date): void {
    this.request?.unsubscribe();
    this.data = undefined;
    this.error = '';
    this.source = source;
    this.period = period;
    this.date = date;
    if (date && !validDate(date)) return this.failed('invalidDate');
    const query = date ? {source, period, date} : {source, period};
    this.loading = true;
    this.request = this.http.get<unknown>(webApis['default'] + '/api/kernel/alarm-analysis', {params:query})
      .pipe(timeout(12000), finalize(() => {
        this.loading = false;
        this.change.markForCheck();
      }))
      .subscribe({
        next: value => {
          try {
            const data = report(value, query);
            this.today = data.siteToday;
            this.data = data;
            this.cursor = data.trend.findIndex(b => b.key === data.peak.key);
          } catch { this.failed('invalid'); }
        },
        error: e => {
          const auth = [401,403,419,428].includes(e.status);
          if (auth) this.today = '';
          const timeout = e.name === 'TimeoutError' || [408,504].includes(e.status);
          const key = auth ? 'noAccess' : timeout ? 'timeout' : [404,405].includes(e.status) ? 'notEnabled'
            : source === 'history' && [409,422,501,503].includes(e.status) ? 'historyUnavailable' : 'failed';
          this.failed(key, [0,401,403,419,428,500,555].includes(e.status), e);
        }
      });
  }

  private failed(key: string, handled = false, e?: {status?:number, error?:{message?:string}}): void {
    const reason = typeof e?.error?.message === 'string' && [400,409,422,501,503].includes(e.status)
      ? e.error.message.trim().slice(0,180) : '';
    this.error = this.i18n.translate(this.key + key) + (reason ? ' · ' + reason : e?.status ? ' · HTTP ' + e.status : '');
    if (!handled) this.dialogs.actionAlert(this.error);
  }

  inspect(event: PointerEvent): void {
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
    if (this.data && rect.width > 0)
      this.cursor = Math.min(this.data.lastActive, Math.max(0,
        Math.round((event.clientX - rect.left) / rect.width * (this.data.trend.length-1))));
  }
  moveCursor(event: KeyboardEvent): void {
    if (!this.data || !['ArrowLeft','ArrowRight','Home','End'].includes(event.key)) return;
    event.preventDefault();
    const delta = event.key === 'ArrowLeft' ? -1 : 1;
    this.cursor = event.key === 'Home' ? 0 : event.key === 'End' ? this.data.lastActive :
      Math.min(this.data.lastActive, Math.max(0,this.cursor + delta));
  }
}
