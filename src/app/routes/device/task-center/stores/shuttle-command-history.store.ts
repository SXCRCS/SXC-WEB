import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { ExportService } from '@app/core/services/export.service';
import { I18nService } from '@app/core/services/i18n.service';
import { KernelTaskApi } from '../api/kernel-task.api';
import {
  buildVehicleDurationChart,
  CommandDurationPeriod,
  CommandHistoryFilters,
  filterCommandHistoryRows,
  resolveCommandPeriodRange,
  todayLocalKey,
  VehicleDurationChartModel
} from '../models/command-history-stats.model';
import { formatDuration, formatShortStamp } from '../models/duration.util';
import { problem } from '../models/flow.model';
import { frameText } from '../models/history-export';
import type { KernelDeviceTaskItem } from '../models/task-center.models';

/** 完整作业号前缀（后端精确匹配），否则在本地 200 条内模糊匹配 */
const FULL_JOB_RE = /^(RMS|LYR|PRK|MAN|CHG)-/i;

/** 四向车指令记录页 Store：多条件筛选 + 导出 + 按日/月/年每车累计作业时长折线图。 */
@Injectable()
export class ShuttleCommandHistoryStore {
  private readonly destroyRef = inject(DestroyRef);
  private readonly api = inject(KernelTaskApi);
  private readonly exporter = inject(ExportService);
  private readonly i18n = inject(I18nService);

  private alive = true;
  private seq = 0;
  private chartSeq = 0;

  readonly limit = 200;
  readonly today = todayLocalKey();

  // 多条件筛选
  readonly vehicle = signal('');
  readonly jobId = signal('');
  readonly routeId = signal('');
  readonly barcode = signal('');
  readonly kind = signal('');
  readonly state = signal('');
  readonly axis = signal('');
  readonly cellOrPlc = signal('');
  readonly dateFrom = signal('');
  readonly dateTo = signal('');

  // 明细数据
  readonly items = signal<KernelDeviceTaskItem[]>([]);
  readonly loading = signal(true);
  readonly supported = signal(true);
  readonly error = signal('');
  readonly exporting = signal(false);

  // 图表状态（按日 / 按月 / 按年）
  readonly chartPeriod = signal<CommandDurationPeriod>('month');
  readonly chartAnchor = signal(this.today);
  readonly chartLoading = signal(false);
  readonly chartError = signal('');
  readonly chartModel = signal<VehicleDurationChartModel | null>(null);

  readonly filters = computed<CommandHistoryFilters>(() => ({
    vehicle: this.vehicle(),
    jobId: this.jobId(),
    routeId: this.routeId(),
    barcode: this.barcode(),
    kind: this.kind(),
    state: this.state(),
    axis: this.axis(),
    cellOrPlc: this.cellOrPlc(),
    dateFrom: this.dateFrom(),
    dateTo: this.dateTo()
  }));

  readonly filteredItems = computed(() => filterCommandHistoryRows(this.items(), this.filters()));

  readonly summary = computed(() => {
    const rows = this.filteredItems();
    const routes = new Set<string>();
    const vehicles = new Set<number>();
    let totalSeconds = 0;
    for (const r of rows) {
      routes.add(r.routeId || `task:${r.taskId}`);
      if (r.rmsId != null) vehicles.add(r.rmsId);
      if (r.seconds != null && r.seconds >= 0) totalSeconds += r.seconds;
    }
    return {
      shown: rows.length,
      loaded: this.items().length,
      routeCount: routes.size,
      vehicleCount: vehicles.size,
      totalSeconds,
      totalTimeText: formatDuration(totalSeconds)
    };
  });

  readonly activeChips = computed(() => {
    const t = (k: string) => this.i18n.translate(`shuttleCommandHistory.${k}`);
    const dt = (k: string) => this.i18n.translate(`routes.device.kernelFlow.deviceTasks.${k}`);
    const chips: { key: keyof CommandHistoryFilters; label: string }[] = [];
    if (this.vehicle().trim()) chips.push({ key: 'vehicle', label: `${t('vehicle')}: ${this.vehicle().trim()}` });
    if (this.jobId().trim()) chips.push({ key: 'jobId', label: `${t('jobId')}: ${this.jobId().trim()}` });
    if (this.routeId().trim()) chips.push({ key: 'routeId', label: `${t('routeId')}: ${this.routeId().trim()}` });
    if (this.barcode().trim()) chips.push({ key: 'barcode', label: `${t('barcode')}: ${this.barcode().trim()}` });
    if (this.kind()) chips.push({ key: 'kind', label: `${t('kind')}: ${frameText('kinds', this.kind(), k => this.i18n.translate(k))}` });
    if (this.state()) chips.push({ key: 'state', label: `${t('state')}: ${frameText('states', this.state(), k => this.i18n.translate(k))}` });
    if (this.axis() !== '') chips.push({ key: 'axis', label: `${t('axis')}: ${dt('axes.' + this.axis())}` });
    if (this.cellOrPlc().trim()) chips.push({ key: 'cellOrPlc', label: `${t('cellOrPlc')}: ${this.cellOrPlc().trim()}` });
    if (this.dateFrom()) chips.push({ key: 'dateFrom', label: `${t('dateFrom')}: ${this.dateFrom()}` });
    if (this.dateTo()) chips.push({ key: 'dateTo', label: `${t('dateTo')}: ${this.dateTo()}` });
    return chips;
  });

  constructor() {
    this.destroyRef.onDestroy(() => {
      this.alive = false;
      this.seq++;
      this.chartSeq++;
    });
    void this.refresh();
    void this.loadChart();
  }

  setFilter(key: keyof CommandHistoryFilters, value: string, reloadServer = false): void {
    this[key].set(value);
    if (reloadServer) void this.refresh();
  }

  pickVehicleFromChart(rmsNo: string): void {
    const next = this.vehicle() === rmsNo ? '' : rmsNo;
    this.vehicle.set(next);
    void this.refresh();
  }

  clearChip(key: keyof CommandHistoryFilters): void {
    this[key].set('');
    if (key === 'vehicle' || key === 'jobId' || key === 'routeId') {
      void this.refresh();
    }
  }

  resetFilters(): void {
    this.vehicle.set('');
    this.jobId.set('');
    this.routeId.set('');
    this.barcode.set('');
    this.kind.set('');
    this.state.set('');
    this.axis.set('');
    this.cellOrPlc.set('');
    this.dateFrom.set('');
    this.dateTo.set('');
    void this.refresh();
  }

  setChartPeriod(period: CommandDurationPeriod): void {
    this.chartPeriod.set(period);
    void this.loadChart();
  }

  setChartAnchor(anchor: string): void {
    if (!anchor) return;
    this.chartAnchor.set(anchor);
    void this.loadChart();
  }

  async refresh(): Promise<void> {
    const seq = ++this.seq;
    const current = () => this.alive && seq === this.seq;
    const vehicle = this.vehicle().trim();
    const job = this.jobId().trim();
    const route = this.routeId().trim();

    // 后端对 jobId / routeId 是精确匹配：仅完整格式下推后端，部分关键字留给前端模糊过滤
    const serverJobId = job && FULL_JOB_RE.test(job) ? job : null;
    const serverRouteId = route && route.includes('-') ? route : null;

    this.loading.set(true);
    try {
      const res = await this.api.fetchDeviceTasks({
        history: true,
        rmsId: /^\d+$/.test(vehicle) ? Number(vehicle) : null,
        jobId: serverJobId,
        routeId: serverRouteId,
        limit: this.limit
      });
      if (!current()) return;
      this.supported.set(res.supported);
      this.items.set(res.items);
      this.error.set('');
    } catch (err) {
      if (current()) this.error.set(problem(err, false));
    } finally {
      if (current()) this.loading.set(false);
    }
  }

  async loadChart(): Promise<void> {
    const seq = ++this.chartSeq;
    const current = () => this.alive && seq === this.chartSeq;
    const period = this.chartPeriod();
    const anchor = this.chartAnchor();
    const range = resolveCommandPeriodRange(period, anchor, this.today);

    this.chartLoading.set(true);
    this.chartError.set('');
    try {
      const batch = await this.api.fetchTaskHistory('segment', range.from, range.to);
      if (!current()) return;
      this.chartModel.set(buildVehicleDurationChart(batch.items, period, anchor, this.today, batch.truncated, false));
    } catch {
      if (!current()) return;
      // 接口不可用或超时时温和回退为当前已加载指令估算
      this.chartModel.set(buildVehicleDurationChart(this.items(), period, anchor, this.today, false, true));
      this.chartError.set(this.i18n.translate('shuttleCommandHistory.chartFallbackErr'));
    } finally {
      if (current()) this.chartLoading.set(false);
    }
  }

  async exportFiltered(): Promise<void> {
    const rows = this.filteredItems();
    if (!rows.length || this.exporting()) return;
    this.exporting.set(true);
    try {
      const t = (k: string) => this.i18n.translate(`routes.device.kernelFlow.deviceTasks.${k}`);
      const headers = [
        t('vehicle'), t('taskNo'), 'jobId', t('barcode'), t('routeId'), t('seq'),
        t('kind'), t('path'), t('axis'), t('state'), t('active'), t('wireCommandId'),
        t('createdAt'), t('startedAt'), t('finishedAt'), t('duration')
      ];
      const cells = rows.map(f => [
        f.rmsId ?? '',
        f.taskNo ?? '',
        f.jobId ?? '',
        f.barcode ?? '',
        f.routeId ?? '',
        f.seq,
        frameText('kinds', f.kind, k => this.i18n.translate(k)),
        `${f.fromCell || '--'} → ${f.toCell || '--'}`,
        f.axis != null ? t('axes.' + f.axis) : '',
        frameText('states', f.state, k => this.i18n.translate(k)),
        t(f.active ? 'activeOn' : 'activeOff'),
        f.wireCommandId ?? '',
        formatShortStamp(f.createdAt),
        formatShortStamp(f.startedAt),
        formatShortStamp(f.finishedAt),
        f.seconds != null ? formatDuration(f.seconds) : ''
      ]);
      const name = this.i18n.translate('shuttleCommandHistory.title');
      await this.exporter.save(name, headers, cells, false);
    } finally {
      this.exporting.set(false);
    }
  }
}
