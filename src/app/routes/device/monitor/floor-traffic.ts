import { FloorCell, FloorMap, FloorRoute, FloorVehicle, KernelRouteData, pitch, routeOnFloor } from './floor-map';

interface KernelBlock {
  rmsId: number;
  blockerIds: number[];
  kind: 'Waiting' | 'Ahead' | 'TargetOccupied';
  reason: string;
  cellCode: string | null;
}
export interface FloorTraffic {
  layer: number;
  routes: KernelRouteData[];
  blocks: KernelBlock[];
  /** 本层已停用的充电位（格码） */
  disabledChargers: string[];
}
export interface VehicleRoute extends FloorRoute {
  id: string;
  color: string;
  offset: number;
}
export interface FloorBlock {
  id: string;
  blockerIds: string[];
  kind: KernelBlock['kind'];
  reason: string;
  cellCode: string;
  cell?: FloorCell;
}
export interface BlockArrow {
  id: string;
  path: string;
  kind: KernelBlock['kind'];
}

// 按车号固定颜色。同一条巷道有多台车使用时，沿格内错开，避免后画的线遮住前一台。
const colors = ['#0360ce', '#a13397', '#047764', '#8937c6', '#bd5106', '#03748f', '#4b48cf',
  '#588218', '#b2245d', '#0656a6', '#875016', '#197542', '#6c39bc'];

export function trafficRoutes(map: FloorMap, data: KernelRouteData[]): VehicleRoute[] {
  const routes: VehicleRoute[] = [];
  const lanes = new Map<string, Set<number>>();
  for (const route of [...data].sort((a, b) => a.rmsId - b.rmsId)) {
    const line = routeOnFloor(map, route);
    if (!line || !Number.isInteger(route.rmsId) || route.rmsId <= 0) continue;
    const { edges, ...shape } = line;
    const taken = new Set<number>();
    for (const edge of edges) lanes.get(edge)?.forEach(lane => taken.add(lane));
    let lane = 0;
    while (taken.has(lane)) lane = lane > 0 ? -lane : 1 - lane;
    for (const edge of edges) {
      if (!lanes.has(edge)) lanes.set(edge, new Set());
      lanes.get(edge).add(lane);
    }
    routes.push({ ...shape, id: String(route.rmsId), color: colors[route.rmsId % colors.length], offset: lane });
  }
  const spacing = Math.min(6, 12 / Math.max(1, ...routes.map(route => Math.abs(route.offset))));
  for (const route of routes) route.offset *= spacing;
  return routes;
}

// 关系来自内核。对端无路线、未定位或在别层时仍列出车号，只在两端位置都可见时画箭头。
export function trafficBlocks(map: FloorMap, data: KernelBlock[]): FloorBlock[] {
  return data.map(block => ({
    id: String(block.rmsId),
    blockerIds: [...new Set(block.blockerIds.filter(id => id > 0 && id !== block.rmsId).map(String))],
    kind: block.kind,
    reason: block.reason,
    cellCode: block.cellCode,
    cell: map.cells.get(block.cellCode)
  }));
}

export function blockArrows(map: FloorMap, vehicles: FloorVehicle[], blocks: FloorBlock[]): BlockArrow[] {
  const cars = new Map(vehicles.filter(v => map.cells.has(v.cell)).map(v => [v.id, v]));
  const result: BlockArrow[] = [];
  for (const block of blocks) {
    const from = cars.get(block.id);
    if (!from) continue;
    for (const id of block.blockerIds) {
      const to = cars.get(id);
      if (!to) continue;
      const dx = to.x - from.x, dy = to.y - from.y;
      const length = Math.hypot(dx, dy);
      if (!length) continue;
      // 从车身边缘连到阻挡车。紧邻两车时拱起弧线，双向阻挡分别在两侧。
      const ux = dx / length, uy = dy / length;
      const point = (along: number, side: number) =>
        [from.x + pitch / 2 + ux * along + uy * side, from.y + pitch / 2 + uy * along - ux * side]
          .map(n => n.toFixed(1)).join(',');
      const near = length < pitch * 1.6;
      const inset = near ? 9 : 21, side = near ? 17 : 7;
      const bend = near ? 37 : Math.min(46, 16 + length * .08);
      const path = 'M' + point(inset, side) + ' C' + point(length * .32, bend) + ' ' +
        point(length * .68, bend) + ' ' + point(length - inset, side);
      result.push({ id: block.id + '-' + id, path, kind: block.kind });
    }
  }
  return result;
}
