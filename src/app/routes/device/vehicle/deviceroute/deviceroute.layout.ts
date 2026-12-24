import type {
  CorridorEdgeStatus,
  CorridorEdgeView,
  CorridorLayerView,
  CorridorNodeStatus,
  CorridorNodeView,
  CorridorPortView
} from './deviceroute.model';

export interface MindmapNode {
  key: string;
  label: string;
  deviceId: string | null;
  kind: 'laneway' | 'summary' | 'branch' | 'trunk';
  status: CorridorNodeStatus;
  x: number;
  y: number;
  w: number;
  h: number;
  reasonText: string | null;
}

export interface MindmapEdge {
  key: string;
  routeId: number | null;
  start: string;
  end: string;
  status: CorridorEdgeStatus;
  isShared: boolean;
  d: string;
  edge: CorridorEdgeView | null;
}

export interface MindmapLayout {
  width: number;
  height: number;
  nodes: MindmapNode[];
  edges: MindmapEdge[];
}

const NODE_H = 28;
const LANE_W = 112;
const BRANCH_W = 76;
const TRUNK_W = 76;
const ROW_GAP = 8;
const GROUP_GAP = 14;
const COL_GAP = 32;
const PAD_X = 14;
const PAD_Y = 16;

function bezier(x1: number, y1: number, x2: number, y2: number): string {
  const dx = Math.max(22, Math.abs(x2 - x1) * 0.5);
  const cx1 = x1 + (x2 >= x1 ? dx : -dx);
  const cx2 = x2 - (x2 >= x1 ? dx : -dx);
  return `M ${x1} ${y1} C ${cx1} ${y1}, ${cx2} ${y2}, ${x2} ${y2}`;
}

/** 汇总节点“正常 N 层”专用圆角折线：严格在干线与分支列之间的空隙折下，避免斜线穿过中间节点框 */
function summaryPath(x1: number, y1: number, x2: number, y2: number, isOutbound: boolean): string {
  const dy = y2 - y1;
  if (Math.abs(dy) < 1) return bezier(x1, y1, x2, y2);
  const dir = dy > 0 ? 1 : -1;
  const elbowX = isOutbound ? x2 - COL_GAP * 0.5 : x1 + COL_GAP * 0.5;
  const r = Math.min(10, Math.abs(dy) / 2, COL_GAP * 0.3);
  if (isOutbound) {
    return `M ${x1} ${y1} L ${elbowX - r} ${y1} Q ${elbowX} ${y1} ${elbowX} ${y1 + dir * r} L ${elbowX} ${y2 - dir * r} Q ${elbowX} ${y2} ${elbowX + r} ${y2} L ${x2} ${y2}`;
  }
  return `M ${x1} ${y1} L ${elbowX - r} ${y1} Q ${elbowX} ${y1} ${elbowX} ${y1 + dir * r} L ${elbowX} ${y2 - dir * r} Q ${elbowX} ${y2} ${elbowX + r} ${y2} L ${x2} ${y2}`;
}

function worstEdgeStatus(a: CorridorEdgeStatus, b: CorridorEdgeStatus): CorridorEdgeStatus {
  if (a === 'disabled' || b === 'disabled') return 'disabled';
  if (a === 'unhealthy' || b === 'unhealthy') return 'unhealthy';
  return 'ok';
}

/**
 * 纯 TS 思维导图式 SVG 布局计算器：
 * - 出库：左（展开异常巷道 + 正常汇总）→ 中（各巷道非共用备选节点）→ 右（共用干线一次画完，终点在最右）
 * - 入库：左（共用干线一次画完，起点在最左）→ 中（各巷道非共用备选节点）→ 右（展开异常巷道 + 正常汇总）
 */
export function buildMindmapLayout(
  port: CorridorPortView,
  expandAll: boolean,
  focusedLayer: CorridorLayerView | null
): MindmapLayout {
  const isOutbound = port.direction === 'outbound';
  const trunkNodes = port.trunkNodes;
  const trunkEdges = port.trunkEdges;
  const trunkIds = new Set(trunkNodes.map(n => n.deviceId));

  // 默认只展开有自身问题的巷道；共用段故障时各层 HasOwnIssue=false，全部折叠成一行“正常 N 层”
  const shownLayers: CorridorLayerView[] = [];
  const collapsedLayers: CorridorLayerView[] = [];
  if (focusedLayer) {
    // 只看某一层：其余楼层既不展开也不汇总，图上只剩这一层到出入口的路线
    shownLayers.push(focusedLayer);
  } else {
    for (const lv of port.layers) {
      if (expandAll || lv.hasOwnIssue) shownLayers.push(lv);
      else collapsedLayers.push(lv);
    }
  }

  // 计算每条展开巷道的非共用节点深度（最大列数）
  const stripBranchNodes = (nodes: CorridorNodeView[]) =>
    nodes.filter(n => !trunkIds.has(n.deviceId));

  let maxBranchDepth = 0;
  for (const lv of shownLayers) {
    for (const br of lv.branches) {
      const inner = stripBranchNodes(br.nodes).filter(n => n.deviceId !== lv.lanewayId);
      if (inner.length > maxBranchDepth) maxBranchDepth = inner.length;
    }
  }

  const branchCols = Math.max(1, maxBranchDepth);
  const trunkCount = Math.max(1, trunkNodes.length);

  // 为所有展开巷道和折叠汇总行分配纵向 y 坐标
  let cursorY = PAD_Y;
  const layerBlocks: { layer: CorridorLayerView; centerY: number; branchRows: { y: number; brIndex: number }[] }[] = [];

  for (const lv of shownLayers) {
    const count = Math.max(1, lv.branches.length);
    const startY = cursorY;
    const branchRows: { y: number; brIndex: number }[] = [];
    for (let i = 0; i < count; i++) {
      const y = startY + i * (NODE_H + ROW_GAP);
      branchRows.push({ y, brIndex: i });
    }
    const blockH = count * NODE_H + (count - 1) * ROW_GAP;
    layerBlocks.push({ layer: lv, centerY: startY + blockH / 2 - NODE_H / 2, branchRows });
    cursorY = startY + blockH + GROUP_GAP;
  }

  let summaryRowY: number | null = null;
  if (collapsedLayers.length > 0) {
    summaryRowY = cursorY;
    cursorY += NODE_H + GROUP_GAP;
  }

  const totalH = Math.max(120, cursorY - GROUP_GAP + PAD_Y);
  const trunkCenterY = totalH / 2 - NODE_H / 2;
  if (shownLayers.length === 0 && collapsedLayers.length > 0) {
    summaryRowY = trunkCenterY;
  }

  // 计算各列 X 坐标
  const trunkWTotal = trunkCount * TRUNK_W + (trunkCount - 1) * COL_GAP;
  const branchWTotal = branchCols * BRANCH_W + (branchCols - 1) * COL_GAP;

  let laneX: number;
  let branchStartX: number;
  let trunkStartX: number;
  let totalW: number;

  if (isOutbound) {
    laneX = PAD_X;
    branchStartX = laneX + LANE_W + COL_GAP;
    trunkStartX = branchStartX + branchWTotal + COL_GAP;
    totalW = trunkStartX + trunkWTotal + PAD_X;
  } else {
    trunkStartX = PAD_X;
    branchStartX = trunkStartX + trunkWTotal + COL_GAP;
    laneX = branchStartX + branchWTotal + COL_GAP;
    totalW = laneX + LANE_W + PAD_X;
  }

  const nodes: MindmapNode[] = [];
  const edges: MindmapEdge[] = [];

  // 1. 绘制共用干线节点与边（只画一次）
  for (let i = 0; i < trunkNodes.length; i++) {
    const n = trunkNodes[i];
    const x = trunkStartX + i * (TRUNK_W + COL_GAP);
    nodes.push({
      key: `trunk:${n.deviceId}`,
      label: n.displayName?.trim() || n.deviceId,
      deviceId: n.deviceId,
      kind: 'trunk',
      status: n.status,
      x,
      y: trunkCenterY,
      w: TRUNK_W,
      h: NODE_H,
      reasonText: n.reasonText
    });

    if (i < trunkEdges.length) {
      const e = trunkEdges[i];
      edges.push({
        key: `edge:${e.routeId}`,
        routeId: e.routeId,
        start: e.start,
        end: e.end,
        status: e.status,
        isShared: true,
        d: bezier(x + TRUNK_W, trunkCenterY + NODE_H / 2, x + TRUNK_W + COL_GAP, trunkCenterY + NODE_H / 2),
        edge: e
      });
    }
  }

  // 与分支汇聚/分叉连接的干线锚点
  const trunkAnchorX = isOutbound ? trunkStartX : trunkStartX + (trunkCount - 1) * (TRUNK_W + COL_GAP) + TRUNK_W;
  const trunkAnchorY = trunkCenterY + NODE_H / 2;

  // 2. 绘制折叠的“正常 N 层”汇总行
  if (summaryRowY !== null && collapsedLayers.length > 0) {
    const label = `正常 ${collapsedLayers.length} 层`;
    const sumNode: MindmapNode = {
      key: 'summary:normal',
      label,
      deviceId: null,
      kind: 'summary',
      status: collapsedLayers.some(l => l.hasManual) ? 'manual' : 'ok',
      x: laneX,
      y: summaryRowY,
      w: LANE_W,
      h: NODE_H,
      reasonText: '点击展开全部楼层'
    };
    nodes.push(sumNode);

    const sy = summaryRowY + NODE_H / 2;
    const d = isOutbound
      ? summaryPath(laneX + LANE_W, sy, trunkAnchorX, trunkAnchorY, true)
      : summaryPath(trunkAnchorX, trunkAnchorY, laneX, sy, false);
    edges.push({
      key: 'edge:summary',
      routeId: null,
      start: isOutbound ? label : trunkNodes[trunkNodes.length - 1]?.deviceId ?? '',
      end: isOutbound ? trunkNodes[0]?.deviceId ?? '' : label,
      status: 'ok',
      isShared: false,
      d,
      edge: null
    });
  }

  // 3. 绘制每个展开巷道及其备选分支
  for (const block of layerBlocks) {
    const lv = block.layer;
    // 按巷道整体状态着色：全部禁用=红，部分受限或只剩故障路=橙，全通=绿/手动
    const laneNodeStatus: CorridorNodeStatus =
      lv.status === 'blocked'
        ? 'disabled'
        : lv.status !== 'clear'
          ? 'unhealthy'
          : lv.hasManual
            ? 'manual'
            : 'ok';

    const laneNode: MindmapNode = {
      key: `lane:${lv.lanewayId}`,
      label: lv.label,
      deviceId: lv.lanewayId,
      kind: 'laneway',
      status: laneNodeStatus,
      x: laneX,
      y: block.centerY,
      w: LANE_W,
      h: NODE_H,
      reasonText: `${lv.label} · 通畅 ${lv.availableBranches}/${lv.totalBranches}`
    };
    nodes.push(laneNode);

    for (const row of block.branchRows) {
      const br = lv.branches[row.brIndex];
      if (!br) continue;

      const innerNodes = stripBranchNodes(br.nodes).filter(n => n.deviceId !== lv.lanewayId);
      const findEdge = (s: string, e: string) => br.edges.find(ed => ed.start === s && ed.end === e) ?? null;

      if (!innerNodes.length) {
        const laneY = block.centerY + NODE_H / 2;
        const firstEdge = br.edges[0] ?? null;
        const d = isOutbound
          ? bezier(laneX + LANE_W, laneY, trunkAnchorX, trunkAnchorY)
          : bezier(trunkAnchorX, trunkAnchorY, laneX, laneY);
        edges.push({
          key: `edge:${lv.lanewayId}:${row.brIndex}:direct`,
          routeId: firstEdge?.routeId ?? null,
          start: firstEdge?.start ?? lv.lanewayId,
          end: firstEdge?.end ?? '',
          status: firstEdge?.status ?? 'ok',
          isShared: false,
          d,
          edge: firstEdge
        });
        continue;
      }

      // 构建分支节点坐标（出库：巷道在左→内节点从左到右→干线在右；入库：干线在左→内节点从左到右→巷道在右）
      const placed: MindmapNode[] = [];
      for (let i = 0; i < innerNodes.length; i++) {
        const n = innerNodes[i];
        const colIdx = isOutbound ? i : i;
        const x = branchStartX + colIdx * (BRANCH_W + COL_GAP);
        const nodeObj: MindmapNode = {
          key: `br:${lv.lanewayId}:${row.brIndex}:${n.deviceId}`,
          label: n.displayName?.trim() || n.deviceId,
          deviceId: n.deviceId,
          kind: 'branch',
          status: n.status,
          x,
          y: row.y,
          w: BRANCH_W,
          h: NODE_H,
          reasonText: n.reasonText
        };
        placed.push(nodeObj);
        nodes.push(nodeObj);
      }

      // 连接分支首段
      if (isOutbound) {
        const eFirst = findEdge(lv.lanewayId, innerNodes[0].deviceId);
        edges.push({
          key: `edge:${lv.lanewayId}:${row.brIndex}:0`,
          routeId: eFirst?.routeId ?? null,
          start: lv.lanewayId,
          end: innerNodes[0].deviceId,
          status: eFirst?.status ?? (placed[0].status === 'disabled' ? 'disabled' : placed[0].status === 'unhealthy' ? 'unhealthy' : 'ok'),
          isShared: false,
          d: bezier(laneX + LANE_W, block.centerY + NODE_H / 2, placed[0].x, placed[0].y + NODE_H / 2),
          edge: eFirst
        });
      } else {
        const tLast = trunkNodes[trunkNodes.length - 1]?.deviceId ?? '';
        const eFirst = findEdge(tLast, innerNodes[0].deviceId);
        edges.push({
          key: `edge:${lv.lanewayId}:${row.brIndex}:0`,
          routeId: eFirst?.routeId ?? null,
          start: tLast,
          end: innerNodes[0].deviceId,
          status: eFirst?.status ?? (placed[0].status === 'disabled' ? 'disabled' : placed[0].status === 'unhealthy' ? 'unhealthy' : 'ok'),
          isShared: false,
          d: bezier(trunkAnchorX, trunkAnchorY, placed[0].x, placed[0].y + NODE_H / 2),
          edge: eFirst
        });
      }

      // 连接分支内部节点
      for (let i = 0; i < placed.length - 1; i++) {
        const a = placed[i];
        const b = placed[i + 1];
        const eMid = findEdge(a.deviceId!, b.deviceId!);
        edges.push({
          key: `edge:${lv.lanewayId}:${row.brIndex}:mid:${i}`,
          routeId: eMid?.routeId ?? null,
          start: a.deviceId!,
          end: b.deviceId!,
          status: eMid?.status ?? worstEdgeStatus(
            a.status === 'disabled' ? 'disabled' : a.status === 'unhealthy' ? 'unhealthy' : 'ok',
            b.status === 'disabled' ? 'disabled' : b.status === 'unhealthy' ? 'unhealthy' : 'ok'
          ),
          isShared: false,
          d: bezier(a.x + a.w, a.y + NODE_H / 2, b.x, b.y + NODE_H / 2),
          edge: eMid
        });
      }

      // 连接分支末段
      const lastPlaced = placed[placed.length - 1];
      if (isOutbound) {
        const tFirst = trunkNodes[0]?.deviceId ?? '';
        const eLast = findEdge(lastPlaced.deviceId!, tFirst);
        edges.push({
          key: `edge:${lv.lanewayId}:${row.brIndex}:end`,
          routeId: eLast?.routeId ?? null,
          start: lastPlaced.deviceId!,
          end: tFirst,
          status: eLast?.status ?? 'ok',
          isShared: false,
          d: bezier(lastPlaced.x + lastPlaced.w, lastPlaced.y + NODE_H / 2, trunkAnchorX, trunkAnchorY),
          edge: eLast
        });
      } else {
        const eLast = findEdge(lastPlaced.deviceId!, lv.lanewayId);
        edges.push({
          key: `edge:${lv.lanewayId}:${row.brIndex}:end`,
          routeId: eLast?.routeId ?? null,
          start: lastPlaced.deviceId!,
          end: lv.lanewayId,
          status: eLast?.status ?? 'ok',
          isShared: false,
          d: bezier(lastPlaced.x + lastPlaced.w, lastPlaced.y + NODE_H / 2, laneX, block.centerY + NODE_H / 2),
          edge: eLast
        });
      }
    }
  }

  return { width: totalW, height: totalH, nodes, edges };
}
