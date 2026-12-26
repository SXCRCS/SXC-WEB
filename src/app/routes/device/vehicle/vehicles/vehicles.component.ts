import { ChangeDetectionStrategy, Component, DestroyRef, NgZone, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TranslatePipe } from '@ngx-translate/core';
import { NzAlertModule } from 'ng-zorro-antd/alert';
import { NzButtonModule } from 'ng-zorro-antd/button';
import { NzIconModule } from 'ng-zorro-antd/icon';
import { NzInputModule } from 'ng-zorro-antd/input';
import { NzPaginationModule } from 'ng-zorro-antd/pagination';
import { NzSkeletonModule } from 'ng-zorro-antd/skeleton';
import { NzSwitchModule } from 'ng-zorro-antd/switch';
import { NzTableModule } from 'ng-zorro-antd/table';
import { NzTooltipModule } from 'ng-zorro-antd/tooltip';
import { DialogService } from '@app/core/services/dialog.service';
import { HttpService } from '@app/core/services/http.service';
import { I18nService } from '@app/core/services/i18n.service';
import { RouterService } from '@app/core/services/router.service';
import { ToastService } from '@app/core/services/toast.service';
import { ActionButtonComponent, ActionResult } from '@app/shared/components/action-button/action-button.component';
import { RollNumberComponent } from '@app/shared/components/roll-number/roll-number.component';
import { SegmentComponent, SegmentItemDirective } from '@app/shared/components/segment/segment.component';
import { FlowRowsDirective } from '@app/shared/directives/flow-rows.directive';
import { AttentionLink } from '../../attention/attention-link';
import { FleetRealtimeStore } from '../../device-core/fleet-realtime.store';
import { monitorRead } from '../../monitor/monitor-read';
import { KernelTaskApi } from '../../task-center/api/kernel-task.api';
import { TASK_WAIT_KEY } from '../../task-center/models/status-meta';
import type { KernelVehicleSummary } from '../../task-center/models/task-center.models';
import {
  VehicleLedgerRow,
  VehicleSortField,
  VehicleStatusFilter,
  VehicleStatusKey,
  VehiclesViewRow,
  computeVehicleKpis,
  extractVehicleLayers,
  filterAndSortVehicles,
  fuseVehicles
} from './vehicles.model';

interface ToggleOverride {
  enabled: boolean;
  expiresAt: number;
}

interface StatusChip {
  key: VehicleStatusKey;
  dot: 'green' | 'blue' | 'purple' | 'orange' | 'red' | 'gray';
}

const POLL_INTERVAL_MS = 6000;
const TOGGLE_HOLD_MS = 2500;

@Component({
  selector: 'app-device-vehical-vehicles',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    TranslatePipe,
    NzAlertModule,
    NzButtonModule,
    NzIconModule,
    NzInputModule,
    NzPaginationModule,
    NzSkeletonModule,
    NzSwitchModule,
    NzTableModule,
    NzTooltipModule,
    ActionButtonComponent,
    RollNumberComponent,
    SegmentComponent,
    SegmentItemDirective,
    FlowRowsDirective
  ],
  templateUrl: './vehicles.component.html',
  styleUrls: ['./vehicles.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class VehiclesComponent {
  private readonly http = inject(HttpService);
  private readonly kernelApi = inject(KernelTaskApi);
  readonly fleetRealtime = inject(FleetRealtimeStore);
  private readonly dialog = inject(DialogService);
  private readonly toast = inject(ToastService);
  private readonly i18n = inject(I18nService);
  private readonly attentionLink = inject(AttentionLink);
  private readonly routerService = inject(RouterService);
  private readonly zone = inject(NgZone);
  private readonly destroyRef = inject(DestroyRef);

  readonly key = 'routes.device.vehicle.vehicles.';
  readonly pageSizes = [10, 20, 30, 50, 100];
  readonly statusChips: readonly StatusChip[] = [
    { key: 'running', dot: 'green' },
    { key: 'idle', dot: 'blue' },
    { key: 'charging', dot: 'purple' },
    { key: 'hand', dot: 'orange' },
    { key: 'error', dot: 'red' },
    { key: 'offline', dot: 'gray' },
    { key: 'disabled', dot: 'gray' }
  ];

  readonly waitKey = TASK_WAIT_KEY;

  // 数据源信号
  private readonly viewRows = signal<readonly VehiclesViewRow[]>([]);
  private readonly kernelVehicles = signal<readonly KernelVehicleSummary[]>([]);
  private readonly pendingOverrides = signal<Readonly<Record<string, ToggleOverride>>>({});

  // 页面状态信号
  readonly initialLoading = signal(true);
  readonly refreshing = signal(false);
  readonly autoRefresh = signal(true);
  readonly lastSyncAt = signal<number | null>(null);
  readonly viewError = signal(false);
  readonly kernelError = signal(false);
  readonly expandedId = signal<string | null>(null);
  readonly switchingIds = signal<ReadonlySet<string>>(new Set());

  // 精简筛选与排序信号（统一关键词覆盖车号/格位/任务号/IP/端口/报警）
  readonly statusFilter = signal<VehicleStatusFilter>('all');
  readonly layerFilter = signal<string>('');
  readonly keyword = signal('');
  readonly sortField = signal<VehicleSortField>('');
  readonly sortDir = signal<'asc' | 'desc'>('asc');

  // 分页信号
  readonly pageIndex = signal(1);
  readonly pageSize = signal(30);

  private pollTimer: ReturnType<typeof setTimeout> | null = null;
  private alive = true;
  private fetchSeq = 0;

  // 融合后的完整车队列表（叠加短时启停防闪烁覆盖）
  readonly allRows = computed<VehicleLedgerRow[]>(() => {
    const fused = fuseVehicles(this.viewRows(), this.kernelVehicles(), this.fleetRealtime.vehicles());
    const overrides = this.pendingOverrides();
    const now = Date.now();
    if (!Object.keys(overrides).length) return fused;
    return fused.map(row => {
      const ov = overrides[row.rmsId];
      if (!ov || ov.expiresAt < now || row.enabled === ov.enabled) return row;
      return {
        ...row,
        enabled: ov.enabled,
        statusKey: ov.enabled ? row.statusKey : 'disabled',
        tone: ov.enabled ? row.tone : 'gray',
        isRunningPulse: ov.enabled ? row.isRunningPulse : false
      };
    });
  });

  readonly kpis = computed(() => computeVehicleKpis(this.allRows()));
  readonly availableLayers = computed(() => extractVehicleLayers(this.allRows()));
  readonly hasActiveFilters = computed(
    () => this.statusFilter() !== 'all' || this.layerFilter() !== '' || this.keyword().trim() !== ''
  );

  readonly filteredRows = computed(() =>
    filterAndSortVehicles(this.allRows(), {
      status: this.statusFilter(),
      layer: this.layerFilter(),
      keyword: this.keyword(),
      sortField: this.sortField(),
      sortDir: this.sortDir()
    })
  );

  readonly pagedRows = computed(() => {
    const rows = this.filteredRows();
    const size = this.pageSize();
    const maxPage = Math.max(1, Math.ceil(rows.length / size));
    const page = Math.min(this.pageIndex(), maxPage);
    const start = (page - 1) * size;
    return rows.slice(start, start + size);
  });

  readonly canOpenDispatch = computed(
    () => this.attentionLink.allowed('flow') || this.attentionLink.allowed('rmstask') || this.routerService.hasMenu('/device/vtask')
  );

  readonly reloadAction = (): Promise<ActionResult> => this.loadAll(false);

  readonly lastSyncText = computed(() => {
    const ts = this.lastSyncAt();
    if (!ts) return '--:--:--';
    const d = new Date(ts);
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  });

  constructor() {
    const releaseFleet = this.fleetRealtime.acquire();

    const onVisibility = () => {
      if (typeof document !== 'undefined' && !document.hidden && this.alive && this.autoRefresh()) {
        void this.loadAll(false);
        this.schedulePoll();
      }
    };
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVisibility);
    }

    this.destroyRef.onDestroy(() => {
      this.alive = false;
      this.fetchSeq++;
      if (this.pollTimer) {
        clearTimeout(this.pollTimer);
        this.pollTimer = null;
      }
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisibility);
      }
      releaseFleet();
    });

    void this.loadAll(true).then(() => {
      this.schedulePoll();
    });
  }

  private schedulePoll(): void {
    if (this.pollTimer) {
      clearTimeout(this.pollTimer);
      this.pollTimer = null;
    }
    if (!this.alive || !this.autoRefresh()) return;
    this.pollTimer = this.zone.runOutsideAngular(() =>
      setTimeout(async () => {
        if (!this.alive || !this.autoRefresh()) return;
        if (typeof document === 'undefined' || !document.hidden) {
          await this.loadAll(false);
        }
        this.schedulePoll();
      }, POLL_INTERVAL_MS)
    );
  }

  /** 被更新的一次读取顶掉时返回 cancelled，不算失败 */
  async loadAll(initial: boolean, clearToggleFor?: string): Promise<ActionResult> {
    const seq = ++this.fetchSeq;
    if (initial) {
      this.initialLoading.set(true);
    } else {
      this.refreshing.set(true);
    }

    const [viewResult, kernelResult] = await Promise.allSettled([
      this.http.get('vehiclesview', { sort: '', offset: '0', limit: '500' }, monitorRead),
      this.kernelApi.fetchVehicles()
    ]);

    if (!this.alive || seq !== this.fetchSeq) return 'cancelled';

    let anyOk = false;
    if (viewResult.status === 'fulfilled') {
      const payload: any = viewResult.value;
      const items = Array.isArray(payload?.items) ? payload.items : Array.isArray(payload) ? payload : [];
      this.viewRows.set(items);
      this.viewError.set(false);
      anyOk = true;
    } else {
      this.viewError.set(true);
    }

    if (kernelResult.status === 'fulfilled') {
      this.kernelVehicles.set(kernelResult.value);
      this.kernelError.set(false);
      anyOk = true;
    } else {
      this.kernelError.set(true);
    }

    if (anyOk) {
      this.lastSyncAt.set(Date.now());
    }

    if (clearToggleFor) {
      this.clearOverride(clearToggleFor);
    } else {
      this.pruneExpiredOverrides();
    }

    this.initialLoading.set(false);
    this.refreshing.set(false);
    return anyOk ? 'done' : 'failed';
  }

  toggleAutoRefresh(): void {
    const next = !this.autoRefresh();
    this.autoRefresh.set(next);
    if (next) {
      void this.loadAll(false);
      this.schedulePoll();
    } else if (this.pollTimer) {
      clearTimeout(this.pollTimer);
      this.pollTimer = null;
    }
  }

  statusCount(key: VehicleStatusKey): number {
    return this.kpis()[key];
  }

  pickStatus(value: string | null): void {
    this.statusFilter.set((value || 'all') as VehicleStatusFilter);
    this.pageIndex.set(1);
  }

  pickLayer(value: string | null): void {
    this.layerFilter.set(value || '');
    this.pageIndex.set(1);
  }

  onKeywordChange(value: string): void {
    this.keyword.set(value ?? '');
    this.pageIndex.set(1);
  }

  resetFilters(): void {
    this.statusFilter.set('all');
    this.layerFilter.set('');
    this.keyword.set('');
    this.pageIndex.set(1);
  }

  toggleSort(field: Exclude<VehicleSortField, ''>): void {
    if (this.sortField() === field) {
      if (this.sortDir() === 'asc') {
        this.sortDir.set('desc');
      } else {
        this.sortField.set('');
        this.sortDir.set('asc');
      }
    } else {
      this.sortField.set(field);
      this.sortDir.set('asc');
    }
  }

  sortArrow(field: Exclude<VehicleSortField, ''>): string {
    if (this.sortField() !== field) return '↕';
    return this.sortDir() === 'asc' ? '↑' : '↓';
  }

  toggleExpand(rmsId: string): void {
    this.expandedId.update(curr => (curr === rmsId ? null : rmsId));
  }

  onPageChange(page: number): void {
    this.pageIndex.set(page);
  }

  onPageSizeChange(size: number): void {
    this.pageSize.set(size);
    this.pageIndex.set(1);
  }

  isSwitching(rmsId: string): boolean {
    return this.switchingIds().has(rmsId);
  }

  liftFeedback(rmsId: string) {
    return this.fleetRealtime.readLiftFeedback(rmsId);
  }

  enumKey(value: unknown): string {
    return value === null || value === undefined ? 'unknown' : String(value);
  }

  /** 行内启用/禁用：PUT forbidden/{车号}；先确认、等待闪动、成功立即刷新双源，内核接管车以 kernel 状态为主真源防弹回。 */
  async toggleForbidden(row: VehicleLedgerRow): Promise<void> {
    if (this.isSwitching(row.rmsId)) return;
    const enable = !row.enabled;
    const text = (k: string) => this.i18n.translate(k, { name: row.rmsId });
    const confirmed = await this.dialog.confirm(
      text(enable ? 'action.ask.enableVehicle' : 'action.ask.disableVehicle'),
      {
        okText: text(enable ? 'routes.device.monitor.enable' : 'routes.device.monitor.disable'),
        danger: !enable
      }
    );
    if (!confirmed) return;

    this.switchingIds.update(set => {
      const next = new Set(set);
      next.add(row.rmsId);
      return next;
    });

    // 失败和结果不明的原因由请求拦截器提示，这里只重新读一次实际状态
    const accepted = await this.http
      .put(`forbidden/${row.rmsId}`, { status: enable ? 'enable' : 'disable' })
      .then(() => true, () => false);

    this.switchingIds.update(set => {
      const next = new Set(set);
      next.delete(row.rmsId);
      return next;
    });

    if (!accepted) {
      await this.loadAll(false);
      return;
    }

    this.pendingOverrides.update(map => ({
      ...map,
      [row.rmsId]: { enabled: enable, expiresAt: Date.now() + TOGGLE_HOLD_MS }
    }));
    this.toast.success(text('shared.notification.success'));
    await this.loadAll(false, row.rmsId);
  }

  openInMonitor(row: VehicleLedgerRow): void {
    if (this.attentionLink.allowed('map')) {
      void this.attentionLink.go({ kind: 'map', id: row.rmsId, tier: row.layer ?? undefined });
      return;
    }
    void this.routerService.navigate('/device/monitor');
  }

  openInDispatch(row: VehicleLedgerRow): void {
    if (row.kernelJobId && this.attentionLink.allowed('flow')) {
      void this.attentionLink.go({ kind: 'flow', source: 'kernel', id: row.kernelJobId });
      return;
    }
    if (row.taskNo && this.attentionLink.allowed('rmstask')) {
      void this.attentionLink.go({ kind: 'rmstask', id: row.taskNo });
      return;
    }
    if (this.routerService.hasMenu('/device/vtask')) {
      void this.routerService.navigate('/device/vtask');
    }
  }

  private clearOverride(rmsId: string): void {
    this.pendingOverrides.update(map => {
      if (!Object.hasOwn(map, rmsId)) return map;
      const next = { ...map };
      delete next[rmsId];
      return next;
    });
  }

  private pruneExpiredOverrides(): void {
    const now = Date.now();
    this.pendingOverrides.update(map => {
      const keys = Object.keys(map);
      if (!keys.length) return map;
      let changed = false;
      const next: Record<string, ToggleOverride> = {};
      for (const k of keys) {
        if (map[k].expiresAt > now) next[k] = map[k];
        else changed = true;
      }
      return changed ? next : map;
    });
  }
}
