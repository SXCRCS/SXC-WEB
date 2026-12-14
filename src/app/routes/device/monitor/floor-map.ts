export type PickTarget = { kind: 'bin' | 'conveyor' | 'elevator', id: string };
export interface GridPoint { x: number; y: number; }
export interface FloorCell extends GridPoint {
  id: string;
  track: boolean;
  charging: boolean;
  /** 邻格自动贯通的 2D 双母轨 SVG 路径（与 3D 方案 B 同步） */
  rails?: string;
  /** 货位区块外角纤细立柱 SVG 路径（仅外角格存在） */
  posts?: string;
}
export interface FloorEquipment extends GridPoint {
  id: string;
  kind: 'conveyor' | 'elevator';
  width: number;
  height: number;
  pickByCell: boolean;
  data: any;
}
export interface FloorMap {
  tier: number;
  original: boolean;
  width: number;
  height: number;
  cells: Map<string, FloorCell>;
  equipment: FloorEquipment[];
}
export interface FloorVehicle extends GridPoint {
  id: string;
  cell: string;
  loaded: boolean;
  state: string;
}
export const pitch = 40;
/** 车号字号（40×40 格坐标，等宽字约 .55em），长车号自动缩小；平面图与透视图共用 */
export function carFont(id: string, max = 14): number {
  return Math.min(max, Math.floor(10 * 20.5 / (.55 * id.length)) / 10);
}
const pad = (n: number) => String(n).padStart(2, '0');
// 监控展示车辆上报的状态。enabled 只控制操作按钮，不能把在线空闲车显示为停用。
export function vehicleDisplayState(data: { state?: string } | null | undefined): string {
  return data?.state?.trim().toLowerCase() || 'offline';
}

export function cellId(tier: number, bay: number, row: number): string {
  return [tier, bay, row].map(pad).join('-');
}

// 现场格码一直是层-列-排。只在投影到屏幕时逆时针旋转，排向右，列向上。
export function buildFloor(layout: any, index: number, device: (id: string) => any, original = false): FloorMap | null {
  const tier = index + 1;
  const step = layout?.axis?.step || 11;
  const cells = new Map<string, FloorCell>();
  const equipment: FloorEquipment[] = [];
  let rows = 0, bays = 0;
  // 使用全库的共同外框，楼层间仅更换内容，不改变格距或设备锚点。
  for (const ranges of [...(layout.stock || []), ...(layout.track || [])]) {
    for (const [, , row, bay] of ranges || []) {
      rows = Math.max(rows, row);
      bays = Math.max(bays, bay);
    }
  }
  const put = (bay: number, row: number, track: boolean): FloorCell => {
    const id = cellId(tier, bay, row);
    if (!cells.has(id)) {
      rows = Math.max(rows, row);
      bays = Math.max(bays, bay);
      cells.set(id, { id, x: row, y: bay, track, charging: false });
    }
    return cells.get(id);
  };
  for (const kind of ['stock', 'track']) {
    for (const [r, b, lastRow, lastBay] of layout?.[kind]?.[index] || []) {
      for (let row = r; row <= lastRow; row++) {
        for (let bay = b; bay <= lastBay; bay++) put(bay, row, kind === 'track');
      }
    }
  }
  if (!cells.size) return null;
  const onLayer = (item: any) => ((item.layer ?? 0) & (1 << index)) !== 0;
  for (const item of layout.device || []) {
    if (!['conveyor', 'elevator'].includes(item.type)) continue;
    const bay = Math.round(item.pos.x / step), row = Math.round(item.pos.y / step);
    const w = Math.max(1, Math.round(item.size.y / step));
    const h = Math.max(1, Math.round(item.size.x / step));
    if (bay < 1 || row < 1) continue;
    rows = Math.max(rows, row + w - 1);
    bays = Math.max(bays, bay + h - 1);
    if (!onLayer(item)) continue;
    for (let x = row; x < row + w; x++) {
      for (let y = bay; y < bay + h; y++) put(y, x, true);
    }
    equipment.push({
      id: String(item.id), kind: item.type, pickByCell: !!item.pickByCell,
      x: row, y: original ? bay : bay + h - 1,
      width: (original ? h : w) * pitch, height: (original ? w : h) * pitch, data: device(item.id)
    });
  }
  // 充电位优先读显式 charging 配置（与 stock/track 同序：[排, 列] 或 [起排, 起列, 止排, 止列]）
  for (const range of layout?.charging?.[index] || []) {
    const [r, b, lastRow = r, lastBay = b] = range;
    for (let row = r; row <= lastRow; row++) {
      for (let bay = b; bay <= lastBay; bay++) {
        const cell = cells.get(cellId(tier, bay, row));
        if (cell) cell.charging = true;
      }
    }
  }
  // 兼容旧版 3d.json：从 infra 中 7 顶点闪电标记识别充电位
  for (const item of layout.infra || []) {
    if (!onLayer(item) || item.type !== 'flat' || item.size?.xy?.length !== 7) continue;
    const id = cellId(tier, Math.round(item.pos.x / step), Math.round(item.pos.y / step));
    const cell = cells.get(id);
    if (cell) cell.charging = true;
  }
  for (const point of [...cells.values(), ...equipment]) {
    const { x: row, y: bay } = point;
    point.x = ((original ? bay : row) - 1) * pitch;
    point.y = (original ? row - 1 : bays - bay) * pitch;
  }
  // 与 3D 方案 B 统一：按屏幕邻格连通性预计算 2D 连续双母轨与货位区块外角立柱路径
  const byScreen = new Map<string, FloorCell>();
  for (const cell of cells.values()) byScreen.set(`${cell.x}:${cell.y}`, cell);
  const isShelf = (c?: FloorCell) => !!c && !c.track && !c.charging;
  for (const cell of cells.values()) {
    const L = byScreen.get(`${cell.x - pitch}:${cell.y}`);
    const R = byScreen.get(`${cell.x + pitch}:${cell.y}`);
    const U = byScreen.get(`${cell.x}:${cell.y - pitch}`);
    const D = byScreen.get(`${cell.x}:${cell.y + pitch}`);
    if (cell.track || cell.charging) {
      const segs: string[] = [];
      const hasH = !!(L || R), hasV = !!(U || D);
      if (hasH || !hasV) {
        const x0 = L ? 0 : 4.5, x1 = R ? pitch : pitch - 4.5;
        segs.push(`M${x0} 5.6H${x1}`, `M${x0} 34.4H${x1}`);
      }
      if (hasV) {
        const y0 = U ? 0 : 4.5, y1 = D ? pitch : pitch - 4.5;
        segs.push(`M5.6 ${y0}V${y1}`, `M34.4 ${y0}V${y1}`);
      }
      cell.rails = segs.join(' ');
    } else {
      const p: string[] = [];
      if (!isShelf(L) && !isShelf(U)) p.push('M1.2 1.2h3.4v3.4h-3.4Z');
      if (!isShelf(R) && !isShelf(U)) p.push('M35.4 1.2h3.4v3.4h-3.4Z');
      if (!isShelf(L) && !isShelf(D)) p.push('M1.2 35.4h3.4v3.4h-3.4Z');
      if (!isShelf(R) && !isShelf(D)) p.push('M35.4 35.4h3.4v3.4h-3.4Z');
      if (p.length) cell.posts = p.join(' ');
    }
  }
  return { tier, original, width: (original ? bays : rows) * pitch, height: (original ? rows : bays) * pitch, cells, equipment };
}

export interface KernelRouteStep {
  step: number;
  layer: number;
  cellIdx: number;
  cellCode: string;
  x?: number;
  y?: number;
  moveKind?: number | null;
  legalStop?: boolean;
  stopAtEnd?: boolean;
}
export interface KernelRouteData {
  siteId?: string;
  rmsId?: number;
  routeId: string;
  jobId?: string;
  purpose?: string;
  routeStatus?: string;
  lastStep: number;
  confirmedStep: number;
  grantedStep: number;
  steps: KernelRouteStep[];
}
export interface FloorRoute {
  sent: string;
  planned: string;
  end?: FloorCell;
}
function line(points: FloorCell[]): string {
  return points.length < 2 ? '' : points.map(p => [p.x + pitch / 2, p.y + pitch / 2].join(',')).join(' ');
}

// 新内核 route_step：按层过滤，从已确认步到已授权步画实线，剩余计划画虚线。
export function kernelRoute(map: FloorMap, car: FloorVehicle, data: KernelRouteData | null | undefined): FloorRoute | null {
  if (!car || ['offline', 'disabled'].includes(car.state)) return null;
  return routeOnFloor(map, data);
}

// 全层模式以同一份内核快照为准，不依赖监控页选中车或设备列表的刷新顺序。
export function routeOnFloor(map: FloorMap, data: KernelRouteData | null | undefined): (FloorRoute & { edges: string[] }) | null {
  if (!data || !Array.isArray(data.steps)) return null;
  const steps = data.steps
    .filter(step => Number.isFinite(Number(step.step)))
    .sort((a, b) => Number(a.step) - Number(b.step));
  if (!steps.length) return null;
  const last = steps.reduce((max, step) => Math.max(max, Number(step.step)), 0);
  const index = (value: number, fallback: number) => {
    const number = Number(value);
    return Number.isFinite(number) ? Math.max(0, Math.min(Math.trunc(number), last)) : fallback;
  };
  const confirmed = index(data.confirmedStep, 0);
  const granted = Math.max(confirmed, index(data.grantedStep, confirmed));
  // 从确认步开始只取连续的当前层片段，切层、缺步和缺格处都不补线。
  const sent: FloorCell[] = [], planned: FloorCell[] = [], edges: string[] = [];
  let expected = confirmed, previous: FloorCell;
  for (const step of steps) {
    const n = Number(step.step);
    if (n < confirmed) continue;
    const cell = map.cells.get(step.cellCode);
    if (n !== expected || Number(step.layer) !== map.tier || !cell) break;
    if (previous && previous !== cell) {
      if (Math.abs(previous.x - cell.x) + Math.abs(previous.y - cell.y) !== pitch) break;
      edges.push([previous.id, cell.id].sort().join('/'));
    }
    if (n <= granted && sent.at(-1) !== cell) sent.push(cell);
    if (n >= granted && planned.at(-1) !== cell) planned.push(cell);
    previous = cell;
    expected++;
  }
  return edges.length ? { sent: line(sent), planned: line(planned), end: previous, edges } : null;
}
