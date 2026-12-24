/** 后端 GET /api/device/corridors 只读快照模型（完全由 T_DEVICE_ROUTE + T_DEVICE_MAIN 推导） */
export type CorridorDirection = 'inbound' | 'outbound';
export type CorridorRole = 'inbound' | 'emptyInbound' | 'outbound';
/** 部分受限：还有正常的路；故障/离线：只剩故障或离线的路，派单仍会走；已禁用：所有路都被禁用，派单走不了 */
export type CorridorPortStatus = 'clear' | 'degraded' | 'unhealthy' | 'blocked';
export type CorridorEdgeStatus = 'ok' | 'unhealthy' | 'disabled';
export type CorridorNodeStatus = 'ok' | 'manual' | 'unhealthy' | 'disabled';

export interface CorridorEdgeHistoryView {
  flagChangedAt: string | null;
  flagChangeSource: string | null;
  flagChangedBy: string | null;
  flagChangeDevice: string | null;
  healthChangedAt: string | null;
  healthChangeDevice: string | null;
  healthChangeState: string | null;
  healthChangeError: number | null;
}

export interface CorridorNodeView {
  deviceId: string;
  displayName: string | null;
  deviceType: string;
  state: string;
  enabled: boolean;
  errorCode: number;
  status: CorridorNodeStatus;
  reasonCode: string | null;
  reasonText: string | null;
}

export interface CorridorEdgeView {
  routeId: number;
  start: string;
  end: string;
  enabled: boolean;
  healthy: boolean;
  isShared: boolean;
  status: CorridorEdgeStatus;
  reasonCode: string | null;
  reasonText: string | null;
  history: CorridorEdgeHistoryView | null;
}

export interface CorridorIssueView {
  kind: 'device' | 'route' | string;
  targetId: string;
  severity: 'disabled' | 'unhealthy' | 'warning' | string;
  reasonCode: string;
  message: string;
  errorCode?: number | null;
  routeId?: number | null;
}

export interface CorridorBranchView {
  label: string;
  status: 'clear' | 'unhealthy' | 'disabled';
  hasManual: boolean;
  nodes: CorridorNodeView[];
  edges: CorridorEdgeView[];
  issues: CorridorIssueView[];
}

export interface CorridorLayerView {
  layer: number | null;
  lanewayId: string;
  label: string;
  status: CorridorPortStatus;
  hasManual: boolean;
  hasOwnIssue: boolean;
  availableBranches: number;
  totalBranches: number;
  branches: CorridorBranchView[];
}

export interface CorridorPortView {
  portId: string;
  displayName: string | null;
  direction: CorridorDirection;
  role: CorridorRole;
  portLayer: number | null;
  scannerId: string | null;
  status: CorridorPortStatus;
  trunkStatus: CorridorEdgeStatus;
  hasManual: boolean;
  clearLayers: number;
  degradedLayers: number;
  unhealthyLayers: number;
  blockedLayers: number;
  problemLayers: number;
  normalLayers: number;
  trunkNodes: CorridorNodeView[];
  trunkEdges: CorridorEdgeView[];
  trunkIssues: CorridorIssueView[];
  layers: CorridorLayerView[];
}

export interface CorridorSummary {
  totalPorts: number;
  inboundPorts: number;
  outboundPorts: number;
  clearPorts: number;
  degradedPorts: number;
  unhealthyPorts: number;
  blockedPorts: number;
  manualPorts: number;
}

export interface RouteCorridorSnapshot {
  generatedAtUtc: string;
  summary: CorridorSummary;
  ports: CorridorPortView[];
}

export function portStatusTone(status: CorridorPortStatus): 'green' | 'orange' | 'red' {
  if (status === 'blocked') return 'red';
  return status === 'clear' ? 'green' : 'orange';
}

export function edgeStatusTone(status: CorridorEdgeStatus): 'green' | 'orange' | 'red' {
  return status === 'ok' ? 'green' : status === 'disabled' ? 'red' : 'orange';
}

export function portDisplayLabel(port: CorridorPortView): string {
  if (port.displayName?.trim()) return port.displayName.trim();
  const dirText = port.direction === 'outbound' ? '出库' : port.role === 'emptyInbound' ? '空托盘入库' : '入库';
  return `${port.portId} ${dirText}`;
}

export function normalizeCorridorSnapshot(raw: unknown): RouteCorridorSnapshot {
  const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, any>;
  const ports: CorridorPortView[] = Array.isArray(obj['ports']) ? obj['ports'] : [];
  const s = obj['summary'] && typeof obj['summary'] === 'object' ? obj['summary'] : {};
  return {
    generatedAtUtc: typeof obj['generatedAtUtc'] === 'string' ? obj['generatedAtUtc'] : '',
    summary: {
      totalPorts: Number(s.totalPorts ?? ports.length) || 0,
      inboundPorts: Number(s.inboundPorts ?? ports.filter(p => p.direction === 'inbound').length) || 0,
      outboundPorts: Number(s.outboundPorts ?? ports.filter(p => p.direction === 'outbound').length) || 0,
      clearPorts: Number(s.clearPorts ?? ports.filter(p => p.status === 'clear').length) || 0,
      degradedPorts: Number(s.degradedPorts ?? ports.filter(p => p.status === 'degraded').length) || 0,
      unhealthyPorts: Number(s.unhealthyPorts ?? ports.filter(p => p.status === 'unhealthy').length) || 0,
      blockedPorts: Number(s.blockedPorts ?? ports.filter(p => p.status === 'blocked').length) || 0,
      manualPorts: Number(s.manualPorts ?? ports.filter(p => p.hasManual).length) || 0
    },
    ports
  };
}

/** 挑出某出入口默认选中的线段：优先红禁用 → 其次黄不健康 → 其次干线第一段 → 否则首条分支第一段 */
export function pickDefaultEdge(port: CorridorPortView): CorridorEdgeView | null {
  const allEdges: CorridorEdgeView[] = [...port.trunkEdges];
  for (const layer of port.layers) {
    for (const br of layer.branches) {
      allEdges.push(...br.edges);
    }
  }
  if (!allEdges.length) return null;
  return (
    allEdges.find(e => e.status === 'disabled') ??
    allEdges.find(e => e.status === 'unhealthy') ??
    port.trunkEdges[0] ??
    allEdges[0]
  );
}

export interface CorridorAbnormalEdgeItem {
  edge: CorridorEdgeView;
  layerLabels: string[];
}

/** 收集当前出入口去重后的全部异常段（先禁用后不健康），供下方异常列表与导图联动 */
export function collectPortAbnormalEdges(port: CorridorPortView): CorridorAbnormalEdgeItem[] {
  const map = new Map<number, { edge: CorridorEdgeView; labels: Set<string> }>();
  const touch = (edge: CorridorEdgeView, layerLabel?: string) => {
    if (edge.status === 'ok') return;
    let entry = map.get(edge.routeId);
    if (!entry) {
      entry = { edge, labels: new Set<string>() };
      map.set(edge.routeId, entry);
    }
    if (layerLabel) entry.labels.add(layerLabel);
  };

  for (const e of port.trunkEdges) touch(e);
  for (const lv of port.layers) {
    for (const br of lv.branches) {
      for (const e of br.edges) touch(e, lv.label);
    }
  }

  return Array.from(map.values())
    .map(item => ({ edge: item.edge, layerLabels: Array.from(item.labels) }))
    .sort((a, b) => {
      const rank = (s: CorridorEdgeStatus) => (s === 'disabled' ? 0 : s === 'unhealthy' ? 1 : 2);
      const diff = rank(a.edge.status) - rank(b.edge.status);
      return diff !== 0 ? diff : a.edge.routeId - b.edge.routeId;
    });
}
