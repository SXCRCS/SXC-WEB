import { AlarmAnalysisComponent } from './alarm-analysis.component';
import { localAlarmTime, AlarmSource as Source } from './alarm-record-metrics';
import { Alarm, AlarmBatch, alarmName, alarmSheet, formatAlarm, levelLabel, Row, Status, validBatch } from './alarm-row';
import { ChargeStatsComponent } from './charge-stats.component';
import { AttentionLink } from '../attention/attention-link';
import { ChangeDetectionStrategy, DestroyRef, inject, ElementRef, Component, OnDestroy, OnInit } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { FormsModule } from '@angular/forms';
import { TranslatePipe } from '@ngx-translate/core';
import { Subscription, timeout, finalize } from 'rxjs';
import { webApis } from '@app/core/services/http.service';
import { I18nService } from '@app/core/services/i18n.service';
import { ToastService } from '@app/core/services/toast.service';
import { ExportService } from '@app/core/services/export.service';
import { NzInputModule } from 'ng-zorro-antd/input';
import { NzSelectModule } from 'ng-zorro-antd/select';
import { NzSkeletonModule } from 'ng-zorro-antd/skeleton';
import { NzTooltipModule } from 'ng-zorro-antd/tooltip';
import { DateRangeComponent } from '@app/shared/components/date/date-range.component';
import { NzButtonModule } from 'ng-zorro-antd/button';
import { NzIconModule } from 'ng-zorro-antd/icon';
import { ActionButtonComponent, ActionResult } from '@app/shared/components/action-button/action-button.component';
import { SegmentComponent, SegmentItemDirective } from '@app/shared/components/segment/segment.component';
import { RollNumberComponent } from '@app/shared/components/roll-number/roll-number.component';
import { NzPaginationModule } from 'ng-zorro-antd/pagination';

const key = 'routes.device.alarms.';

@Component({
  selector: 'app-alarms',
  standalone: true,
  imports: [FormsModule, TranslatePipe, NzButtonModule, NzIconModule, NzInputModule, NzSelectModule, NzSkeletonModule, NzTooltipModule, DateRangeComponent, ActionButtonComponent, NzPaginationModule, SegmentComponent, SegmentItemDirective, RollNumberComponent, AlarmAnalysisComponent, ChargeStatsComponent],
  changeDetection: ChangeDetectionStrategy.Eager,
  templateUrl: './alarms.component.html',
  styleUrls: ['./alarms.page.scss']
})
export class AlarmsComponent implements OnInit, OnDestroy {
  readonly links=inject(AttentionLink);
  private readonly destroy=inject(DestroyRef);
  private readonly el=inject(ElementRef<HTMLElement>);
  private target='';
  focusNote='';
  readonly key = key;
  readonly views = ['records', 'analysis', 'charge'] as const;
  view: typeof this.views[number] = 'records';
  readonly sources: Source[] = ['kernel', 'current', 'history'];
  readonly statuses: Status[] = ['all', 'open', 'cleared'];
  readonly pageSize = 15;
  source: Source = 'kernel';
  status: Status = 'all';
  term = '';
  from = '';
  to = '';
  level = '';
  levels: string[] = [];
  loading = false;
  updated = '';
  error = '';
  truncated = false;
  page = 1;
  pages = 1;
  counts = { all: 0, open: 0, cleared: 0 };
  rows: Row[] = [];
  shown: Row[] = [];
  expanded: Row | null = null;
  private filtered: Row[] = [];
  private request?: Subscription;
  private language?: Subscription;

  constructor(private http: HttpClient, private i18n: I18nService, private toast: ToastService, private exporter: ExportService) {}

  private readonly t = (name: string, params?: {}) => this.i18n.translate(name, params);

  ngOnInit(): void {
    this.language = this.i18n.onchange.subscribe(() => {
      this.rows = this.rows.map(item => this.format(item));
      this.filter();
    });
    if (!this.links.bind(['alarm'],this.destroy,t=>{
      this.request?.unsubscribe();
      this.view='records';this.source='current';this.target=t.id||'';this.rows=[];this.levels=[];this.updated='';this.truncated=false;
      this.reset();this.refresh();
    })) this.refresh();
  }

  ngOnDestroy(): void {
    this.request?.unsubscribe();
    this.language?.unsubscribe();
  }

  choose(source: Source): void {
    if (source === this.source) return;
    this.request?.unsubscribe();
    this.target='';this.focusNote='';
    this.source = source;
    this.rows = [];
    this.levels = [];
    this.truncated = false;
    this.updated = '';
    this.reset();
    this.refresh();
  }

  refresh(): Promise<ActionResult> {
    if (this.loading) return Promise.resolve('cancelled');
    this.loading = true;
    this.error = '';this.focusNote='';
    const source = this.source;
    // 使用与 HttpService 一致的 HttpClient 和拦截器，保留 Token、会话与权限弹窗。
    // 订阅取消会中止底层请求，快速切换来源时旧响应不能冲掉当前表格。
    let result: ActionResult = 'cancelled';
    let done: (r: ActionResult) => void;
    const settled = new Promise<ActionResult>(resolve => done = resolve);
    this.request = this.http.get<AlarmBatch>(webApis['default'] + '/api/kernel/alarm-records', { params: { source } })
      .pipe(timeout(12000), finalize(() => { this.loading = false; done(result); }))
      .subscribe({
        next: batch => {
          if (!validBatch(batch, source)) {
            result = 'failed';
            this.fail(this.i18n.translate(key + 'invalid'));
            return;
          }
          result = 'done';
          this.rows = batch.items.map(x => this.format(x));
          this.truncated = batch.truncated;
          this.levels = [...new Set(this.rows.map(x => x.level).filter(Boolean))];
          if (!this.levels.includes(this.level)) this.level = '';
          this.updated = localAlarmTime(new Date());
          this.filter(this.page);
          if(this.target && this.source==='current') {
            const found=this.rows.filter(r=>String(r.id)===this.target && r.device===this.target);
            this.focusNote=found.length===1?'':'当前列表中已无该条明确报警，请核对最新快照。';
            this.target='';
            if(found.length===1) {
              const at=this.rows.indexOf(found[0]);
              this.show(Math.floor(at/this.pageSize)+1);
              this.expanded=found[0];
              requestAnimationFrame(()=> {
                const entry=(this.el.nativeElement as HTMLElement).querySelector<HTMLElement>('.entry[aria-expanded=true]');
                entry?.scrollIntoView({block:'center'});entry?.focus({preventScroll:true});
              });
            }
          }
        },
        error: e => {
          result = 'failed';
          const handled = [0, 401, 403, 419, 428, 500, 555].includes(e.status);
          if ([401, 403, 419, 428].includes(e.status)) {
            this.rows = [];
            this.updated = '';
            this.levels = [];
            this.truncated = false;
            this.reset();
          }
          const why = typeof e.error?.message === 'string' ? e.error.message.trim().slice(0, 250) : '';
          const timedOut = e.name === 'TimeoutError' || [408, 504].includes(e.status);
          const text = timedOut ? this.i18n.translate(key + 'timeout') :
            why || this.i18n.translate(key + 'failed') + (e.status ? ' · HTTP ' + e.status : '');
          this.fail(text, handled);
        }
      });
    return settled;
  }

  private fail(text: string, handled = false): void {
    this.error = text;
    if (!handled) this.toast.fail(text);
  }

  levelLabel(level: string): string {
    return levelLabel(level, this.t);
  }

  kindLabel(row: Row): string {
    return alarmName(row.code, undefined, this.t) || row.kind || '—';
  }

  private format(x: Alarm): Row {
    return formatAlarm(this.source, x, this.t);
  }

  /** 导出当前筛选后的全部行，不只是本页。 */
  export(): Promise<ActionResult> {
    const sheet = alarmSheet(this.filtered, this.t);
    return this.exporter.saveReport(this.t(key + 'title') + '_' + this.t(key + this.source), sheet.headers, sheet.rows, this.truncated);
  }

  reset(): void {
    this.term = this.level = this.from = this.to = '';
    this.status = 'all';
    this.filter();
  }

  get reversed(): boolean { return !!this.from && !!this.to && this.from > this.to; }

  filter(page = 1): void {
    const q = this.term.trim().toLowerCase();
    const matches = this.rows.filter(row => {
      const day = row.start.slice(0, 10);
      return (!this.level || row.level === this.level) && (!q || row.search.includes(q)) &&
        (!this.from || day >= this.from) && (!this.to || !!day && day <= this.to);
    });
    const open = matches.filter(row => row.status === 'open').length;
    this.counts = { all: matches.length, open, cleared: matches.length - open };
    this.filtered = matches.filter(x => this.status === 'all' || x.status === this.status);
    this.pages = Math.max(1, Math.ceil(this.filtered.length / this.pageSize));
    this.show(page);
  }

  show(page: number): void {
    this.expanded = null;
    this.page = Math.max(1, Math.min(this.pages, page));
    this.shown = this.filtered.slice((this.page - 1) * this.pageSize, this.page * this.pageSize);
  }
}
