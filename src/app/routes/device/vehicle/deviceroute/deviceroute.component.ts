import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, NgZone, computed, inject, signal, viewChild } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TranslatePipe } from '@ngx-translate/core';
import { NzAlertModule } from 'ng-zorro-antd/alert';
import { NzButtonModule } from 'ng-zorro-antd/button';
import { NzIconModule } from 'ng-zorro-antd/icon';
import { NzInputModule } from 'ng-zorro-antd/input';
import { NzSkeletonModule } from 'ng-zorro-antd/skeleton';
import { NzSpinModule } from 'ng-zorro-antd/spin';
import { NzTooltipModule } from 'ng-zorro-antd/tooltip';
import { DialogService } from '@app/core/services/dialog.service';
import { HttpService } from '@app/core/services/http.service';
import { I18nService } from '@app/core/services/i18n.service';
import { ToastService } from '@app/core/services/toast.service';
import { ActionButtonComponent, ActionResult } from '@app/shared/components/action-button/action-button.component';
import { failureResult } from '@app/shared/utilities/request-outcome';
import { RollNumberComponent } from '@app/shared/components/roll-number/roll-number.component';
import { SegmentComponent, SegmentItemDirective } from '@app/shared/components/segment/segment.component';
import { monitorRead } from '../../monitor/monitor-read';
import { MindmapEdge, MindmapNode, buildMindmapLayout } from './deviceroute.layout';
import {
  CorridorAbnormalEdgeItem,
  CorridorEdgeView,
  CorridorLayerView,
  CorridorPortView,
  RouteCorridorSnapshot,
  collectPortAbnormalEdges,
  normalizeCorridorSnapshot,
  pickDefaultEdge,
  edgeStatusTone,
  portDisplayLabel,
  portStatusTone
} from './deviceroute.model';

const POLL_INTERVAL_MS = 6000;

@Component({
  selector: 'app-device-deviceroute',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    TranslatePipe,
    NzAlertModule,
    NzButtonModule,
    NzIconModule,
    NzInputModule,
    NzSkeletonModule,
    NzSpinModule,
    NzTooltipModule,
    ActionButtonComponent,
    RollNumberComponent,
    SegmentComponent,
    SegmentItemDirective
  ],
  templateUrl: './deviceroute.component.html',
  styleUrls: ['./deviceroute.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class DevicerouteComponent {
  private readonly http = inject(HttpService);
  private readonly dialog = inject(DialogService);
  private readonly toast = inject(ToastService);
  private readonly i18n = inject(I18nService);
  private readonly zone = inject(NgZone);
  private readonly destroyRef = inject(DestroyRef);

  private readonly svgWrap = viewChild<ElementRef<HTMLElement>>('svgWrap');

  readonly key = 'routes.device.vehicle.deviceroute.';

  readonly snapshot = signal<RouteCorridorSnapshot>({
    generatedAtUtc: '',
    summary: {
      totalPorts: 0,
      inboundPorts: 0,
      outboundPorts: 0,
      clearPorts: 0,
      degradedPorts: 0,
      unhealthyPorts: 0,
      blockedPorts: 0,
      manualPorts: 0
    },
    ports: []
  });

  readonly initialLoading = signal(true);
  readonly refreshing = signal(false);
  readonly autoRefresh = signal(true);
  readonly apiUnsupported = signal(false);
  readonly loadError = signal(false);
  readonly lastSyncAt = signal<number | null>(null);

  readonly selectedPortId = signal<string>('');
  readonly portQuery = signal<string>('');
  readonly portFilter = signal<'all' | 'abnormal'>('all');
  readonly expandAll = signal(false);
  private readonly focusedLayerId = signal<string | null>(null);
  readonly selectedRouteId = signal<number | null>(null);

  private alive = true;
  private fetchSeq = 0;
  private pollTimer: ReturnType<typeof setTimeout> | null = null;
  private portInitialized = false;

  readonly summary = computed(() => this.snapshot().summary);
  readonly ports = computed(() => this.snapshot().ports);

  readonly filteredPorts = computed<CorridorPortView[]>(() => {
    const q = this.portQuery().trim().toLowerCase();
    const onlyAbnormal = this.portFilter() === 'abnormal';
    return this.ports().filter(p => {
      if (onlyAbnormal && p.status === 'clear') return false;
      if (!q) return true;
      const label = portDisplayLabel(p).toLowerCase();
      return p.portId.toLowerCase().includes(q) || label.includes(q);
    });
  });

  readonly outboundPorts = computed(() => this.filteredPorts().filter(p => p.direction === 'outbound'));
  readonly inboundPorts = computed(() => this.filteredPorts().filter(p => p.direction === 'inbound'));
  readonly abnormalPortCount = computed(() => this.ports().filter(p => p.status !== 'clear').length);

  readonly activePort = computed<CorridorPortView | null>(() => {
    const list = this.ports();
    if (!list.length) return null;
    return list.find(p => p.portId === this.selectedPortId()) ?? list[0];
  });

  /** 导图当前只看的那一层；刷新后该层不存在时自动回到汇总视图 */
  readonly focusedLayer = computed<CorridorLayerView | null>(() => {
    const id = this.focusedLayerId();
    return id == null ? null : (this.activePort()?.layers.find(l => l.lanewayId === id) ?? null);
  });

  readonly abnormalEdges = computed<CorridorAbnormalEdgeItem[]>(() => {
    const port = this.activePort();
    return port ? collectPortAbnormalEdges(port) : [];
  });

  readonly layout = computed(() => {
    const port = this.activePort();
    if (!port) return { width: 640, height: 180, nodes: [] as MindmapNode[], edges: [] as MindmapEdge[] };
    return buildMindmapLayout(port, this.expandAll(), this.focusedLayer());
  });

  readonly selectedEdge = computed<CorridorEdgeView | null>(() => {
    const port = this.activePort();
    if (!port) return null;
    const rid = this.selectedRouteId();
    if (rid != null) {
      const fromTrunk = port.trunkEdges.find(e => e.routeId === rid);
      if (fromTrunk) return fromTrunk;
      for (const lv of port.layers) {
        for (const br of lv.branches) {
          const found = br.edges.find(e => e.routeId === rid);
          if (found) return found;
        }
      }
    }
    return pickDefaultEdge(port);
  });

  readonly lastSyncText = computed(() => {
    const ts = this.lastSyncAt();
    if (!ts) return '--:--:--';
    const d = new Date(ts);
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  });

  readonly portStatusTone = portStatusTone;
  readonly edgeStatusTone = edgeStatusTone;
  readonly portDisplayLabel = portDisplayLabel;

  readonly reloadAction = (): Promise<ActionResult> => this.load(false);

  readonly toggleSelectedEdgeAction = async (): Promise<ActionResult> => {
    const edge = this.selectedEdge();
    if (!edge) return 'cancelled';
    const enable = !edge.enabled;
    const port = this.activePort();
    const isSharedTrunk = edge.isShared;

    const askKey = enable
      ? `${this.key}askEnable`
      : isSharedTrunk
        ? `${this.key}askDisableShared`
        : `${this.key}askDisable`;

    const confirmed = await this.dialog.confirm(
      this.i18n.translate(askKey, {
        start: edge.start,
        end: edge.end,
        port: port ? portDisplayLabel(port) : ''
      }),
      {
        okText: this.i18n.translate(enable ? `${this.key}enableEdge` : `${this.key}disableEdge`),
        danger: !enable
      }
    );
    if (!confirmed) return 'cancelled';

    const status = enable ? '1' : '0';
    // 失败和结果不明的原因由请求拦截器提示，这里只重新读一次实际状态
    try {
      await this.http.put(`deviceroute/${edge.routeId}`, { status });
    } catch (e) {
      await this.load(false);
      return failureResult(e);
    }

    this.toast.success(this.i18n.translate('shared.notification.success'));
    await this.load(false);
    return 'done';
  };

  constructor() {
    const onVisibility = () => {
      if (typeof document !== 'undefined' && !document.hidden && this.alive && this.autoRefresh()) {
        void this.load(false);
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
    });

    void this.load(true).then(() => this.schedulePoll());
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
          await this.load(false);
        }
        this.schedulePoll();
      }, POLL_INTERVAL_MS)
    );
  }

  /** 被更新的一次读取顶掉时返回 cancelled，不算失败 */
  async load(initial: boolean): Promise<ActionResult> {
    const seq = ++this.fetchSeq;
    if (initial) {
      this.initialLoading.set(true);
    } else {
      this.refreshing.set(true);
    }

    try {
      const raw = await this.http.get('device/corridors', undefined, monitorRead);
      if (!this.alive || seq !== this.fetchSeq) return 'cancelled';
      const snap = normalizeCorridorSnapshot(raw);
      this.snapshot.set(snap);
      this.apiUnsupported.set(false);
      this.loadError.set(false);
      this.lastSyncAt.set(Date.now());

      if (!this.portInitialized && snap.ports.length) {
        this.portInitialized = true;
        // 默认选中首个有问题的出入口；全通则选第一个
        const preferred =
          snap.ports.find(p => p.status === 'blocked') ??
          snap.ports.find(p => p.status === 'unhealthy') ??
          snap.ports.find(p => p.status === 'degraded') ??
          snap.ports[0];
        this.selectedPortId.set(preferred.portId);
        this.selectedRouteId.set(pickDefaultEdge(preferred)?.routeId ?? null);
      }
      return 'done';
    } catch (err: any) {
      if (!this.alive || seq !== this.fetchSeq) return 'cancelled';
      const status = Number(err?.status);
      if ([404, 405, 501].includes(status)) {
        this.apiUnsupported.set(true);
        this.loadError.set(false);
      } else {
        this.loadError.set(true);
      }
      return 'failed';
    } finally {
      if (this.alive && seq === this.fetchSeq) {
        this.initialLoading.set(false);
        this.refreshing.set(false);
      }
    }
  }

  toggleAutoRefresh(): void {
    const next = !this.autoRefresh();
    this.autoRefresh.set(next);
    if (next) {
      void this.load(false);
      this.schedulePoll();
    } else if (this.pollTimer) {
      clearTimeout(this.pollTimer);
      this.pollTimer = null;
    }
  }

  private resetSvgScroll(): void {
    const el = this.svgWrap()?.nativeElement;
    if (el) {
      el.scrollTop = 0;
      el.scrollLeft = 0;
    }
  }

  selectPort(portId: string | null): void {
    if (!portId) return;
    this.selectedPortId.set(portId);
    this.expandAll.set(false);
    this.focusedLayerId.set(null);
    const port = this.ports().find(p => p.portId === portId);
    this.selectedRouteId.set(port ? (pickDefaultEdge(port)?.routeId ?? null) : null);
    this.resetSvgScroll();
  }

  toggleExpandAll(): void {
    this.expandAll.update(v => !v);
    this.focusedLayerId.set(null);
    this.resetSvgScroll();
  }

  onEdgeClick(edge: MindmapEdge): void {
    if (edge.routeId == null) {
      if (edge.key === 'edge:summary') {
        this.expandAll.set(true);
        this.resetSvgScroll();
      }
      return;
    }
    this.selectedRouteId.set(edge.routeId);
  }

  setPortFilter(val: string | null): void {
    this.portFilter.set(val === 'abnormal' ? 'abnormal' : 'all');
  }

  onPortQueryChange(val: string): void {
    this.portQuery.set(val ?? '');
  }

  portRailMeta(port: CorridorPortView): string {
    if (port.status === 'blocked' || port.status === 'unhealthy') {
      return this.i18n.translate(`${this.key}status.${port.status}`);
    }
    if (port.problemLayers > 0) {
      return this.i18n.translate(`${this.key}portProblemCount`, { count: port.problemLayers });
    }
    if (port.status === 'degraded') {
      return this.i18n.translate(`${this.key}status.degraded`);
    }
    return `${port.clearLayers}/${port.layers.length}`;
  }

  abnormalLayerHint(item: CorridorAbnormalEdgeItem): string {
    if (item.edge.isShared) return this.i18n.translate(`${this.key}sharedBadge`);
    if (item.layerLabels.length === 1) return item.layerLabels[0];
    if (item.layerLabels.length > 1) return `${item.layerLabels[0]} +${item.layerLabels.length - 1}`;
    return '';
  }

  selectAbnormalEdge(item: CorridorAbnormalEdgeItem): void {
    // 选中的段不在当前所看楼层上时，回到汇总视图，保证图上看得到它
    const focused = this.focusedLayer();
    if (focused && !item.edge.isShared && !item.layerLabels.includes(focused.label)) {
      this.focusedLayerId.set(null);
    }
    this.selectedRouteId.set(item.edge.routeId);
  }

  /** 导图只看这一层；再点同一层恢复汇总视图 */
  toggleLayerFocus(layer: CorridorLayerView): void {
    this.resetSvgScroll();
    if (this.focusedLayer()?.lanewayId === layer.lanewayId) {
      this.focusedLayerId.set(null);
      const port = this.activePort();
      this.selectedRouteId.set(port ? (pickDefaultEdge(port)?.routeId ?? null) : null);
      return;
    }
    this.focusedLayerId.set(layer.lanewayId);
    const edges = layer.branches.flatMap(b => b.edges);
    const pick =
      edges.find(e => e.status === 'disabled') ??
      edges.find(e => e.status === 'unhealthy') ??
      edges[0];
    if (pick) this.selectedRouteId.set(pick.routeId);
  }

  onNodeClick(node: MindmapNode): void {
    if (node.kind === 'summary') {
      this.expandAll.set(true);
      this.resetSvgScroll();
      return;
    }
    const port = this.activePort();
    if (!port || !node.deviceId) return;
    // 优先选中关联该节点的异常边，否则选第一条关联边
    const focused = this.focusedLayer();
    const layers = focused ? [focused] : port.layers;
    const edges = [...port.trunkEdges, ...layers.flatMap(l => l.branches.flatMap(b => b.edges))];
    const matched = edges.filter(e => e.start === node.deviceId || e.end === node.deviceId);
    const pick =
      matched.find(e => e.status === 'disabled') ??
      matched.find(e => e.status === 'unhealthy') ??
      matched[0];
    if (pick) this.selectedRouteId.set(pick.routeId);
  }

  formatShortTime(iso: string | null | undefined): string {
    if (!iso) return '--';
    return iso.replace('T', ' ').slice(0, 19);
  }

  edgeHistoryText(edge: CorridorEdgeView): string {
    const h = edge.history;
    if (!h) return this.i18n.translate(`${this.key}noHistory`);
    const parts: string[] = [];
    if (h.flagChangedAt) {
      const src =
        h.flagChangeSource === 'device'
          ? `设备 ${h.flagChangeDevice ?? ''} 启停连带`
          : `单段操作${h.flagChangedBy ? ' · ' + h.flagChangedBy : ''}`;
      parts.push(`启停：${this.formatShortTime(h.flagChangedAt)}（${src}）`);
    }
    if (h.healthChangedAt) {
      const st = h.healthChangeState === 'offline' ? '离线' : h.healthChangeState === 'recovered' ? '恢复' : '故障';
      const err = h.healthChangeError ? ` #${h.healthChangeError}` : '';
      parts.push(`健康：${this.formatShortTime(h.healthChangedAt)}（${h.healthChangeDevice ?? ''} ${st}${err}）`);
    }
    return parts.length ? parts.join(' ｜ ') : this.i18n.translate(`${this.key}noHistory`);
  }

  conclusionText(port: CorridorPortView): string {
    const label = portDisplayLabel(port);
    const st = this.i18n.translate(`${this.key}status.${port.status}`);
    if (port.problemLayers > 0) {
      return this.i18n.translate(`${this.key}conclusionWithProblems`, {
        port: label,
        status: st,
        count: port.problemLayers
      });
    }
    if (port.trunkStatus === 'disabled') {
      return `${label}：${st}（${this.i18n.translate(`${this.key}trunkDisabledNote`)}）`;
    }
    if (port.trunkStatus === 'unhealthy') {
      return `${label}：${st}（${this.i18n.translate(`${this.key}trunkUnhealthyNote`)}）`;
    }
    return `${label}：${st}`;
  }
}
