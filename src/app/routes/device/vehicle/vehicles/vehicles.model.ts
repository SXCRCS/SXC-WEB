import type { VehicleRealtimeSnapshot } from '../../device-core/fleet-realtime.store';
import { vehicleDisplayState } from '../../monitor/floor-map';
import type { KernelVehicleSummary, PillTone, TaskWait } from '../../task-center/models/task-center.models';

/** 旧视图接口 GET /api/vehiclesview 返回的单行数据（字段拼写按后端原样保留）。 */
export interface VehiclesViewRow {
  rmsId?: string | number | null;
  currentCell?: string | null;
  realCell?: string | null;
  auto?: number | string | null;
  handStatus?: number | string | null;
  battey?: number | string | null;
  connected?: number | string | null;
  currentLayer?: number | string | null;
  rmsStatus?: number | string | null;
  taskNo?: string | null;
  rmsIp?: string | null;
  port?: number | string | null;
}

export type VehicleStatusKey = 'running' | 'idle' | 'charging' | 'hand' | 'error' | 'offline' | 'disabled';
export type VehicleStatusFilter = 'all' | VehicleStatusKey;
export type VehicleSortField = 'rmsId' | 'layer' | 'battery' | 'status' | '';
export type VehicleBatteryTone = 'high' | 'mid' | 'low' | 'unknown';
export type VehicleEnabledSource = 'kernel' | 'realtime' | 'legacy';

export interface VehicleLedgerRow {
  rmsId: string;
  rmsNo: number | null;
  rmsIp: string;
  port: string;
  endpoint: string;

  /** 融合后的真实启用态（内核接管车优先看 kernel 状态，避免旧视图 connected 未更新导致开关弹回） */
  enabled: boolean;
  enabledSource: VehicleEnabledSource;
  legacyConnected: number | null;
  kernelState: string | null;
  realtimeState: string | null;
  kernelOnline: boolean | null;

  statusKey: VehicleStatusKey;
  tone: PillTone;
  isRunningPulse: boolean;

  layer: number | null;
  currentCell: string;
  realCell: string;

  taskNo: string;
  kernelJobId: string | null;
  kernelRouteId: string | null;
  confirmedStep: number | null;
  grantedStep: number | null;

  battery: number | null;
  batteryTone: VehicleBatteryTone;
  charging: boolean;
  autoAssign: number | null;
  handStatus: number | null;
  loaded: boolean;

  deviceProtocol: 'galaxis' | 'legacy' | 'unknown';
  seqNo: number | null;
  errorText: string;
  errorList: string[];
  hasHardwareFault: boolean;
  instruction: string;
  /** 写在车上的提示（充电去不了、没充上），没有为空 */
  wait: TaskWait | null;
}

export interface VehicleKpis {
  total: number;
  running: number;
  idle: number;
  charging: number;
  hand: number;
  error: number;
  offline: number;
  disabled: number;
  faultOrOffline: number;
}

export interface VehicleFilterCriteria {
  status: VehicleStatusFilter;
  layer: string;
  keyword: string;
  sortField: VehicleSortField;
  sortDir: 'asc' | 'desc';
}

const STATUS_SORT_ORDER: Record<VehicleStatusKey, number> = {
  error: 0,
  running: 1,
  hand: 2,
  charging: 3,
  idle: 4,
  offline: 5,
  disabled: 6
};

const VALID_CELL_RE = /^(\d{1,3})-(\d{1,3})-(\d{1,3})$/;

function cleanStr(val: unknown): string {
  if (val === null || val === undefined) return '';
  return String(val).trim();
}

function intOrNull(val: unknown): number | null {
  if (val === null || val === undefined || val === '') return null;
  const n = Number(val);
  return Number.isInteger(n) ? n : null;
}

export function parseBattery(val: unknown): number | null {
  if (val === null || val === undefined || val === '') return null;
  const n = Number(val);
  if (!Number.isFinite(n)) return null;
  return Math.max(0, Math.min(100, Math.round(n)));
}

export function batteryToneOf(val: number | null): VehicleBatteryTone {
  if (val === null) return 'unknown';
  if (val >= 50) return 'high';
  if (val >= 20) return 'mid';
  return 'low';
}

export function formatEndpoint(ip: string, port: string): string {
  if (!ip) return port ? `:${port}` : '--';
  return port ? `${ip}:${port}` : ip;
}

function layerFromCell(cell: string): number | null {
  const match = VALID_CELL_RE.exec(cell);
  if (!match) return null;
  const tier = Number(match[1]);
  return Number.isInteger(tier) && tier > 0 ? tier : null;
}

function resolveEnabled(
  kernel: KernelVehicleSummary | undefined,
  realtime: VehicleRealtimeSnapshot | undefined,
  view: VehiclesViewRow | undefined
): { enabled: boolean; source: VehicleEnabledSource } {
  const rtState = cleanStr(realtime?.state).toLowerCase();
  if (kernel) {
    if (kernel.enabled === false || kernel.state === 'Maintenance') {
      return { enabled: false, source: 'kernel' };
    }
    if (rtState === 'disabled') {
      return { enabled: false, source: 'realtime' };
    }
    return { enabled: true, source: 'kernel' };
  }
  if (rtState === 'disabled') {
    return { enabled: false, source: 'realtime' };
  }
  const legacyConn = intOrNull(view?.connected);
  if (legacyConn !== null) {
    return { enabled: legacyConn === 1, source: 'legacy' };
  }
  return { enabled: realtime?.enabled ?? false, source: 'realtime' };
}

function resolveStatus(
  enabled: boolean,
  kernel: KernelVehicleSummary | undefined,
  realtime: VehicleRealtimeSnapshot | undefined,
  view: VehiclesViewRow | undefined
): { statusKey: VehicleStatusKey; tone: PillTone } {
  if (!enabled) {
    return { statusKey: 'disabled', tone: 'gray' };
  }

  const rtState = vehicleDisplayState(realtime);
  if (rtState !== 'offline' && rtState !== 'disabled') {
    switch (rtState) {
      case 'error':
        return { statusKey: 'error', tone: 'red' };
      case 'charging':
        return { statusKey: 'charging', tone: 'purple' };
      case 'running':
        return { statusKey: 'running', tone: 'green' };
      case 'hand':
      case 'warning':
      case 'wait':
      case 'pause':
        return { statusKey: 'hand', tone: 'orange' };
      case 'idle':
        return { statusKey: 'idle', tone: 'blue' };
      default:
        break;
    }
  }

  if (kernel && kernel.online) {
    switch (kernel.state) {
      case 'Fault':
        return { statusKey: 'error', tone: 'red' };
      case 'Working':
        return { statusKey: 'running', tone: 'green' };
      case 'Locating':
        return { statusKey: 'idle', tone: 'cyan' };
      case 'Idle':
        return { statusKey: 'idle', tone: 'blue' };
      default:
        break;
    }
  }

  const rmsStatus = intOrNull(view?.rmsStatus);
  if (rmsStatus === 30) return { statusKey: 'error', tone: 'red' };
  if (rmsStatus === 2) return { statusKey: 'running', tone: 'green' };
  if (rmsStatus === 1) return { statusKey: 'idle', tone: 'blue' };
  return { statusKey: 'offline', tone: 'gray' };
}

function resolveErrorText(raw: Record<string, any> | undefined): string {
  if (!raw?.['ErrorText'] || !Number(raw['WarnType'])) return '';
  const text = cleanStr(raw['ErrorText']);
  const total = cleanStr(raw['FaultCodeTotal']);
  return total ? `${total} ${text}` : text;
}

function resolveErrorList(raw: Record<string, any> | undefined): string[] {
  const source = raw?.['ErrorList'];
  if (typeof source !== 'string' || !source.trim()) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of source.split(';')) {
    const item = part.trim();
    if (!item || seen.has(item)) continue;
    seen.add(item);
    out.push(item);
  }
  return out;
}

function coordToCell(raw: Record<string, any> | undefined): string {
  if (!raw) return '';
  const tier = intOrNull(raw['Tier']);
  const bay = intOrNull(raw['Bay']);
  const row = intOrNull(raw['Row']);
  if (tier && tier > 0 && bay && bay > 0 && row && row > 0) {
    return `${String(tier).padStart(2, '0')}-${String(bay).padStart(2, '0')}-${String(row).padStart(2, '0')}`;
  }
  return '';
}

/**
 * 融合三源数据（vehiclesview 静态台账 + kernel/vehicles 内核调度真源 + FleetRealtimeStore SignalR 实时推送）。
 * 注意：realCell（所谓 PLC 位置）仅做纯文本展示，不做与 currentCell 的差异标橙。
 */
export function fuseVehicles(
  viewRows: readonly VehiclesViewRow[],
  kernelVehicles: readonly KernelVehicleSummary[],
  realtimeMap: Readonly<Record<string, VehicleRealtimeSnapshot>>
): VehicleLedgerRow[] {
  const viewById = new Map<string, VehiclesViewRow>();
  for (const row of viewRows) {
    const id = cleanStr(row?.rmsId);
    if (id) viewById.set(id, row);
  }

  const kernelById = new Map<string, KernelVehicleSummary>();
  for (const kv of kernelVehicles) {
    if (kv && Number.isInteger(kv.rmsId)) {
      kernelById.set(String(kv.rmsId), kv);
    }
  }

  const ids = new Set<string>();
  for (const id of viewById.keys()) ids.add(id);
  for (const id of kernelById.keys()) ids.add(id);
  for (const id of Object.keys(realtimeMap || {})) ids.add(id);

  const result: VehicleLedgerRow[] = [];
  for (const id of ids) {
    const view = viewById.get(id);
    const kernel = kernelById.get(id);
    const realtime = realtimeMap?.[id];
    const raw = realtime?.raw ?? {};

    const { enabled, source: enabledSource } = resolveEnabled(kernel, realtime, view);
    const { statusKey, tone } = resolveStatus(enabled, kernel, realtime, view);

    const rmsIp = cleanStr(view?.rmsIp) || cleanStr(raw['rmsIp']);
    const port = cleanStr(view?.port ?? raw['port']);

    const currentCell =
      cleanStr(raw['currentCell']) ||
      coordToCell(raw) ||
      cleanStr(kernel?.currentCell) ||
      cleanStr(view?.currentCell);
    const realCell = cleanStr(view?.realCell) || cleanStr(raw['realCell']);

    const layer =
      intOrNull(raw['Tier']) ??
      layerFromCell(currentCell) ??
      (kernel?.tier && kernel.tier > 0 ? kernel.tier : null) ??
      intOrNull(view?.currentLayer);

    const battery = parseBattery(raw['BatteryStatus'] ?? view?.battey);
    const chargeFlag = intOrNull(raw['ChargeStatus']);
    const charging = chargeFlag === 1 || statusKey === 'charging';

    const kernelJobId = kernel?.jobId ? cleanStr(kernel.jobId) : null;
    const taskNo = kernelJobId || cleanStr(view?.taskNo);

    const errorText = resolveErrorText(raw);
    const errorList = resolveErrorList(raw);
    const hasHardwareFault = statusKey === 'error' || !!errorText || errorList.length > 0;

    const deviceProtocol: VehicleLedgerRow['deviceProtocol'] =
      raw['deviceType'] === 1 || raw['deviceType'] === '1'
        ? 'galaxis'
        : view || kernel || realtime
          ? 'legacy'
          : 'unknown';

    const rawSeq = intOrNull(raw['seqNo']);
    const seqNo = rawSeq !== null && rawSeq >= 0 ? rawSeq : null;

    result.push({
      rmsId: id,
      rmsNo: intOrNull(id),
      rmsIp,
      port,
      endpoint: formatEndpoint(rmsIp, port),
      enabled,
      enabledSource,
      legacyConnected: intOrNull(view?.connected),
      kernelState: kernel?.state ?? null,
      realtimeState: cleanStr(realtime?.state) || null,
      kernelOnline: kernel ? kernel.online : null,
      statusKey,
      tone,
      isRunningPulse: statusKey === 'running' || statusKey === 'charging',
      layer: layer !== null && layer > 0 ? layer : null,
      currentCell,
      realCell,
      taskNo,
      kernelJobId,
      kernelRouteId: kernel?.routeId ? cleanStr(kernel.routeId) : null,
      confirmedStep: kernel?.confirmedStep ?? null,
      grantedStep: kernel?.grantedStep ?? null,
      battery,
      batteryTone: batteryToneOf(battery),
      charging,
      autoAssign: intOrNull(view?.auto),
      handStatus: intOrNull(view?.handStatus),
      loaded: !!realtime?.loaded,
      deviceProtocol,
      seqNo,
      errorText,
      errorList,
      hasHardwareFault,
      instruction: cleanStr(raw['instruction']),
      wait: kernel?.wait ?? null
    });
  }

  return result.sort((a, b) => a.rmsId.localeCompare(b.rmsId, undefined, { numeric: true }));
}

export function computeVehicleKpis(rows: readonly VehicleLedgerRow[]): VehicleKpis {
  const kpis: VehicleKpis = {
    total: rows.length,
    running: 0,
    idle: 0,
    charging: 0,
    hand: 0,
    error: 0,
    offline: 0,
    disabled: 0,
    faultOrOffline: 0
  };
  for (const row of rows) {
    if (row.statusKey === 'running') kpis.running++;
    else if (row.statusKey === 'idle') kpis.idle++;
    else if (row.statusKey === 'charging') kpis.charging++;
    else if (row.statusKey === 'hand') kpis.hand++;
    else if (row.statusKey === 'error') kpis.error++;
    else if (row.statusKey === 'offline') kpis.offline++;
    else if (row.statusKey === 'disabled') kpis.disabled++;
  }
  kpis.faultOrOffline = kpis.error + kpis.offline;
  return kpis;
}

export function extractVehicleLayers(rows: readonly VehicleLedgerRow[]): number[] {
  const set = new Set<number>();
  for (const row of rows) {
    if (row.layer !== null && row.layer > 0) set.add(row.layer);
  }
  return [...set].sort((a, b) => a - b);
}

function matchesAllTokens(fields: readonly string[], query: string): boolean {
  const tokens = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!tokens.length) return true;
  return tokens.every(token => fields.some(field => field.toLowerCase().includes(token)));
}

export function filterAndSortVehicles(
  rows: readonly VehicleLedgerRow[],
  filter: VehicleFilterCriteria
): VehicleLedgerRow[] {
  const layerNum = filter.layer ? Number(filter.layer) : null;

  const filtered = rows.filter(row => {
    if (filter.status !== 'all' && row.statusKey !== filter.status) {
      return false;
    }

    if (layerNum !== null && Number.isInteger(layerNum) && row.layer !== layerNum) {
      return false;
    }

    if (filter.keyword.trim()) {
      const hit = matchesAllTokens(
        [
          row.rmsId,
          row.currentCell,
          row.realCell,
          row.taskNo,
          row.kernelRouteId ?? '',
          row.rmsIp,
          row.port,
          row.layer ? `${row.layer}f` : '',
          row.errorText,
          ...row.errorList
        ],
        filter.keyword
      );
      if (!hit) return false;
    }

    return true;
  });

  if (!filter.sortField) return filtered;

  const dir = filter.sortDir === 'desc' ? -1 : 1;
  return [...filtered].sort((a, b) => {
    let cmp = 0;
    switch (filter.sortField) {
      case 'rmsId':
        cmp = a.rmsId.localeCompare(b.rmsId, undefined, { numeric: true });
        break;
      case 'layer': {
        const la = a.layer ?? Number.MAX_SAFE_INTEGER;
        const lb = b.layer ?? Number.MAX_SAFE_INTEGER;
        cmp = la - lb || a.rmsId.localeCompare(b.rmsId, undefined, { numeric: true });
        break;
      }
      case 'battery': {
        const ba = a.battery ?? -1;
        const bb = b.battery ?? -1;
        cmp = ba - bb || a.rmsId.localeCompare(b.rmsId, undefined, { numeric: true });
        break;
      }
      case 'status':
        cmp =
          STATUS_SORT_ORDER[a.statusKey] - STATUS_SORT_ORDER[b.statusKey] ||
          a.rmsId.localeCompare(b.rmsId, undefined, { numeric: true });
        break;
    }
    return cmp * dir;
  });
}
