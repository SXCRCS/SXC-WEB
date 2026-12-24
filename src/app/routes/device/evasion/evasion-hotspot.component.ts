import { ChangeDetectionStrategy, ChangeDetectorRef, Component, inject, OnDestroy, OnInit } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { FormsModule } from '@angular/forms';
import { TranslatePipe } from '@ngx-translate/core';
import { finalize, Subscription, timeout } from 'rxjs';
import { NzButtonModule } from 'ng-zorro-antd/button';
import { NzIconModule } from 'ng-zorro-antd/icon';
import { NzInputModule } from 'ng-zorro-antd/input';
import { NzSelectModule } from 'ng-zorro-antd/select';
import { NzSkeletonModule } from 'ng-zorro-antd/skeleton';
import { NzTooltipModule } from 'ng-zorro-antd/tooltip';
import { ActionButtonComponent, ActionResult } from '@app/shared/components/action-button/action-button.component';
import { RollNumberComponent } from '@app/shared/components/roll-number/roll-number.component';
import { DateRange, DateRangeComponent } from '@app/shared/components/date/date-range.component';
import { SegmentComponent, SegmentItemDirective } from '@app/shared/components/segment/segment.component';
import { FlowRowsDirective } from '@app/shared/directives/flow-rows.directive';
import { ExportService } from '@app/core/services/export.service';
import { webApis } from '@app/core/services/http.service';
import { I18nService } from '@app/core/services/i18n.service';
import { localAlarmTime } from '../alarms/alarm-record-metrics';
import {
  buildDailySeries,
  buildEvasionSummary,
  buildHotspotRanks,
  buildLayerSummaries,
  buildRowSparkline,
  computeDayCount,
  DailyTrendBucket,
  DailyTrendSeries,
  EvasionPreset,
  EvasionRow,
  EvasionSortKey,
  EvasionSummaryStats,
  extractLayer,
  formatPct,
  formatSegment,
  HotspotRankItem,
  LayerSummaryItem,
  parseAdviceItems,
  ParsedAdviceItem,
  rowKey,
  RowSparkPoint
} from './evasion-hotspot.metrics';

interface RowViewModel {
  key: string;
  row: EvasionRow;
  rank: number;
  layer: string;
  segmentLabel: string;
  delayText: string;
  perDayText: string;
  sharePct: number;
  shareText: string;
  barWidthPct: number;
  trafficTotal: number;
  forwardPct: number;
  adviceItems: ParsedAdviceItem[];
  hasStopped: boolean;
  sparkline: RowSparkPoint[];
}

interface FilterChip {
  id: 'keyword' | 'layer' | 'oneWay' | 'advice' | 'segment';
  label: string;
}

/** 避让热点：KPI 概览 + 每日趋势图 + 热点路段/楼层排行联动 + 多条件筛选 + 可排序/展开明细表 */
@Component({
  selector: 'app-evasion-hotspot',
  standalone: true,
  imports: [TranslatePipe, FormsModule, NzButtonModule, NzIconModule, NzInputModule, NzSelectModule, NzSkeletonModule, NzTooltipModule, ActionButtonComponent, RollNumberComponent, DateRangeComponent, SegmentComponent, SegmentItemDirective, FlowRowsDirective],
  templateUrl: './evasion-hotspot.component.html',
  styleUrls: ['./evasion-hotspot.component.scss'],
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
  readonly presets: EvasionPreset[] = [7, 14, 30];
  showAnalytics = true;
  readonly columns = ['segment', 'lost', 'perDay', 'hold', 'queue', 'delay', 'evades', 'headOn', 'noSpot', 'traffic', 'oneWay', 'trend', 'advice'];
  readonly sortableColumns = new Set<EvasionSortKey>(['lost', 'perDay', 'hold', 'queue', 'delay', 'evades', 'headOn', 'noSpot', 'traffic', 'oneWay']);

  from = '';
  to = '';
  activePreset: EvasionPreset | '' = 7;

  keyword = '';
  layer = '';
  oneWayFilter: '' | 'on' | 'off' = '';
  adviceFilter: '' | 'any' | 'none' | 'oneWay' | 'stopped' | 'reserve' = '';
  pickedSegmentKey = '';

  sortKey: EvasionSortKey = 'lost';
  sortDir: 'desc' | 'asc' = 'desc';

  hasDailyEvades = false;
  trendMetric: 'delay' | 'evades' = 'delay';
  activeDayIndex = 0;
  rankTab: 'segments' | 'layers' = 'segments';
  expandedKey = '';

  all: EvasionRow[] = [];
  layers: string[] = [];
  displayRows: RowViewModel[] = [];
  allSummary: EvasionSummaryStats = buildEvasionSummary([], 1);
  filteredSummary: EvasionSummaryStats = buildEvasionSummary([], 1);
  dailySeries: DailyTrendSeries = { buckets: [], maxDelay: 0, maxEvades: 0, truncated: false };
  hotspotRanks: HotspotRankItem[] = [];
  layerSummaries: LayerSummaryItem[] = [];
  activeChips: FilterChip[] = [];
  dayCount = 1;

  loading = false;
  error = '';

  ngOnInit(): void {
    this.applyPreset(7);
  }

  ngOnDestroy(): void {
    this.request?.unsubscribe();
  }

  get activeDay(): DailyTrendBucket | null {
    const list = this.dailySeries.buckets;
    if (!list.length) return null;
    const idx = Math.max(0, Math.min(this.activeDayIndex, list.length - 1));
    return list[idx];
  }

  get trendMaxLabel(): string {
    if (this.trendMetric === 'delay') {
      return this.time(this.dailySeries.maxDelay);
    }
    return String(this.dailySeries.maxEvades);
  }

  get trendMidLabel(): string {
    if (this.trendMetric === 'delay') {
      return this.time(this.dailySeries.maxDelay / 2);
    }
    return String(Math.round(this.dailySeries.maxEvades / 2));
  }

  get hasActiveFilters(): boolean {
    return !!(
      this.keyword.trim() ||
      this.layer ||
      this.oneWayFilter ||
      this.adviceFilter ||
      this.pickedSegmentKey
    );
  }

  applyPreset(days: EvasionPreset): void {
    const end = new Date();
    this.to = this.dayText(end);
    const start = new Date(end);
    start.setDate(start.getDate() - days + 1);
    this.from = this.dayText(start);
    this.activePreset = days;
    this.load();
  }

  onRangeChange({ from, to }: DateRange): void {
    this.from = from;
    this.to = to;
    this.activePreset = '';
    this.load();
  }

  /** 被新的查询顶掉时返回 cancelled */
  load(): Promise<ActionResult> {
    this.request?.unsubscribe();
    this.error = '';
    this.loading = true;
    let result: ActionResult = 'cancelled';
    let done: (r: ActionResult) => void;
    const settled = new Promise<ActionResult>(resolve => done = resolve);
    this.request = this.http
      .get<(Omit<EvasionRow, 'lostSeconds' | 'days'> & {
        days: { date: string; seconds?: number; delaySeconds?: number; evades?: number }[];
      })[]>(webApis['default'] + '/api/kernel/evasion-stats', { params: { from: this.from, to: this.to } })
      .pipe(
        timeout(12000),
        finalize(() => {
          this.loading = false;
          this.change.markForCheck();
          done(result);
        })
      )
      .subscribe({
        next: data => {
          if (!Array.isArray(data)) {
            this.error = this.key + 'failed';
            result = 'failed';
            return;
          }
          const days = data.flatMap(row => row.days ?? []);
          this.hasDailyEvades = days.length > 0 && days.every(day => typeof day.evades === 'number');
          if (!this.hasDailyEvades) this.trendMetric = 'delay';
          this.all = data.map(row => ({
            ...row,
            holdSeconds: row.holdSeconds ?? 0,
            queueSeconds: row.queueSeconds ?? 0,
            lostSeconds: row.delaySeconds + (row.holdSeconds ?? 0) + (row.queueSeconds ?? 0),
            days: (row.days ?? []).map(d => ({ date: d.date, delaySeconds: d.seconds ?? d.delaySeconds ?? 0, evades: d.evades ?? 0 }))
          }));
          const validLayers = new Set(this.all.map(x => extractLayer(x)).filter(Boolean));
          if (this.layer && !validLayers.has(this.layer)) this.layer = '';
          const validKeys = new Set(this.all.map(x => rowKey(x)));
          if (this.pickedSegmentKey && !validKeys.has(this.pickedSegmentKey)) this.pickedSegmentKey = '';
          if (this.expandedKey && !validKeys.has(this.expandedKey)) this.expandedKey = '';
          this.recompute(true);
          result = 'done';
        },
        error: () => {
          this.error = this.key + 'failed';
          result = 'failed';
        }
      });
    return settled;
  }

  onFilterChange(): void {
    this.recompute(false);
  }

  toggleAdviceQuickFilter(): void {
    this.adviceFilter = this.adviceFilter === 'any' ? '' : 'any';
    this.recompute(false);
  }

  pickRankSegment(segKey: string): void {
    this.pickedSegmentKey = this.pickedSegmentKey === segKey ? '' : segKey;
    this.recompute(false);
  }

  pickRankLayer(layer: string): void {
    this.layer = this.layer === layer ? '' : layer;
    this.recompute(false);
  }

  clearChip(id: FilterChip['id']): void {
    if (id === 'keyword') this.keyword = '';
    else if (id === 'layer') this.layer = '';
    else if (id === 'oneWay') this.oneWayFilter = '';
    else if (id === 'advice') this.adviceFilter = '';
    else if (id === 'segment') this.pickedSegmentKey = '';
    this.recompute(false);
  }

  resetFilters(): void {
    this.keyword = '';
    this.layer = '';
    this.oneWayFilter = '';
    this.adviceFilter = '';
    this.pickedSegmentKey = '';
    this.sortKey = 'lost';
    this.sortDir = 'desc';
    this.recompute(false);
  }

  isSortable(col: string): boolean {
    return this.sortableColumns.has(col as EvasionSortKey);
  }

  toggleSort(col: string): void {
    if (!this.isSortable(col)) return;
    const key = col as EvasionSortKey;
    if (this.sortKey === key) {
      this.sortDir = this.sortDir === 'desc' ? 'asc' : 'desc';
    } else {
      this.sortKey = key;
      this.sortDir = 'desc';
    }
    this.recompute(false);
  }

  sortArrow(col: string): string {
    if (this.sortKey !== col) return '↕';
    return this.sortDir === 'desc' ? '↓' : '↑';
  }

  toggleExpand(segKey: string): void {
    this.expandedKey = this.expandedKey === segKey ? '' : segKey;
  }

  setTrendMetric(metric: 'delay' | 'evades'): void {
    this.trendMetric = metric;
    this.pickDefaultActiveDay();
  }

  setActiveDay(index: number): void {
    this.activeDayIndex = index;
  }

  barHeight(bucket: DailyTrendBucket): number {
    return this.trendMetric === 'delay' ? bucket.delayPct : bucket.evadesPct;
  }

  isAxisTick(index: number, total: number): boolean {
    if (index === 0 || index === total - 1) return true;
    if (total <= 10) return true;
    const step = Math.ceil(total / 7);
    return index % step === 0;
  }

  time(seconds: number): string {
    const s = Math.round(seconds);
    return this.i18n.translate(this.key + (s < 60 ? 'seconds' : 'minutes'), { m: Math.floor(s / 60), s: s % 60 });
  }

  layerDisplay(layer: string): string {
    if (!layer) return '—';
    const n = Number(layer);
    if (!Number.isFinite(n)) return layer;
    return this.i18n.translate(this.key + 'layerName', { layer: n });
  }

  rankTraffic(row: EvasionRow): string {
    return row.forward + row.backward ? `→ ${row.forward}  ← ${row.backward}` : '';
  }

  export(): Promise<ActionResult> {
    const cols = this.columns.filter(c => c !== 'trend');
    const cells = (vm: RowViewModel) => [
      vm.segmentLabel,
      Math.round(vm.row.lostSeconds),
      Math.round(vm.row.lostSeconds / this.dayCount),
      Math.round(vm.row.holdSeconds),
      Math.round(vm.row.queueSeconds),
      Math.round(vm.row.delaySeconds),
      vm.row.evades,
      vm.row.headOn,
      vm.row.noSpot,
      this.rankTraffic(vm.row),
      vm.row.oneWay ? this.i18n.translate(this.key + 'on') : '',
      vm.adviceItems.map(a => a.text).join(this.i18n.translate(this.key + 'join'))
    ];
    const title = (c: string) =>
      this.i18n.translate(this.key + c) +
      (['lost', 'perDay', 'hold', 'queue', 'delay'].includes(c) ? ` (${this.i18n.translate(this.key + 'unit')})` : '');
    return this.exporter.saveReport(
      [this.i18n.translate(this.key + 'title'), this.from, this.to].join('_'),
      cols.map(title),
      this.displayRows.map(cells)
    );
  }

  private recompute(resetDayCursor: boolean): void {
    this.dayCount = computeDayCount(this.from, this.to);
    this.layers = [...new Set(this.all.map(x => extractLayer(x)).filter(Boolean))].sort();

    // 全局统计与排行基于未选中单个路段但保留其他筛选或完整数据
    const kw = this.keyword.trim().toLowerCase();
    const adviceTranslator = (code: string, value: string) =>
      this.i18n.translate(this.key + 'advices.' + code, { value });

    const preParsed = new Map<string, ParsedAdviceItem[]>();
    for (const r of this.all) {
      preParsed.set(rowKey(r), parseAdviceItems(r.advice, adviceTranslator));
    }

    const matchesCommon = (r: EvasionRow): boolean => {
      if (this.oneWayFilter === 'on' && !r.oneWay) return false;
      if (this.oneWayFilter === 'off' && r.oneWay) return false;

      const items = preParsed.get(rowKey(r)) ?? [];
      if (this.adviceFilter === 'any' && !items.length) return false;
      if (this.adviceFilter === 'none' && items.length) return false;
      if (
        (this.adviceFilter === 'oneWay' || this.adviceFilter === 'stopped' || this.adviceFilter === 'reserve') &&
        !items.some(a => a.code === this.adviceFilter)
      ) {
        return false;
      }

      if (kw) {
        const hay = [
          formatSegment(r),
          String(r.segment),
          r.from ?? '',
          r.to ?? '',
          ...items.map(a => a.text)
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(kw)) return false;
      }
      return true;
    };

    const layerFiltered = this.all.filter(r => (!this.layer || extractLayer(r) === this.layer) && matchesCommon(r));
    const tableFiltered = layerFiltered.filter(r => !this.pickedSegmentKey || rowKey(r) === this.pickedSegmentKey);

    this.allSummary = buildEvasionSummary(this.all, this.dayCount);
    this.filteredSummary = buildEvasionSummary(tableFiltered, this.dayCount);
    this.dailySeries = buildDailySeries(tableFiltered, this.from, this.to, 31);
    this.hotspotRanks = buildHotspotRanks(this.all.filter(matchesCommon), 8);
    this.layerSummaries = buildLayerSummaries(this.all.filter(matchesCommon));

    if (resetDayCursor || this.activeDayIndex >= this.dailySeries.buckets.length) {
      this.pickDefaultActiveDay();
    }

    // 排名基于整体延时降序，便于表格中固定显示路段热点序号
    const globalRank = new Map<string, number>();
    [...this.all]
      .sort((a, b) => b.lostSeconds - a.lostSeconds || b.evades + b.noSpot - (a.evades + a.noSpot) || a.segment - b.segment)
      .forEach((r, i) => globalRank.set(rowKey(r), i + 1));

    const totalDelay = this.all.reduce((s, x) => s + x.lostSeconds, 0);

    const sorted = [...tableFiltered].sort((a, b) => {
      const mul = this.sortDir === 'desc' ? -1 : 1;
      let diff = 0;
      switch (this.sortKey) {
        case 'hold':
          diff = a.holdSeconds - b.holdSeconds;
          break;
        case 'queue':
          diff = a.queueSeconds - b.queueSeconds;
          break;
        case 'delay':
          diff = a.delaySeconds - b.delaySeconds;
          break;
        case 'lost':
        case 'perDay':
          diff = a.lostSeconds - b.lostSeconds;
          break;
        case 'evades':
          diff = a.evades - b.evades;
          break;
        case 'headOn':
          diff = a.headOn - b.headOn;
          break;
        case 'noSpot':
          diff = a.noSpot - b.noSpot;
          break;
        case 'traffic':
          diff = a.forward + a.backward - (b.forward + b.backward);
          break;
        case 'oneWay':
          diff = Number(a.oneWay) - Number(b.oneWay);
          break;
      }
      if (diff === 0) diff = a.lostSeconds - b.lostSeconds;
      if (diff === 0) diff = a.evades + a.noSpot - (b.evades + b.noSpot);
      if (diff === 0) return a.segment - b.segment;
      return diff * mul;
    });

    this.displayRows = sorted.map(row => {
      const k = rowKey(row);
      const adviceItems = preParsed.get(k) ?? [];
      const trafficTotal = row.forward + row.backward;
      return {
        key: k,
        row,
        rank: globalRank.get(k) ?? 0,
        layer: extractLayer(row),
        segmentLabel: formatSegment(row),
        delayText: this.time(row.lostSeconds),
        perDayText: this.time(row.lostSeconds / this.dayCount),
        sharePct: totalDelay > 0 ? (row.lostSeconds / totalDelay) * 100 : 0,
        shareText: totalDelay > 0 ? formatPct(row.lostSeconds, totalDelay) : '',
        barWidthPct: totalDelay > 0 ? (row.lostSeconds / totalDelay) * 100 : 0,
        trafficTotal,
        forwardPct: trafficTotal > 0 ? (row.forward / trafficTotal) * 100 : 0,
        adviceItems,
        hasStopped: adviceItems.some(a => a.code === 'stopped'),
        sparkline: buildRowSparkline(row, this.from, this.to, 31)
      };
    });

    this.activeChips = this.buildChips();
  }

  private pickDefaultActiveDay(): void {
    const list = this.dailySeries.buckets;
    if (!list.length) {
      this.activeDayIndex = 0;
      return;
    }
    let bestIdx = list.length - 1;
    let bestVal = -1;
    for (let i = 0; i < list.length; i++) {
      const val = this.trendMetric === 'delay' ? list[i].delaySeconds : list[i].evades;
      if (val >= bestVal && val > 0) {
        bestVal = val;
        bestIdx = i;
      }
    }
    this.activeDayIndex = bestIdx;
  }

  private buildChips(): FilterChip[] {
    const t = (k: string) => this.i18n.translate(this.key + k);
    const chips: FilterChip[] = [];
    if (this.keyword.trim()) {
      chips.push({ id: 'keyword', label: `${t('keyword')}: ${this.keyword.trim()}` });
    }
    if (this.layer) {
      chips.push({ id: 'layer', label: `${t('layer')}: ${this.layerDisplay(this.layer)}` });
    }
    if (this.oneWayFilter) {
      chips.push({ id: 'oneWay', label: `${t('oneWay')}: ${t(this.oneWayFilter === 'on' ? 'on' : 'off')}` });
    }
    if (this.adviceFilter) {
      const map: Record<Exclude<typeof this.adviceFilter, ''>, string> = {
        any: 'adviceAny',
        none: 'adviceNone',
        oneWay: 'adviceOneWay',
        stopped: 'adviceStopped',
        reserve: 'adviceReserve'
      };
      chips.push({ id: 'advice', label: `${t('advice')}: ${t(map[this.adviceFilter])}` });
    }
    if (this.pickedSegmentKey) {
      const hit = this.all.find(r => rowKey(r) === this.pickedSegmentKey);
      chips.push({ id: 'segment', label: `${t('segment')}: ${hit ? formatSegment(hit) : this.pickedSegmentKey}` });
    }
    return chips;
  }

  private dayText(d: Date): string {
    return localAlarmTime(d).slice(0, 10);
  }
}
