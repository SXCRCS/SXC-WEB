import { conveyorFrames } from './conveyor-presentation';
import { ChargerEdge, ChargerMarker, chargerEdge, chargerEdges } from './charger-presentation';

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
  /** 简洁画法：只沿巷道方向的双轨与枕木；巷道交汇处两者为空，改画转向盘 */
  lane?: string;
  ties?: string;
  /** 简洁画法：每段货架两端的立柱 */
  ends?: string;
}
export interface FloorEquipment extends GridPoint {
  id: string;
  kind: 'conveyor' | 'elevator';
  model?: 'transfer' | 'dispenser';
  joined?: boolean;
  width: number;
  height: number;
  pickByCell: boolean;
  /** 输送线沿输送方向的长度、横向宽度，以及把“向右”的画法转到实际方向的变换；方向与透视图一致 */
  along: number;
  across: number;
  turn: string | null;
  data: any;
}
export interface FloorConveyorFrame {
  id: string;
  x: number;
  y: number;
  along: number;
  across: number;
  turn: string | null;
  roller: FloorEquipment;
  transfer: FloorEquipment;
}
export interface FloorRailTrack extends GridPoint {
  id: string;
  width: number;
  height: number;
  along: number;
  across: number;
  turn: string | null;
}
export interface RailStop {
  mm: number;
  world: number;
}
export interface RailMetric {
  axis: 'x' | 'y';
  step: number;
  slotAlong: number;
  k?: number;
  b?: number;
  mmPerStep?: number;
  mmOffset?: number;
  stops?: RailStop[];
}
export interface FloorRailCar extends GridPoint, RailMetric {
  id: string;
  width: number;
  height: number;
  along: number;
  across: number;
  turn: string | null;
  railFrom: number;
  railTo: number;
  bays: number;
  original: boolean;
  sizeAlong: number;
  data: any;
}
/** 扫码器：立在输送线旁边，平面图上只画一个固定大小的标牌，x、y 是中心点 */
export interface FloorScanner extends GridPoint {
  id: string;
  data: any;
}
export interface FloorMap {
  tier: number;
  original: boolean;
  /** 库区（货格与轨道）尺寸，各层相同；格位坐标从 0,0 开始 */
  width: number;
  height: number;
  /** 本层取景范围：库区加上本层库外设备，库外部分的坐标可以为负 */
  view: { x: number, y: number, width: number, height: number };
  /** 行列编号默认在上、左；被库外设备占住时换到对侧 */
  labels: { bottom: boolean, right: boolean };
  cells: Map<string, FloorCell>;
  equipment: FloorEquipment[];
  chargers: ChargerMarker[];
  conveyorFrames: FloorConveyorFrame[];
  railTracks: FloorRailTrack[];
  railCars: FloorRailCar[];
  scanners: FloorScanner[];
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
const snap = (n: number) => Math.round(n * 100) / 100;
// 监控展示车辆上报的状态。enabled 只控制操作按钮，不能把在线空闲车显示为停用。
// 充电只认车辆自己上报：老协议的充电位（raw.ChargeStatus，1 充电）与 state 分开，充电时 state 常为 idle。
// 不看车表 batteing：内核在车到桩时就写它，没充上也是 1，会盖住充电故障。
// 优先级同后端 DeviceListView.State：离线、故障等高于充电，充电高于作业和空闲。
// 只用于展示，不要写回车辆的 state：报位新鲜度按原始 state 比对。
export function vehicleDisplayState(data: { state?: string, raw?: any } | null | undefined): string {
  const state = data?.state?.trim().toLowerCase() || 'offline';
  return (state === 'idle' || state === 'running') && Number(data?.raw?.ChargeStatus) === 1 ? 'charging' : state;
}

export function cellId(tier: number, bay: number, row: number): string {
  return [tier, bay, row].map(pad).join('-');
}

/** 输送线/轨道画法默认朝右；pos.d 为 x（列增大）或 y（排增大），带负号则反向 */
function turnOf(unit: { width: number, height: number }, axis: string, original: boolean): string | null {
  const { width: w, height: h } = unit;
  const angle = ((axis.endsWith('x') ? (original ? 0 : 270) : (original ? 90 : 0)) + (axis.startsWith('-') ? 180 : 0)) % 360;
  return angle === 0 ? null : angle === 90 ? `translate(${w} 0) rotate(90)` :
    angle === 180 ? `translate(${w} ${h}) rotate(180)` : `translate(0 ${h}) rotate(-90)`;
}

/**
 * 将后端上报的轨道车遥测 raw 换算为沿轨世界中心坐标（与 3d.json 坐标系一致）。
 * 支持：
 *  1. 3d.json 可选 rail.stops 标定表（分段线性插值，适配现场不等距激光/条码标定）；
 *  2. 连续 mm 测距（raw.position >= 100，默认 1000 mm = 1 格）；
 *  3. 离散列坐标（0 < raw.position < 100）；
 *  4. 兼容旧字段 raw.Bay / raw.Row。
 * position == 0（离线）或无效时返回 null，保持上次位置不乱跳。
 */
export function railCarWorldCenter(raw: any, metric: RailMetric): number | null {
  if (!raw || typeof raw !== 'object') return null;
  const k = Number.isFinite(metric.k) ? metric.k : metric.step;
  const b = Number.isFinite(metric.b) ? metric.b : -metric.step;
  const pos = Number(raw.position);
  if (Number.isFinite(pos) && pos > 0) {
    if (Array.isArray(metric.stops) && metric.stops.length >= 2) {
      const stops = metric.stops;
      if (pos <= stops[0].mm) return stops[0].world;
      for (let i = 1; i < stops.length; i++) {
        if (pos <= stops[i].mm) {
          const a = stops[i - 1], c = stops[i];
          const t = c.mm === a.mm ? 0 : (pos - a.mm) / (c.mm - a.mm);
          return a.world + (c.world - a.world) * t;
        }
      }
      return stops[stops.length - 1].world;
    }
    const mmPerStep = metric.mmPerStep > 0 ? metric.mmPerStep : 1000;
    const mmOffset = Number.isFinite(metric.mmOffset) ? metric.mmOffset : 0;
    const u = pos >= 100 ? (pos - mmOffset) / mmPerStep : pos;
    return k * (u + 1) + b + metric.slotAlong / 2;
  }
  const idx = Number(metric.axis === 'x' ? raw.Bay : raw.Row);
  if (Number.isFinite(idx) && idx > 0) {
    return k * (idx + 1) + b + metric.slotAlong / 2;
  }
  return null;
}

/** 根据实时轨道中心坐标把单叉轨道车滑动到对应屏幕位置（中心对齐且限制在轨道起止范围内） */
export function railCarPosition(car: FloorRailCar, worldCenter: number): GridPoint {
  const min = Math.min(car.railFrom, car.railTo);
  const max = Math.max(car.railFrom, car.railTo) - car.sizeAlong;
  const carOrigin = Math.max(min, Math.min(max, worldCenter - car.sizeAlong / 2));
  const u = carOrigin / car.step;
  const span = car.along / pitch;
  if (car.axis === 'x') {
    const bay = car.original ? u : u + span - 1;
    return {
      x: car.original ? snap((bay - 1) * pitch) : car.x,
      y: car.original ? car.y : snap((car.bays - bay) * pitch)
    };
  }
  return {
    x: car.original ? car.x : snap((u - 1) * pitch),
    y: car.original ? snap((u - 1) * pitch) : car.y
  };
}

// 现场格码一直是层-列-排。只在投影到屏幕时逆时针旋转，排向右，列向上。
export function buildFloor(layout: any, index: number, device: (id: string) => any, original = false): FloorMap | null {
  const tier = index + 1;
  const step = layout?.axis?.step || 11, gap = step - (layout?.axis?.cell || 10);
  const cells = new Map<string, FloorCell>();
  const equipment: FloorEquipment[] = [];
  const railTracks: FloorRailTrack[] = [];
  const railCars: FloorRailCar[] = [];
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
    let bay = Math.round(item.pos.x / step), row = Math.round(item.pos.y / step);
    let w = Math.max(1, Math.round(item.size.y / step));
    let h = Math.max(1, Math.round(item.size.x / step));
    if (bay >= 1 && row >= 1) {
      rows = Math.max(rows, row + w - 1);
      bays = Math.max(bays, bay + h - 1);
      if (!onLayer(item)) continue;
      for (let x = row; x < row + w; x++) {
        for (let y = bay; y < bay + h; y++) put(y, x, true);
      }
    } else {
      // 库外设备没有格码，也不一定对齐格子：按实际位置和长度画，不取整
      if (!onLayer(item)) continue;
      bay = item.pos.x / step;
      row = item.pos.y / step;
      w = (item.size.y + gap) / step;
      h = (item.size.x + gap) / step;
    }
    const unit: FloorEquipment = {
      id: String(item.id), kind: item.type,
      model: item.model === 'transfer' ? 'transfer' : item.model === 'dispenser' ? 'dispenser' : undefined,
      pickByCell: !!item.pickByCell,
      x: row, y: original ? bay : bay + h - 1,
      width: snap((original ? h : w) * pitch), height: snap((original ? w : h) * pitch),
      along: 0, across: 0, turn: null, data: device(item.id)
    };
    const axis = String(item.pos.d || (item.size.x > item.size.y ? 'x' : 'y'));
    const level = axis.endsWith('x') === original;
    unit.along = level ? unit.width : unit.height;
    unit.across = level ? unit.height : unit.width;
    unit.turn = turnOf(unit, axis, original);
    equipment.push(unit);
  }
  // 单叉轨道车（type: "railCar"，独立于四向车 rgv，避免与四向车列表与指令冲突）
  for (const item of layout.device || []) {
    if (item.type !== 'railCar' || !item.rail || !onLayer(item)) continue;
    const from = Number(item.rail.from), to = Number(item.rail.to);
    if (!Number.isFinite(from) || !Number.isFinite(to) || to <= from) continue;
    const axisRaw = String(item.pos?.d || 'x');
    const axis: 'x' | 'y' = axisRaw.replace('-', '') === 'y' ? 'y' : 'x';
    const sx = Number(item.size?.x) || (step - gap), sy = Number(item.size?.y) || (step - gap);
    const level = (axis === 'x') === original;
    // 1. 轨道双轨区间
    const tBay = (axis === 'x' ? from : Number(item.pos?.x ?? 0)) / step;
    const tRow = (axis === 'y' ? from : Number(item.pos?.y ?? 0)) / step;
    const tW = ((axis === 'y' ? to - from : sy) + gap) / step;
    const tH = ((axis === 'x' ? to - from : sx) + gap) / step;
    const track: FloorRailTrack = {
      id: `${item.id}-rail`,
      x: tRow, y: original ? tBay : tBay + tH - 1,
      width: snap((original ? tH : tW) * pitch), height: snap((original ? tW : tH) * pitch),
      along: 0, across: 0, turn: null
    };
    track.along = level ? track.width : track.height;
    track.across = level ? track.height : track.width;
    track.turn = turnOf(track, axisRaw, original);
    railTracks.push(track);
    // 2. 轨上单叉 RGV（沿轨长度与轨宽协调，保持后置电柜 + 居中双叉的清晰比例）
    const slotAlong = axis === 'x' ? sx : sy;
    const carLenWorld = Math.min(to - from, Math.max(slotAlong * 1.48, (axis === 'x' ? sy : sx) * 1.02));
    const k = Number(item.pos?.k ?? step);
    const b = Number(item.pos?.b ?? -step);
    const mmPerStep = Number(item.rail?.mmPerStep) > 0 ? Number(item.rail.mmPerStep) : undefined;
    const mmOffset = Number.isFinite(Number(item.rail?.mmOffset)) ? Number(item.rail.mmOffset) : undefined;
    const stops: RailStop[] | undefined = Array.isArray(item.rail?.stops) ? item.rail.stops : undefined;
    const carData = device(item.id);
    const defaultCenter = Number(axis === 'x' ? item.pos?.x : item.pos?.y) + slotAlong / 2;
    const liveCenter = railCarWorldCenter(carData?.data?.raw, { axis, step, slotAlong, k, b, mmPerStep, mmOffset, stops });
    const carCenter = liveCenter ?? defaultCenter;
    const carOrigin = Math.max(from, Math.min(to - carLenWorld, carCenter - carLenWorld / 2));
    const cBay = (axis === 'x' ? carOrigin : Number(item.pos?.x ?? 0)) / step;
    const cRow = (axis === 'y' ? carOrigin : Number(item.pos?.y ?? 0)) / step;
    const cW = ((axis === 'y' ? carLenWorld : sy) + gap) / step;
    const cH = ((axis === 'x' ? carLenWorld : sx) + gap) / step;
    const car: FloorRailCar = {
      id: String(item.id),
      x: cRow, y: original ? cBay : cBay + cH - 1,
      width: snap((original ? cH : cW) * pitch), height: snap((original ? cW : cH) * pitch),
      along: 0, across: 0, turn: null,
      axis, railFrom: from, railTo: to, step, slotAlong, k, b, mmPerStep, mmOffset, stops,
      bays, original, sizeAlong: carLenWorld,
      data: carData
    };
    car.along = level ? car.width : car.height;
    car.across = level ? car.height : car.width;
    car.turn = turnOf(car, axisRaw, original);
    railCars.push(car);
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
  for (const point of [...cells.values(), ...equipment, ...railTracks, ...railCars]) {
    const { x: row, y: bay } = point;
    point.x = snap(((original ? bay : row) - 1) * pitch);
    point.y = snap((original ? row - 1 : bays - bay) * pitch);
  }
  const scanners: FloorScanner[] = (layout.device || []).filter((item: any) => item.type === 'scanner' && onLayer(item)).map((item: any) => {
    const bay = (item.pos.x + (item.size.x + gap) / 2) / step, row = (item.pos.y + (item.size.y + gap) / 2) / step;
    return {
      id: String(item.id), data: device(item.id),
      x: snap(((original ? bay : row) - 1) * pitch), y: snap((original ? row - 1 : bays - bay + 1) * pitch)
    };
  });
  const chargers: ChargerMarker[] = [];
  for (const cell of cells.values()) {
    if (!cell.charging) continue;
    const [,bay,row] = cell.id.split('-').map(Number);
    const edge = chargerEdge(layout.view, cell.id);
    // Without equipment orientation, use the edge facing the map exterior when known.
    // This draws a neutral schematic; it does not determine or command docking direction.
    const sides = ['-x','x','-y','y'] as ChargerEdge[];
    const side = edge ?? sides.find(side => {
      const [x,z] = chargerEdges[side];
      return !cells.has(cellId(tier,bay+x,row+z));
    }) ?? '-x';
    const [x,z] = chargerEdges[side], screenX = original ? x : z, screenY = original ? z : -x;
    chargers.push({ cell: cell.id, x: cell.x + pitch/2, y: cell.y + pitch/2,
      yaw: Math.atan2(-z,x), screenAngle: Math.atan2(-screenX,screenY) * 180 / Math.PI });
  }
  const byEquipment = new Map(equipment.map(unit => [unit.id, unit]));
  const frames: FloorConveyorFrame[] = conveyorFrames(layout).filter(frame => frame.layer === index).flatMap(frame => {
    const a = byEquipment.get(frame.roller), b = byEquipment.get(frame.transfer);
    if (!a || !b) return [];
    a.joined = b.joined = true;
    const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
    const w = Math.max(a.x + a.width, b.x + b.width) - x, h = Math.max(a.y + a.height, b.y + b.height) - y;
    const across = b.across, horizontal = frame.alongX === original, along = horizontal ? w : h;
    return [{
      id: b.id, x, y, along, across,
      turn: horizontal ? null : 'translate(' + across + ' 0) rotate(90)',
      roller: a,
      transfer: b
    }];
  });
  // 取景只按本层设备外扩：没有库外设备的楼层仍以库区铺满，格子不会跟着缩小
  const width = (original ? bays : rows) * pitch, height = (original ? rows : bays) * pitch;
  const extras = [...equipment, ...railTracks, ...railCars];
  const x0 = Math.min(0, ...extras.map(u => u.x)), y0 = Math.min(0, ...extras.map(u => u.y));
  const view = {
    x: x0, y: y0,
    width: Math.max(width, ...extras.map(u => u.x + u.width)) - x0,
    height: Math.max(height, ...extras.map(u => u.y + u.height)) - y0
  };
  const labels = {
    bottom: extras.some(u => u.y < 0 && u.x < width && u.x + u.width > 0),
    right: extras.some(u => u.x < 0 && u.y < height && u.y + u.height > 0)
  };
  // 与 3D 方案 B 统一：按屏幕邻格连通性预计算 2D 连续双母轨与货位区块外角立柱路径
  const byScreen = new Map<string, FloorCell>();
  for (const cell of cells.values()) byScreen.set(`${cell.x}:${cell.y}`, cell);
  const isShelf = (c?: FloorCell) => !!c && !c.track;
  const isLane = (c?: FloorCell) => !!c && c.track;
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
      const along = isLane(L) || isLane(R), across = isLane(U) || isLane(D);
      if (!along || !across) {
        cell.lane = across ? 'M7 0V40M33 0V40' : 'M0 7H40M0 33H40';
        cell.ties = across ? 'M9 6H31M9 34H31' : 'M6 9V31M34 9V31';
      }
    } else {
      const p: string[] = [];
      if (!isShelf(L) && !isShelf(U)) p.push('M1.2 1.2h3.4v3.4h-3.4Z');
      if (!isShelf(R) && !isShelf(U)) p.push('M35.4 1.2h3.4v3.4h-3.4Z');
      if (!isShelf(L) && !isShelf(D)) p.push('M1.2 35.4h3.4v3.4h-3.4Z');
      if (!isShelf(R) && !isShelf(D)) p.push('M35.4 35.4h3.4v3.4h-3.4Z');
      if (p.length) cell.posts = p.join(' ');
      // 货架沿“排”方向延伸：横版为左右，原始竖版为上下
      const ends: string[] = [];
      if (!isShelf(original ? U : L)) ends.push(original ? 'M1 0h38v2.4h-38Z' : 'M0 1h2.4v38h-2.4Z');
      if (!isShelf(original ? D : R)) ends.push(original ? 'M1 37.6h38v2.4h-38Z' : 'M37.6 1h2.4v38h-2.4Z');
      if (ends.length) cell.ends = ends.join('');
    }
  }
  return { tier, original, width, height, view, labels, cells, equipment, chargers, conveyorFrames: frames, railTracks, railCars, scanners };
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
