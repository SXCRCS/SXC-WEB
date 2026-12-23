import { ChangeDetectionStrategy, ChangeDetectorRef, Component, inject, OnDestroy, OnInit } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { TranslatePipe } from '@ngx-translate/core';
import { finalize, Subscription, timeout } from 'rxjs';
import { ExportService } from '@app/core/services/export.service';
import { webApis } from '@app/core/services/http.service';
import { I18nService } from '@app/core/services/i18n.service';
import { localAlarmTime } from '../alarms/alarm-record-metrics';

interface EvasionRow {
  segment: number;
  from: string | null;
  to: string | null;
  evades: number;
  delaySeconds: number;
  holdSeconds: number;
  queueSeconds: number;
  headOn: number;
  noSpot: number;
  forward: number;
  backward: number;
  oneWay: boolean;
  advice: string | null;
  days: { date: string; seconds: number }[];
}

/** 避让热点：按路段看哪里最堵（evasion_stat），默认近 7 天。总耽误 = 停等 + 排队 + 退让耽误，默认总耽误多的在前；系统的软单向、预留货位建议也在这里（只看退让） */
@Component({
  selector: 'app-evasion-hotspot',
  standalone: true,
  imports: [TranslatePipe],
  templateUrl: './evasion-hotspot.component.html',
  styleUrls: ['../alarms/alarms.component.scss', '../alarms/alarm-analysis.component.scss', '../alarms/charge-stats.component.scss'],
  styles: `
    td.wrap { min-width: 240px; max-width: 460px; white-space: normal; overflow-wrap: anywhere; }
    .sort { padding: 0; border: 0; background: none; color: inherit; font: inherit; text-decoration: underline dotted; text-underline-offset: 3px; }
    .sort.on { color: var(--app-primary); }
    .bar { display: block; height: 4px; margin-top: 4px; border-radius: 2px; background: currentColor; opacity: .55; }
    .trend { display: inline-flex; align-items: flex-end; gap: 2px; height: 24px; }
    .trend i { width: 6px; min-height: 1px; border-radius: 0; background: currentColor; opacity: .55; }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class EvasionHotspotComponent implements OnInit, OnDestroy {
  private http = inject(HttpClient);
  private change = inject(ChangeDetectorRef);
  private i18n = inject(I18nService);
  private exporter = inject(ExportService);
  private request?: Subscription;
  readonly key = 'evasionHotspot.';
  readonly common = 'alarmAnalysis.';
  readonly columns = ['segment', 'lost', 'perDay', 'hold', 'queue', 'delay', 'evades', 'headOn', 'noSpot', 'traffic', 'oneWay', 'trend', 'advice'];
  readonly sortable = ['lost', 'hold', 'queue', 'delay', 'evades'];
  sort = 'lost';
  from = '';
  to = '';
  layer = '';
  all: EvasionRow[] = [];
  loading = false;
  error = '';

  ngOnInit(): void { this.recent(7); }
  ngOnDestroy(): void { this.request?.unsubscribe(); }

  get layers(): string[] { return [...new Set(this.all.map(x => this.layerOf(x)))].sort(); }
  get rows(): EvasionRow[] {
    return this.all.filter(x => !this.layer || this.layerOf(x) === this.layer).sort((a, b) => this.amount(b) - this.amount(a) || this.lost(b) - this.lost(a));
  }
  get total(): string { return this.time(this.rows.reduce((n, x) => n + this.lost(x), 0)); }
  private get max(): number { return Math.max(1, ...this.all.map(x => this.lost(x))); }
  private get dayCount(): number { return Math.round((Date.parse(this.to) - Date.parse(this.from)) / 86400000) + 1; }

  /** 近 n 天，含今天 */
  recent(days: number): void {
    const start = new Date();
    this.to = this.dayText(start);
    start.setDate(start.getDate() - days + 1);
    this.from = this.dayText(start);
    this.load();
  }

  load(): void {
    this.request?.unsubscribe();
    if (!this.from || !this.to || this.from > this.to) {
      this.error = this.key + 'badDate';
      return;
    }
    this.error = '';
    this.loading = true;
    this.request = this.http.get<EvasionRow[]>(webApis['default'] + '/api/kernel/evasion-stats', { params: { from: this.from, to: this.to } })
      .pipe(timeout(12000), finalize(() => {
        this.loading = false;
        this.change.markForCheck();
      }))
      .subscribe({
        next: data => {
          if (!Array.isArray(data)) {
            this.error = this.key + 'failed';
            return;
          }
          this.all = data;
          if (this.layer && !this.layers.includes(this.layer)) this.layer = '';
        },
        error: () => this.error = this.key + 'failed'
      });
  }

  /** 总耽误的秒数 */
  lost(x: EvasionRow): number { return x.delaySeconds + x.holdSeconds + x.queueSeconds; }
  /** 现在按哪一列排序，这一行的值 */
  private amount(x: EvasionRow): number {
    return { hold: x.holdSeconds, queue: x.queueSeconds, delay: x.delaySeconds, evades: x.evades }[this.sort] ?? this.lost(x);
  }

  /** 格码是 层-列-排，前两位是层 */
  private layerOf(x: EvasionRow): string { return x.from?.slice(0, 2) ?? ''; }
  segment(x: EvasionRow): string { return !x.from ? String(x.segment) : x.from === x.to ? x.from : `${x.from} ~ ${x.to}`; }
  perDay(x: EvasionRow): string { return this.time(this.lost(x) / this.dayCount); }
  traffic(x: EvasionRow): string { return x.forward + x.backward ? `→ ${x.forward}　← ${x.backward}` : ''; }
  share(x: EvasionRow): number { return this.lost(x) / this.max * 100; }

  /** 查询范围里每天的总耽误时间，没有记录的天补 0 */
  trend(x: EvasionRow): { title: string; height: number }[] {
    const byDay = new Map(x.days.map(d => [d.date.slice(0, 10), d]));
    const top = Math.max(1, ...x.days.map(d => d.seconds));
    return Array.from({ length: Math.min(this.dayCount, 31) }, (_, i) => {
      const at = new Date(`${this.to}T00:00:00`);
      at.setDate(at.getDate() - Math.min(this.dayCount, 31) + 1 + i);
      const date = this.dayText(at), seconds = byDay.get(date)?.seconds ?? 0;
      return { title: `${date} ${this.time(seconds)}`, height: seconds / top * 100 };
    });
  }

  /** 建议的代码翻译成文字：oneWay:起点>终点、stopped:起点>终点、reserve:格码 */
  advice(x: EvasionRow): string {
    return (x.advice ?? '').split(';').filter(Boolean).map(item => {
      const [code, value] = item.split(':');
      return this.i18n.translate(this.key + 'advices.' + code, { value: value?.replace('>', ' → ') });
    }).join(this.i18n.translate(this.key + 'join'));
  }

  time(seconds: number): string {
    const s = Math.round(seconds);
    return this.i18n.translate(this.key + (s < 60 ? 'seconds' : 'minutes'), { m: Math.floor(s / 60), s: s % 60 });
  }

  private dayText(d: Date): string { return localAlarmTime(d).slice(0, 10); }

  export(): Promise<void> {
    const columns = this.columns.filter(c => c !== 'trend');
    const cells = (x: EvasionRow) => [this.segment(x), ...[this.lost(x), this.lost(x) / this.dayCount, x.holdSeconds, x.queueSeconds, x.delaySeconds].map(Math.round), x.evades, x.headOn, x.noSpot,
      this.traffic(x), x.oneWay ? this.i18n.translate(this.key + 'on') : '', this.advice(x)];
    const title = (c: string) => this.i18n.translate(this.key + c) + (['lost', 'perDay', 'hold', 'queue', 'delay'].includes(c) ? ` (${this.i18n.translate(this.key + 'unit')})` : '');
    return Promise.resolve(this.exporter.save([this.i18n.translate(this.key + 'title'), this.from, this.to].join('_'), columns.map(title), this.rows.map(cells), false));
  }
}
