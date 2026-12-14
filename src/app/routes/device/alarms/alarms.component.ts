import { AlarmAnalysisComponent } from './alarm-analysis.component';
import { alarmMetrics, localAlarmTime } from './alarm-record-metrics';
import { AttentionLink } from '../attention/attention-link';
import { ChangeDetectionStrategy, DestroyRef, inject, ElementRef, Component, OnDestroy, OnInit } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { FormsModule } from '@angular/forms';
import { TranslatePipe } from '@ngx-translate/core';
import { Subscription, timeout, finalize } from 'rxjs';
import { webApis } from '@app/core/services/http.service';
import { I18nService } from '@app/core/services/i18n.service';
import { DialogService } from '@app/core/services/dialog.service';

type Source = 'kernel' | 'current' | 'history';
type Status = 'all' | 'open' | 'cleared';
interface Alarm {
  id: string | number;
  device?: string;
  siteId?: string;
  level?: string;
  kind?: string;
  code?: string | number;
  type?: string;
  message?: string;
  at: string;
  clearedAt?: string;
  routeId?: string;
  layer?: number;
  cellIdx?: number;
}
interface Batch { source: Source; truncated: boolean; items: Alarm[]; }
interface Row extends Alarm {
  start: string;
  end: string;
  point: string;
  knownPoint: boolean;
  duration: string;
  measured: boolean;
  label: string;
  search: string;
  status: Status;
}

const key = 'routes.device.alarms.';

@Component({
  selector: 'app-alarms',
  standalone: true,
  imports: [FormsModule, TranslatePipe, AlarmAnalysisComponent],
  changeDetection: ChangeDetectionStrategy.Eager,
  templateUrl: './alarms.component.html',
  styleUrls: ['./alarms.component.scss']
})
export class AlarmsComponent implements OnInit, OnDestroy {
  readonly links=inject(AttentionLink);
  private readonly destroy=inject(DestroyRef);
  private readonly el=inject(ElementRef<HTMLElement>);
  private target='';
  focusNote='';
  readonly key = key;
  analysis = false;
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

  constructor(private http: HttpClient, private i18n: I18nService, private dialogs: DialogService) {}

  ngOnInit(): void {
    this.language = this.i18n.onchange.subscribe(() => {
      this.rows = this.rows.map(item => this.format(item));
      this.filter();
    });
    if (!this.links.bind(['alarm'],this.destroy,t=>{
      this.request?.unsubscribe();
      this.analysis=false;this.source='current';this.target=t.id||'';this.rows=[];this.levels=[];this.updated='';this.truncated=false;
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

  refresh(): void {
    if (this.loading) return;
    this.loading = true;
    this.error = '';this.focusNote='';
    const source = this.source;
    // 使用与 HttpService 一致的 HttpClient 和拦截器，保留 Token、会话与权限弹窗。
    // 订阅取消会中止底层请求，快速切换来源时旧响应不能冲掉当前表格。
    this.request = this.http.get<Batch>(webApis['default'] + '/api/kernel/alarm-records', { params: { source } })
      .pipe(timeout(12000), finalize(() => this.loading = false))
      .subscribe({
        next: batch => {
          if (batch?.source !== source || !Array.isArray(batch.items) || typeof batch.truncated !== 'boolean' ||
              batch.items.some(x => x?.id == null || (x.at != null && typeof x.at !== 'string') ||
                  (x.clearedAt != null && typeof x.clearedAt !== 'string'))) {
            this.fail(this.i18n.translate(key + 'invalid'));
            return;
          }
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
  }

  private fail(text: string, handled = false): void {
    this.error = text;
    if (!handled) this.dialogs.actionAlert(text);
  }

  levelLabel(level: string): string {
    if (!['Info','Warning','Critical','Debug'].includes(level)) return level || '—';
    return this.i18n.translate(key + level);
  }

  private format(x: Alarm): Row {
    const kernel = this.source === 'kernel';
    const metrics = alarmMetrics(this.source, x, name => this.i18n.translate(key + name));
    let label = x.message || x.kind || '';
    if (!kernel) {
      const type = x.type?.replace(/^./, c => c.toLowerCase());
      const lookup = 'routes.device.types.' + type + '.error.' + x.code;
      const desc = type ? this.i18n.translate(lookup) : '';
      label = desc && desc !== lookup ? desc : this.i18n.translate(key + 'deviceError');
    }
    return { ...x, label, ...metrics, status: this.source !== 'current' && x.clearedAt ? 'cleared' : 'open',
      search: [x.device, x.id, x.code, x.kind, x.siteId, x.routeId, label, metrics.point].join(' ').toLowerCase() };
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
