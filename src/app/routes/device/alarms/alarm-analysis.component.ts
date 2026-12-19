import { ChangeDetectionStrategy, ChangeDetectorRef, Component, inject, OnDestroy, OnInit } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { TranslatePipe } from '@ngx-translate/core';
import { finalize, Subscription, timeout } from 'rxjs';
import { DialogService } from '@app/core/services/dialog.service';
import { webApis } from '@app/core/services/http.service';
import { I18nService } from '@app/core/services/i18n.service';
import { ExportService } from '@app/core/services/export.service';
import { AnalysisReport, AnalysisSource, Period, percent, periods, report, validDate } from './alarm-analysis.model';
import { AlarmBatch, alarmName, alarmSheet, formatAlarm, validBatch } from './alarm-row';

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
  private exporter = inject(ExportService);
  private request?: Subscription;
  private exportRequest?: Subscription;
  readonly key = 'alarmAnalysis.';
  readonly sources: AnalysisSource[] = ['kernel','history'];
  readonly periods = periods;
  readonly percent = percent;
  source: AnalysisSource = 'kernel';
  period: Period = 'day';
  date = '';
  device = '';
  today = '';
  loading = false;
  error = '';
  data?: AnalysisReport;
  cursor = 0;
  hour = 0;
  exporting = false;

  ngOnInit(): void { this.load(); }
  ngOnDestroy(): void { this.request?.unsubscribe(); this.exportRequest?.unsubscribe(); }

  load(source = this.source, period = this.period, date = this.date, device = this.device): void {
    this.request?.unsubscribe();
    this.data = undefined;
    this.error = '';
    this.source = source;
    this.period = period;
    this.date = date;
    this.device = device = device.trim();
    if (date && !validDate(date)) return this.failed('invalidDate');
    const query = {source, period, ...(date && {date}), ...(device && {device})};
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
            this.hour = data.peakHour;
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

  private readonly t = (name: string, params?: {}) => this.i18n.translate(name, params);

  /** 内核码是多语言键；设备历史码形如 Conveyor:52。没有收录的显示原码。 */
  codeLabel(code: string): string {
    const at = this.source === 'history' ? code.indexOf(':') : -1;
    const name = at < 0 ? alarmName(code, undefined, this.t) : alarmName(code.slice(at + 1), code.slice(0, at), this.t);
    return name ? at < 0 ? name : name + ' (' + code + ')' : code;
  }

  hourText(hour: number): string {
    const pad = (n: number) => String(n).padStart(2, '0') + ':00';
    return pad(hour) + '–' + pad(hour + 1);
  }

  /** 按页面上正在显示的范围导出明细，不受之后改动的筛选影响。 */
  export(): void {
    const r = this.data;
    if (!r || this.exporting) return;
    this.exporting = true;
    this.exportRequest = this.http.get<AlarmBatch>(webApis['default'] + '/api/kernel/alarm-export', {
      params: {source: r.source, period: r.period, date: r.date, ...(r.device && {device: r.device})}
    }).pipe(timeout(60000), finalize(() => { this.exporting = false; this.change.markForCheck(); }))
      .subscribe({
        next: batch => {
          if (!validBatch(batch, r.source)) return this.dialogs.actionAlert(this.t('routes.device.alarms.invalid'));
          const sheet = alarmSheet(batch.items.map(x => formatAlarm(r.source, x, this.t)), this.t);
          const name = [this.t('routes.device.alarms.title'), this.t(this.key + r.source), r.from, r.last, r.device].filter(Boolean).join('_');
          void this.exporter.save(name, sheet.headers, sheet.rows, batch.truncated);
        },
        error: e => this.exporter.fail(e)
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
