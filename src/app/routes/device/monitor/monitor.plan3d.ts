import { AdditiveBlending, BoxGeometry, BufferGeometry, Camera, CanvasTexture, Color, DoubleSide, Float32BufferAttribute, Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, Object3D, Plane, Ray, Raycaster, RepeatWrapping, ShapeUtils, Vector2, Vector3 } from 'three';
import { PlanLod } from './plan-lod';
import type { FloorBadge } from './plan-navigation';
import type { VisualEquipment } from './equipment-telemetry';
import { EquipmentMotion } from './equipment-motion';
import { MachineModels, TRANSFER_TOP } from './machine-model';
import { conveyorFrames } from './conveyor-presentation';
import { loadScultaCar, ScultaCarParts } from './sculta-car';
import { loadScultaCharger, loadScultaConveyor, loadScultaDispenser, loadScultaForkRgv, loadScultaLift, loadScultaScanner, loadScultaTransfer, ScultaConveyorParts, ScultaForkRgvParts, ScultaLiftParts, ScultaScannerParts } from './sculta-machines';
import { CSS2DObject } from 'three/examples/jsm/renderers/CSS2DRenderer.js';
import { Easing, Tween } from '@tweenjs/tween.js';
import { FloorCell, FloorMap, FloorRoute, buildFloor, carFont, cellId, pitch, railCarWorldCenter, vehicleDisplayState } from './floor-map';

/**
 * yzc - 立体平面图
 * 与单层平面图（floor.component）共用 floor-map 解析出来的同一份格子，并共用 --map-* / --state-* 颜色，
 * 只是把平面图逐层立起来。层数、格数、朝向、层间距全部由 3d.json 推导，换项目只换地图，不改这里。
 */

/** 地图图元颜色，对应 tokens.scss 的 --map-* */
export const mapTokens = {
  'plate': '#ffffff',
  'plate-rim': '#2f8bff',
  'shelf-top': '#f6faff',
  'shelf': '#dbe8f7',
  'shelf-rim': '#a8c8ed',
  'track': '#b4e0ff',
  'track-rim': '#3fabf5',
  'node': '#0a7fdc',
  'charger': '#00b894',
  'goods-rim': '#df7a1e',
  'conveyor': '#1f7dff',
  'conveyor-rim': '#0a5fd6',
  'conveyor-slot': '#0e2f5c',
  'roller': '#6ea8e8',
  'roller-light': '#f2f8ff',
  'lift': '#5c86b8',
  'lift-well': '#12325c',
  'lift-mark': '#ffc933',
  'car': '#ffffff',
  'car-line': '#c9d1da',
  'car-dark': '#14171c',
  'car-edge': '#4a525e',
  'path': '#0062ff',
  'grid': '#7fb4ee'
};
export type MapColors = { [key in keyof typeof mapTokens]: string };
export interface PlanTheme {
  map: MapColors;
  state: { [key: string]: string };
  axis: string;
}

type Point = [number, number];
type Rect = { x: number, z: number, w: number, d: number };
interface Unit {
  id: string;
  type: string;
  item: any;
  group: Object3D;
  size: { w: number, d: number };
  state: string;
  floor: number;
  loaded?: Object3D;
  motion?: EquipmentMotion;
  marker?: Mesh;
  travel?: number;
  stripes?: Mesh;
  radius?: number;
  transferLamp?: Mesh;
  paint: () => void;
  [key: string]: any;
}

/** 四向车共用几何体：底盘、状态色外壳、货箱边框、灯带遮段（停用时四边熄灭只剩四角）、货箱；deck 为车顶高度，lift 为顶升板高度，unit 为一个格坐标的实际长度 */
interface CarShape {
  body: BufferGeometry;
  casing: BufferGeometry;
  frame: BufferGeometry;
  gaps: BufferGeometry;
  box: BufferGeometry;
  deck: number;
  lift: number;
  unit: number;
}

/** 货位面为 0 高度，轨道略低形成行车道，底板再低一层 */
const TRACK_TOP = -.45, PLATE_TOP = -1.3, PLATE_BOTTOM = -2.3;

/** 平涂实体：顶面用标准色，侧面按朝向压暗，颜色烘在顶点上，不依赖灯光，与平面图逐色一致 */
class Solid {
  private _position: number[] = [];
  private _color: number[] = [];

  /** shade：侧面基础亮度，深色主题压得更暗以突出发光边 */
  constructor(private _light: Vector3, private _shade = .8) { }

  public get empty(): boolean {
    return !this._position.length;
  }

  private tri(a: number[], b: number[], c: number[], ca: Color, cb = ca, cc = ca): void {
    // 每次进入监控页要写几十万个顶点，逐个传入比展开数组快得多
    this._position.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    this._color.push(ca.r, ca.g, ca.b, cb.r, cb.g, cb.b, cc.r, cc.g, cc.b);
  }

  /** 棱柱：rim 为顶面描边色，far 为远端顶色（与平面图的渐变对应） */
  public prism(line: Point[], y0: number, y1: number, color: string, rim?: { color: string, width: number, far?: string, up?: Point, side?: string }, gain = 1, holes: Point[][] = []): this {
    const fill = new Color(color).multiplyScalar(gain), edge = new Color(rim?.color ?? color).multiplyScalar(gain);
    const wall = new Color(rim?.side ?? color).multiplyScalar(gain);
    const n = line.length;
    let cx = 0, cz = 0;
    for (const p of line) { cx += p[0] / n; cz += p[1] / n; }
    const spanX = Math.max(...line.map(p => Math.abs(p[0] - cx))), spanZ = Math.max(...line.map(p => Math.abs(p[1] - cz)));
    const inner: Point[] = rim ? line.map(p => [
      cx + (p[0] - cx) * Math.max(0, 1 - rim.width / spanX), cz + (p[1] - cz) * Math.max(0, 1 - rim.width / spanZ)
    ]) : line;
    const far = rim?.far ? new Color(rim.far).multiplyScalar(gain) : fill;
    const tone = (p: Point) => far === fill ? fill :
      fill.clone().lerp(far, .5 + .5 * ((p[0] - cx) * rim.up[0] / spanX + (p[1] - cz) * rim.up[1] / spanZ));
    const tones = inner.map(tone);
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n, a = line[i], b = line[j];
      const dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz) || 1;
      const side = wall.clone().multiplyScalar(this._shade + .14 * (dz / len * this._light.x - dx / len * this._light.z));
      const ta = [a[0], y1, a[1]], tb = [b[0], y1, b[1]], ba = [a[0], y0, a[1]], bb = [b[0], y0, b[1]];
      this.tri(ta, tb, bb, side);
      this.tri(ta, bb, ba, side);
      if (rim) {
        const ia = [inner[i][0], y1, inner[i][1]], ib = [inner[j][0], y1, inner[j][1]];
        this.tri(ta, ib, tb, edge);
        this.tri(ta, ia, ib, edge);
      }
      if (!holes.length && i > 0 && i < n - 1) {
        this.tri([inner[0][0], y1, inner[0][1]], [inner[j][0], y1, inner[j][1]], [inner[i][0], y1, inner[i][1]], tones[0], tones[j], tones[i]);
      }
    }
    if (holes.length) {
      const path = (points: Point[]) => points.map(([x, z]) => new Vector2(x, z));
      const points = inner.concat(...holes), vertex = (i: number) => [points[i][0], y1, points[i][1]];
      // Cut actual lift wells through each slab. Earcut CCW in XZ points down in Three.
      for (const [a, b, c] of ShapeUtils.triangulateShape(path(inner), holes.map(path))) {
        this.tri(vertex(a), vertex(c), vertex(b), fill);
      }
    }
    return this;
  }

  /** 任意朝向的平面，自动翻到外侧，亮度按法线算（用于斜面、车轮） */
  public face(points: number[][], color: string, out: number[]): this {
    const [a, b, c] = points;
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    let n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const flip = n[0] * out[0] + n[1] * out[1] + n[2] * out[2] < 0, len = Math.hypot(...n) || 1;
    n = n.map(k => (flip ? -k : k) / len);
    const tone = new Color(color).multiplyScalar(this._shade + (1 - this._shade) * Math.max(0, n[1]) + .14 * (n[0] * this._light.x + n[2] * this._light.z));
    for (let i = 1; i < points.length - 1; i++) {
      flip ? this.tri(a, points[i + 1], points[i], tone) : this.tri(a, points[i], points[i + 1], tone);
    }
    return this;
  }

  /** 斜壁：下口 lower 收到上口 upper，两圈点数相同 */
  public loft(lower: Point[], y0: number, upper: Point[], y1: number, color: string): this {
    lower.forEach((a, i) => {
      const j = (i + 1) % lower.length, b = lower[j];
      this.face([[a[0], y0, a[1]], [b[0], y0, b[1]], [upper[j][0], y1, upper[j][1]], [upper[i][0], y1, upper[i][1]]], color, [b[1] - a[1], 0, a[0] - b[0]]);
    });
    return this;
  }

  /** 立着的车轮：at 为外侧轮面中心，out 为朝外的水平方向 */
  public wheel(at: Vector3, out: Vector3, r: number, depth: number, color: string, hub: string): this {
    const side = new Vector3(out.z, 0, -out.x), n = 12;
    const round = (radius: number, shift: number) => Array.from({ length: n }, (_, i) => {
      const t = 2 * Math.PI * i / n;
      return at.clone().addScaledVector(out, shift).addScaledVector(side, radius * Math.cos(t)).setY(at.y + radius * Math.sin(t)).toArray();
    });
    const front = round(r, 0), back = round(r, -depth);
    front.forEach((a, i) => {
      const j = (i + 1) % n, t = 2 * Math.PI * (i + .5) / n;
      this.face([a, front[j], back[j], back[i]], color, [side.x * Math.cos(t), Math.sin(t), side.z * Math.cos(t)]);
    });
    return this.face(front, color, out.toArray()).face(round(.48 * r, .02 * r), hub, out.toArray());
  }

  /** 只有顶面的环，用于选中框 */
  public ring(outer: Point[], inner: Point[], y: number, color: string): this {
    const c = new Color(color);
    outer.forEach((a, i) => {
      const j = (i + 1) % outer.length, b = outer[j];
      const ta = [a[0], y, a[1]], tb = [b[0], y, b[1]], ia = [inner[i][0], y, inner[i][1]], ib = [inner[j][0], y, inner[j][1]];
      this.tri(ta, ib, tb, c);
      this.tri(ta, ia, ib, c);
    });
    return this;
  }

  public build(): BufferGeometry {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute(this._position, 3));
    geometry.setAttribute('color', new Float32BufferAttribute(this._color, 3));
    return geometry;
  }
}

function rounded(rect: Rect, radius: number, segments = 3): Point[] {
  const { x, z, w, d } = rect;
  const r = Math.min(radius, w / 2, d / 2);
  const points: Point[] = [];
  const corners: Point[] = [[x + w / 2 - r, z + d / 2 - r], [x - w / 2 + r, z + d / 2 - r], [x - w / 2 + r, z - d / 2 + r], [x + w / 2 - r, z - d / 2 + r]];
  corners.forEach(([cx, cz], k) => {
    for (let i = 0; i <= segments; i++) {
      const a = (k + i / segments) * Math.PI / 2;
      points.push([cx + r * Math.cos(a), cz + r * Math.sin(a)]);
    }
  });
  return points;
}

export class MonitorPlan3D {
  public readonly root = new Group();

  private _lod = new PlanLod(this.root);
  private _layout: any;
  private _shaft = '';
  private _observed = new Set<number>();
  private _theme: PlanTheme;
  private _step = 11;
  private _cell = 10;
  // 屏幕方向：排多时排向右、列向上（与平面图横向铺开一致）；列多时列向右、排向下（与原向一致）
  private _wide = true;
  private _right = new Vector3();
  private _up = new Vector3();
  private _light = new Vector3();
  private _maps: (FloorMap | null)[] = [];
  private _floors: Group[] = [];
  private _frames: { full: Group, slice: Mesh }[] = [];
  private _labels: { object: CSS2DObject, floor: () => number }[] = [];
  private _units: { [id: string]: Unit } = {};
  private _goods: { mesh: InstancedMesh, loaded: Set<string> }[] = [];
  private _goodsDirty = new Set<number>();
  private _frame: Rect;
  /** 各层底板：库区 + 本层设备，库外输送线只撑大它所在的楼层 */
  private _plates: Rect[] = [];
  private _gap = 10;
  private _elevations: number[];
  private _compact = 10;
  private _models: MachineModels;
  private _simulated = false;
  private _machines: Unit[] = [];
  private readonly _reduce = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
  private _solo = -1;
  private _carsWithPins: { unit: Unit, label: CSS2DObject }[] = [];
  private _selected: { id: string, mesh?: Mesh };
  private _route: Mesh;
  private _solid = new MeshBasicMaterial({ vertexColors: true });
  private _hidden = new MeshBasicMaterial({ visible: false });
  private _tints = new Map<string, MeshBasicMaterial>();
  private _decals = new Map<string, MeshBasicMaterial>();
  private _cars = new Map<string, CarShape>();
  private _scultaCars = new Map<string, Promise<ScultaCarParts>>();
  private _scultaConveyors = new Map<string, Promise<ScultaConveyorParts>>();
  private _scultaTransfers = new Map<string, Promise<ScultaConveyorParts>>();
  private _scultaDispensers = new Map<string, Promise<ScultaConveyorParts>>();
  private readonly _joinedEnd = new Map<string, -1 | 1>();
  private readonly _chargerHits: Mesh[] = [];
  private _chargerAppearance?: Promise<BufferGeometry>;
  private _scultaForkRgvs = new Map<string, Promise<ScultaForkRgvParts>>();
  private _scultaLifts = new Map<string, Promise<ScultaLiftParts>>();
  private _scultaScanners = new Map<string, Promise<ScultaScannerParts>>();
  private _scanners: {
    unit: Unit;
    fan: Mesh;
    beam: Mesh;
    strobe: Mesh;
    fanMat: MeshBasicMaterial;
    beamMat: MeshBasicMaterial;
    strobeMat: MeshBasicMaterial;
    phase: number;
  }[] = [];
  private _obsoleteGeoms = new Set<BufferGeometry>();
  private _disposed = false;
  private _moves = new Map<string, Tween<any>>();
  private _forkTweens = new Map<string, Tween<any>>();
  private _plate = new MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: .86, depthWrite: false });
  // 底板为深色时用加色发光，浅色时用普通混合的彩色柔光（加色在白底上看不见）
  private _dark: boolean;
  private _flow: CanvasTexture;
  // 行驶中的车：脚下扩散光环
  private _pulses = new Set<Mesh>();
  // 全部四向车的光环：各自独占材质，销毁时逐个释放
  private _rings: Mesh[] = [];

  constructor(layout: any, theme: PlanTheme, private _onAssetReady?: () => void) {
    this._layout = layout;
    this._theme = theme;
    this._models = new MachineModels(theme.map.conveyor, theme.map.lift);
    this._dark = new Color(theme.map.plate).getHSL({ h: 0, s: 0, l: 0 }).l < .4;
    this._plate.opacity = this._dark ? .86 : .95;
    this._build();
  }

  public get wide(): boolean { return this._wide; }
  public get floors(): number { return this._floors.length; }
  public get gap(): number { return this._gap; }
  public get selected(): string { return this._selected?.id; }

  // ---------------------------------------------------------------- 尺寸

  /** Map the *actual* landing table, even with non-uniform floor heights.
   * Extra spacing is a view offset, never a change in reported device position. */
  private _y(level: number, gap = this._gap): number {
    const i = Math.max(0, Math.floor(level)), start = this._elevations[i] ?? 5 + i * 10;
    const end = this._elevations[i + 1] ?? start;
    return start - this._elevations[0] + (end - start) * (level - i) + level * (gap - this._compact);
  }

  /** 画面需要容纳的包围点 */
  public corners(gap = this._gap): Vector3[] {
    const focus = this._units[this._shaft], f = focus ? this._rect(focus.item) : this._plates[this._solo] ?? this._frame;
    const from = this._solo < 0 ? 0 : this._solo, to = this._solo < 0 ? this._floors.length - 1 : this._solo;
    const top = this._y(to, gap) + (this._has('elevator') ? .75 * this._step + 1 : 6);
    const list: Vector3[] = [];
    for (const x of [f.x - f.w / 2, f.x + f.w / 2]) {
      for (const z of [f.z - f.d / 2, f.z + f.d / 2]) {
        list.push(new Vector3(x, this._y(from, gap) + PLATE_BOTTOM, z), new Vector3(x, top, z));
      }
    }
    return list;
  }

  /** 展开只改变展示比例；不再把整张图的纵深换算成无限增长的井道。 */
  public gapFor(open: boolean, elevation: number, aspect: number): number {
    if (!open || this._floors.length < 2) return this._compact;
    const [depth, length] = this._wide ? [this._frame.w, this._frame.d] : [this._frame.d, this._frame.w];
    const clearance = depth * Math.tan(elevation) + .95 * this._step;
    let limit = Math.min(2.25 * this._step, this._compact * (aspect < 1 ? 2.25 : 2.1));
    // 楼层多时总高不超过画面，免得镜头退得太远；但至少拉开到原始层高的 1.5 倍
    if (this._floors.length > 4) limit = Math.min(limit, Math.max(1.5 * this._compact, length / aspect / (this._floors.length - 1)));
    return Math.max(this._compact, Math.min(limit, clearance));
  }

  /** 展开时降低视线，叠放时方便俯看。地图单独指定的相机参数仍优先。 */
  public elevationFor(open: boolean, aspect: number): number {
    if (this._shaft) return 12;
    if (this._solo >= 0) return 34;
    if (!open || this._floors.length < 2) return this._floors.length === 1 ? 32 : this._floors.length > 4 ? 11.25 : 22;
    return Math.min(13, Math.max(9, 10.5 + (1.8 - aspect) * 2));
  }

  public setGap(gap: number): void {
    this._gap = gap;
    this._syncPins();
    this._floors.forEach((floor, i) => floor.position.y = this._y(i, gap));
    for (const id in this._units) {
      this._units[id].arrange?.();
    }
  }

  /** 3d.json 里按实际高度写的构筑物（墙、文字等）换算到展开后的高度 */
  public placeInfra(object: Object3D): void {
    const mask = Number(object.userData.layer) || 0;
    object.userData.planY ??= object.position.y;
    const index = this._floors.findIndex((_, i) => (mask & (1 << i)) !== 0);
    object.position.y = object.userData.planY + (index < 0 ? -this._elevations[0] : this._y(index) - this._elevations[index] + .06);
  }

  // ---------------------------------------------------------------- 搭建

  private _has(type: string): boolean {
    return (this._layout.device || []).some((item: any) => item.type === type);
  }

  private _build(): void {
    const layout = this._layout;
    this._step = Number(layout.axis?.step) || 11;
    this._cell = Number(layout.axis?.cell) || 10;
    const count = Math.max(layout.layer?.length || 0, layout.stock?.length || 0, layout.track?.length || 0);
    // pos.l is a physical, one-dimensional landing table; display levels are zero-based.
    const heights = (layout.device || []).find((d: any) => d.type === 'elevator' &&
      Array.isArray(d.pos.l) && d.pos.l.length === count && d.pos.l.every((h: number, i: number, a: number[]) =>
        Number.isFinite(h) && (!i || h > a[i - 1])))?.pos.l;
    this._elevations = heights || Array.from({ length: Math.max(1, count) }, (_, i) => 5 + 10 * i);
    if (count > 1) this._compact = (this._elevations[count - 1] - this._elevations[0]) / (count - 1);
    this._maps = Array.from({ length: count }, (_, i) => buildFloor(layout, i, () => null, true));

    // 各层共用库区外框，上下对齐；rack 只含货格和轨道，不含设备占用的格子
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    const grow = (x: number, z: number, w: number, d: number) => {
      x0 = Math.min(x0, x); x1 = Math.max(x1, x + w); z0 = Math.min(z0, z); z1 = Math.max(z1, z + d);
    };
    const rack = { x0, x1, z0, z1 };
    this._maps.forEach((map, i) => {
      const covered = this._footprints(i);
      map?.cells.forEach(cell => {
        const { x, z } = this._center(cell), half = this._cell / 2;
        grow(x - half, z - half, this._cell, this._cell);
        if (covered.some(r => Math.abs(x - r.x) < r.w / 2 && Math.abs(z - r.z) < r.d / 2)) return;
        rack.x0 = Math.min(rack.x0, x - half); rack.x1 = Math.max(rack.x1, x + half);
        rack.z0 = Math.min(rack.z0, z - half); rack.z1 = Math.max(rack.z1, z + half);
      });
    });
    const bays = x1 - x0, rows = z1 - z0;
    this._wide = rows >= bays;
    for (const item of layout.device || []) {
      if (item.type === 'railCar' && item.rail) {
        const r = this._railRect(item);
        if (r) grow(r.x - r.w / 2, r.z - r.d / 2, r.w, r.d);
      } else if (item.type !== 'rgv') {
        grow(item.pos.x, item.pos.y, item.size.x, item.size.y);
      }
    }
    // 既没有货格也没有设备的空地图
    if (!Number.isFinite(x0)) grow(0, 0, this._step, this._step);
    if (this._wide) {
      this._right.set(0, 0, 1);
      this._up.set(1, 0, 0);
    }
    else {
      this._right.set(1, 0, 0);
      this._up.set(0, 0, -1);
    }
    this._light.copy(this._up).multiplyScalar(-1).addScaledVector(this._right, -.35).normalize();
    // 近端、左端多留一条，印行列编号
    const pad = .5 * this._step, rule = 1.1 * this._step;
    const near = this._up.clone().multiplyScalar(-1), left = this._right.clone().multiplyScalar(-1);
    const ext = (axis: 'x' | 'z', sign: number) => pad + (near[axis] === sign || left[axis] === sign ? rule : 0);
    const frame = (a0: number, a1: number, b0: number, b1: number): Rect => {
      a0 -= ext('x', -1); a1 += ext('x', 1); b0 -= ext('z', -1); b1 += ext('z', 1);
      return { x: (a0 + a1) / 2, z: (b0 + b1) / 2, w: a1 - a0, d: b1 - b0 };
    };
    this._frame = frame(x0, x1, z0, z1);
    this._plates = Array.from({ length: count }, (_, i) => {
      const own = (layout.device || [])
        .filter((item: any) => item.type !== 'rgv' && (!item.layer || (item.layer & (1 << i)) !== 0))
        .map((item: any) => item.type === 'railCar' && item.rail ? this._railRect(item) : this._rect(item))
        .filter(Boolean);
      const a0 = Math.min(rack.x0, ...own.map((r: Rect) => r.x - r.w / 2)), a1 = Math.max(rack.x1, ...own.map((r: Rect) => r.x + r.w / 2));
      const b0 = Math.min(rack.z0, ...own.map((r: Rect) => r.z - r.d / 2)), b1 = Math.max(rack.z1, ...own.map((r: Rect) => r.z + r.d / 2));
      return Number.isFinite(a0) ? frame(a0, a1, b0, b1) : this._frame;
    });

    for (let i = 0; i < count; i++) {
      const floor = new Group();
      this._floors.push(floor);
      this.root.add(floor);
      this._buildFloor(i, floor);
      this._buildChargers(i, floor);
    }
    const devicesById = new Map<string, any>((layout.device || []).map((d: any) => [String(d.id), d]));
    for (const frame of conveyorFrames(layout)) {
      const a = devicesById.get(frame.roller), b = devicesById.get(frame.transfer);
      if (!a || !b) continue;
      const dir = frame.alongX ? 'x' : 'y';
      const ca = Number(a.pos[dir]) + Number(a.size[dir]) / 2;
      const cb = Number(b.pos[dir]) + Number(b.size[dir]) / 2;
      const sa = String(a.pos?.d || 'y').startsWith('-') ? -1 : 1;
      const sb = String(b.pos?.d || 'y').startsWith('-') ? -1 : 1;
      this._joinedEnd.set(frame.roller, (cb > ca ? sa : -sa) as -1 | 1);
      this._joinedEnd.set(frame.transfer, (ca > cb ? sb : -sb) as -1 | 1);
    }
    for (const item of layout.device || []) {
      const id = String(item.id);
      const unit = item.type === 'rgv' ? this._buildCar(id, item) :
        item.type === 'railCar' ? this._buildForkRgv(id, item) :
          item.type === 'elevator' ? this._buildLift(id, item) :
            item.type === 'conveyor' ? this._buildConveyor(id, item) :
              item.type === 'scanner' ? this._buildScanner(id, item) : this._buildBlock(id, item);
      if (unit) {
        this._units[id] = unit;
        if (unit.motion) this._machines.push(unit);
        unit.group.traverse(object => object.userData.id = id);
        unit.paint();
      }
    }
    this._buildGround();
    this.setGap(this._gap);
  }

  /** 地面：向四周渐隐的网格和中心辉光 */
  private _buildGround(): void {
    const f = this._frame, size = 3 * Math.max(f.w, f.d), lines = Math.min(90, Math.max(12, Math.round(size / (2 * this._step))));
    const material = this._decal('ground', 1, 1, g => {
      const glow = g.createRadialGradient(20, 20, 0, 20, 20, 15);
      const rgb = this._rgb(this._theme.map.grid);
      glow.addColorStop(0, `rgba(${rgb}, ${this._dark ? .5 : .22})`);
      glow.addColorStop(.5, `rgba(${rgb}, ${this._dark ? .18 : .1})`);
      glow.addColorStop(1, `rgba(${rgb}, 0)`);
      g.fillStyle = glow;
      g.fillRect(0, 0, 40, 40);
      g.strokeStyle = this._theme.map.grid;
      g.lineWidth = .035;
      g.globalAlpha = .75;
      g.beginPath();
      for (let i = 0; i <= lines; i++) {
        const at = i * 40 / lines;
        g.moveTo(at, 0); g.lineTo(at, 40);
        g.moveTo(0, at); g.lineTo(40, at);
      }
      g.stroke();
      g.globalAlpha = 1;
      g.globalCompositeOperation = 'destination-in';
      const fade = g.createRadialGradient(20, 20, 4, 20, 20, 20);
      fade.addColorStop(0, '#000');
      fade.addColorStop(1, 'rgba(0, 0, 0, 0)');
      g.fillStyle = fade;
      g.fillRect(0, 0, 40, 40);
    }, 48);
    const ground = this._quad({ x: f.x, z: f.z, w: size, d: size }, PLATE_BOTTOM - 6, material);
    ground.renderOrder = -5;
    this.root.add(ground);
  }

  /** 底板外侧柔光，按底板比例绘制 */
  private _halo(w: number, d: number): MeshBasicMaterial {
    const [cw, ch] = this._right.x !== 0 ? [1.16 * w, d + .16 * w] : [d + .16 * w, 1.16 * w];
    const k = 10 / Math.max(cw, ch), m = .08 * w * k * 40;
    return this._decal(`halo${w}x${d}`, cw * k, ch * k, g => {
      g.shadowColor = this._theme.map['plate-rim'];
      g.shadowBlur = .75 * m * 1.6;
      g.globalAlpha = this._dark ? .55 : .38;
      this._roundRect(g, m, m, cw * k * 40 - 2 * m, ch * k * 40 - 2 * m, 5, this._theme.map['plate-rim']);
    }, 1.6);
  }

  private _rgb(color: string): string {
    const { r, g, b } = new Color(color);
    return [r, g, b].map(n => Math.round(255 * n)).join(', ');
  }

  /** 状态色光斑 */
  private _glow(color: string): MeshBasicMaterial {
    const key = `glow${color}`;
    if (!this._decals.has(key)) {
      const material = this._decal(key, 1, 1, g => {
        const rgb = this._rgb(color);
        const gradient = g.createRadialGradient(20, 20, 2, 20, 20, 20);
        gradient.addColorStop(0, `rgba(${rgb}, .95)`);
        gradient.addColorStop(.45, `rgba(${rgb}, .4)`);
        gradient.addColorStop(1, `rgba(${rgb}, 0)`);
        g.fillStyle = gradient;
        g.fillRect(0, 0, 40, 40);
      });
      if (this._dark) material.blending = AdditiveBlending;
      else material.opacity = .75;
    }
    return this._decals.get(key);
  }

  private _center(cell: FloorCell): { x: number, z: number } {
    return {
      x: (cell.x / pitch + 1) * this._step + this._cell / 2,
      z: (cell.y / pitch + 1) * this._step + this._cell / 2
    };
  }

  private _buildFloor(index: number, floor: Group): void {
    const c = this._theme.map, map = this._maps[index], solid = new Solid(this._light, this._dark ? .62 : .82);
    const up: Point = [this._up.x, this._up.z];
    const f = this._plates[index], size = .92 * this._step;
    // 半透明玻璃底板 + 发光描边 + 外侧柔光
    const line = rounded(f, 5, 5), inside = rounded({ ...f, w: f.w - 1.1, d: f.d - 1.1 }, 4.5, 5);
    const wells: Point[][] = (this._layout.device || [])
      .filter((item: any) => item.type === 'elevator' && (item.layer & (1 << index)) !== 0)
      .map((item: any) => {
        const r = this._rect(item);
        // All four uprights must clear the opening, including the outer returns.
        return rounded(r, .15, 1);
      });
    const plate = new Mesh(new Solid(this._light, this._dark ? .62 : .82).prism(line, PLATE_BOTTOM, PLATE_TOP, c.plate, { color: c.plate, width: .4, side: c['plate-rim'] }, 1, wells).build(), this._plate);
    plate.renderOrder = -2;
    const halo = this._quad({ x: f.x, z: f.z, w: 1.16 * f.w, d: f.d + .16 * f.w }, PLATE_BOTTOM - .2, this._halo(f.w, f.d));
    halo.renderOrder = -3;
    const frame = new Group();
    frame.add(halo, plate, new Mesh(new Solid(this._light, this._dark ? .62 : .82).ring(line, inside, PLATE_TOP + .03, c['plate-rim']).build(), this._solid));
    floor.add(frame);
    // A stacked 2–4-storey warehouse used to carry one opaque ruler over each
    // shaft mouth. Keep a single full base ruler and restore all markings in a cut.
    if (this._maps.length > 4 || (index > 0 && wells.length > 0)) {
      // The extra annotation margins otherwise hide the vertical guides. Remove only those
      // margins in the stack, not any cells, walls, shaft openings or physical height.
      const trim = 1.40 * this._step;
      const rim = rounded({ x: f.x + (this._right.x + this._up.x) * trim / 2,
        z: f.z + (this._right.z + this._up.z) * trim / 2, w: f.w - trim, d: f.d - trim }, 2, 3);
      const slice = new Mesh(new Solid(this._light).prism(rim, PLATE_BOTTOM, PLATE_TOP, c.plate,
        { color: c['plate-rim'], width: .30, side: c.lift }, 1, wells).build(), this._plate);
      slice.renderOrder = -2;
      frame.visible = false;
      floor.add(slice);
      this._frames.push({ full: frame, slice });
    }
    // 整层由近左到远右逐渐提亮，像一束斜光扫过
    const gain = (x: number, z: number) => (this._dark ? .84 : .97) + (this._dark ? .2 : .03) * (((x - f.x) / f.w) * (this._right.x + this._up.x) + ((z - f.z) / f.d) * (this._right.z + this._up.z) + 1);
    const covered = this._footprints(index);
    const shelves: FloorCell[] = [];
    const silhouette = new Solid(this._light, this._dark ? .62 : .82);
    const detailed = (map?.cells.size || 0) <= 2500;
    const segments = (map?.cells.size || 0) > 4000 ? 1 : 2;

    // 方案 B：子母双轨 + 镂空轻型钢托座（全部合并进单层 1 个 BufferGeometry，零新增 Draw Call）
    const byGrid = new Map<string, FloorCell>();
    map?.cells.forEach(cell => byGrid.set(`${Math.round(cell.x / pitch)},${Math.round(cell.y / pitch)}`, cell));
    const step = this._step;
    const gauge = .388 * step; // 对齐四向车 V2 轮距
    const railW = .088 * step;
    const rectPts = (cx: number, cz: number, bw: number, bd: number): Point[] => [
      [cx + bw / 2, cz + bd / 2], [cx - bw / 2, cz + bd / 2], [cx - bw / 2, cz - bd / 2], [cx + bw / 2, cz - bd / 2]
    ];
    const railTop = '#' + new Color(c['track-rim']).lerp(new Color('#ffffff'), this._dark ? .38 : .64).getHexString();
    const railSide = '#' + new Color(c['track-rim']).lerp(new Color(c['car-dark']), this._dark ? .28 : .18).getHexString();
    const rackRailTop = '#' + new Color(c['shelf-top']).lerp(new Color('#ffffff'), this._dark ? .18 : .25).getHexString();
    const rackRailSide = c['shelf-rim'];
    const rackRecess = '#' + new Color(c.shelf).lerp(new Color(c.plate), this._dark ? .42 : .35).getHexString();
    const postCol = '#' + new Color(c['shelf-rim']).lerp(new Color(c['car-dark']), this._dark ? .22 : .36).getHexString();
    const lugCol = '#' + new Color(c['shelf-rim']).lerp(new Color(c['plate-rim']), .42).getHexString();

    map?.cells.forEach(cell => {
      const { x, z } = this._center(cell);
      if (covered.some(r => Math.abs(x - r.x) < r.w / 2 && Math.abs(z - r.z) < r.d / 2)) {
        return;
      }
      const at = { x, z, w: size, d: size };
      const gCell = gain(x, z);
      // The distant floor uses simple prismatic silhouettes, not a scaled copy of the detailed mesh.
      const r = size * .5, track = cell.track;
      silhouette.prism([[x+r, z+r], [x-r, z+r], [x-r, z-r], [x+r, z-r]], PLATE_TOP,
        track ? TRACK_TOP : 0, track ? c.track : c.shelf);

      const gx = Math.round(cell.x / pitch), gz = Math.round(cell.y / pitch);
      const nxP = byGrid.get(`${gx + 1},${gz}`), nxM = byGrid.get(`${gx - 1},${gz}`);
      const nzP = byGrid.get(`${gx},${gz + 1}`), nzM = byGrid.get(`${gx},${gz - 1}`);

      if (cell.track) {
        if (detailed) {
          // 主行车道：下沉轨道槽 + 邻格自动贯通的连续双母轨（顶面 Y=-0.02 精准托住四向车轮）
          solid.prism(rounded({ x, z, w: .94 * step, d: .94 * step }, .04 * step, 1), PLATE_TOP, -.68, c.track, { color: c['track-rim'], width: .14, side: c['track-rim'] }, gCell);
          const conX = !!(nxP || nxM), conZ = !!(nzP || nzM);
          if (conX || !conZ) {
            const x0 = nxM ? -0.5 * step : -(gauge + railW / 2);
            const x1 = nxP ?  0.5 * step :  (gauge + railW / 2);
            for (const s of [-1, 1]) {
              solid.prism(rectPts(x + (x0 + x1) / 2, z + s * gauge, x1 - x0, railW), -.68, -.02, railTop, { color: railTop, width: .06, side: railSide }, gCell);
            }
          }
          if (conZ) {
            const z0 = nzM ? -0.5 * step : -(gauge + railW / 2);
            const z1 = nzP ?  0.5 * step :  (gauge + railW / 2);
            for (const s of [-1, 1]) {
              solid.prism(rectPts(x + s * gauge, z + (z0 + z1) / 2, railW, z1 - z0), -.68, -.02, railTop, { color: railTop, width: .06, side: railSide }, gCell);
            }
          }
          const nr = .065 * step;
          solid.prism(rounded({ x, z, w: 2.8 * nr, d: 2.8 * nr }, 1.4 * nr, 2), -.68, -.64, c['track-rim'], undefined, gCell);
          solid.prism(rounded({ x, z, w: 1.5 * nr, d: 1.5 * nr }, .75 * nr, 2), -.64, -.59, c.node);
        } else {
          solid.prism(rounded(at, .06 * step, 1), PLATE_TOP, TRACK_TOP, c.track, { color: c['track-rim'], width: .2, side: c['track-rim'] }, gCell);
          const nr = .06 * step;
          solid.prism(rounded({ x, z, w: 2 * nr, d: 2 * nr }, nr, 2), TRACK_TOP, TRACK_TOP + .03, c.node);
        }
      }
      else {
        if (detailed) {
          // 货位：轻薄下沉托底 + 四角支撑墩 + 镂空承重子轨框（Y=0.00 齐平轮底与货箱）+ 托盘定位角块
          solid.prism(rounded({ x, z, w: .92 * step, d: .92 * step }, .045 * step, 1), PLATE_TOP, -.94, rackRecess, { color: c['shelf-rim'], width: .12, side: c['shelf-rim'] }, gCell);
          const leg = .105 * step, legOff = .40 * step;
          for (const sx of [-1, 1]) {
            for (const sz of [-1, 1]) {
              solid.prism(rectPts(x + sx * legOff, z + sz * legOff, leg, leg), -.94, -.26, postCol, undefined, gCell);
            }
          }
          const beamW = .115 * step, tieW = .092 * step, span = .90 * step, innerSpan = 2 * gauge - beamW;
          for (const s of [-1, 1]) {
            solid.prism(rectPts(x, z + s * gauge, span, beamW), -.26, 0, rackRailTop, { color: c['shelf-rim'], width: .08, far: c['shelf-top'], up, side: rackRailSide }, gCell);
            solid.prism(rectPts(x + s * gauge, z, tieW, innerSpan), -.26, -.04, rackRailTop, { color: c['shelf-rim'], width: .06, side: rackRailSide }, gCell);
          }
          // 四角微凸精密托盘限位块 + 货位区块外角纤细立柱
          const lug = .11 * step, lugOff = .415 * step;
          const isShelf = (nb?: FloorCell) => !!nb && !nb.track;
          for (const sx of [-1, 1]) {
            for (const sz of [-1, 1]) {
              solid.prism(rectPts(x + sx * lugOff, z + sz * lugOff, lug, lug), 0, .09, lugCol, undefined, gCell);
              const nbX = sx > 0 ? nxP : nxM;
              const nbZ = sz > 0 ? nzP : nzM;
              if (!isShelf(nbX) && !isShelf(nbZ)) {
                solid.prism(rectPts(x + sx * .445 * step, z + sz * .445 * step, .075 * step, .075 * step), PLATE_TOP, .40, postCol, { color: lugCol, width: .04, side: postCol }, gCell);
              }
            }
          }
        } else {
          solid.prism(rounded(at, .06 * step, segments), PLATE_TOP, 0, c.shelf, { color: c['shelf-rim'], width: .2, far: c['shelf-top'], up, side: this._dark ? c.shelf : c['shelf-rim'] }, gCell);
        }
        shelves.push(cell);
      }
    });
    const full = new Mesh(solid.build(), this._solid), coarse = new Mesh(silhouette.build(), this._solid);
    floor.add(full, coarse);
    this._lod.floor(full, coarse);
    // 有货货位：每层一个实例化网格，一次绘制
    const unit = .7 * this._step;
    const goods = new InstancedMesh(this._box(unit, .45 * this._step, unit), this._solid, Math.max(1, shelves.length));
    goods.count = 0;
    goods.frustumCulled = false;
    floor.add(goods);
    this._goods[index] = { mesh: goods, loaded: new Set() };
    this._buildRuler(index, frame);
  }

  /** 本层设备占地（格子不再重复画） */
  private _footprints(index: number): Rect[] {
    return (this._layout.device || [])
      .filter((item: any) => ['conveyor', 'elevator'].includes(item.type) && (item.layer & (1 << index)) !== 0)
      .map((item: any) => this._rect(item));
  }

  private _rect(item: any): Rect {
    return { x: item.pos.x + item.size.x / 2, z: item.pos.y + item.size.y / 2, w: item.size.x, d: item.size.y };
  }

  /** 行列编号印在底板近端和左端，与平面图的坐标一致 */
  private _buildRuler(index: number, floor: Group): void {
    const map = this._maps[index] ?? this._maps.find(m => m);
    if (!map) return;
    const bays = map.width / pitch, rows = map.height / pitch;
    const strip = (n: number, alongRight: boolean, isRow: boolean) => {
      const length = n * this._step, thick = this._step;
      // 编号 1 所在位置到编号 n 的中点
      const mid = this._step + (n - 1) * this._step / 2 + this._cell / 2;
      // 近端边：排在 up 轴的最小一侧；左端边：排在 right 轴的最小一侧
      const at = new Vector3();
      const axis = isRow ? 'z' : 'x', other = isRow ? 'x' : 'z';
      at[axis] = mid;
      const f = this._plates[index], half = other === 'x' ? f.w / 2 : f.d / 2;
      const side = alongRight ? -(this._up[other]) : -(this._right[other]);
      at[other] = f[other] + side * (half - .62 * this._step);
      const material = this._decal(`ruler${n}${alongRight}${isRow}`, alongRight ? n : 1, alongRight ? 1 : n, g => {
        g.fillStyle = this._theme.axis;
        g.font = '600 17px Consolas, monospace';
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        const positive = (alongRight ? this._right[axis] : -this._up[axis]) > 0;
        for (let i = 0; i < n; i++) {
          const label = String((positive ? i : n - 1 - i) + 1).padStart(2, '0');
          alongRight ? g.fillText(label, i * 40 + 20, 20) : g.fillText(label, 20, i * 40 + 20);
        }
      }, Math.min(4, 4000 / (40 * n)));
      const rect = isRow ? { x: at.x, z: at.z, w: thick, d: length } : { x: at.x, z: at.z, w: length, d: thick };
      floor.add(this._quad(rect, PLATE_TOP + .04, material));
    };
    strip(this._wide ? rows : bays, true, this._wide);
    strip(this._wide ? bays : rows, false, !this._wide);
  }

  private _label(element: HTMLElement, parent: Object3D, at: Vector3, floor: () => number): CSS2DObject {
    const host = document.createElement('div');
    host.className = 'plan-label';
    host.appendChild(element);
    const object = new CSS2DObject(host);
    object.position.copy(at);
    parent.add(object);
    this._labels.push({ object, floor });
    return object;
  }

  // ---------------------------------------------------------------- 设备

  /**
   * 四向车外形：黑底盘 + 白壳体 + 两条黑顶升板，前后左右同形，不分车头。
   * 以平面图 40×40 格坐标为单位（短边 34），与 floor.component.html 的 .car 是同一台车，改一处要同步另一处。
   * 顶升板沿屏幕横向，中间留白印车号。同尺寸的车共用几何体
   */
  private _carShape(w: number, d: number): CarShape {
    const key = `${w}x${d}`;
    if (!this._cars.has(key)) {
      const c = this._theme.map, u = Math.min(w, d) / 34, r = this._right, p = this._up;
      const across = (r.x !== 0 ? w : d) / u / 2, upward = (r.x !== 0 ? d : w) / u / 2;
      // a 向右、b 向上，单位为格坐标
      const block = (a: number, b: number, la: number, lb: number, radius: number, segments = 2) => rounded({
        x: (a * r.x + b * p.x) * u, z: (a * r.z + b * p.z) * u, w: (r.x !== 0 ? la : lb) * u, d: (r.x !== 0 ? lb : la) * u
      }, radius * u, segments);
      const hull = (inset: number, radius: number) => block(0, 0, 2 * (across - inset), 2 * (upward - inset), radius, 4);
      const body = new Solid(this._light), gaps = new Solid(this._light);
      for (const [out, half, run, side] of [[r, across, p, upward], [p, upward, r, across]] as [Vector3, number, Vector3, number][]) {
        for (const s of [-1, 1]) {
          for (const t of [-1, 1]) {
            const at = out.clone().multiplyScalar(s * half * u).addScaledVector(run, t * .52 * side * u).setY(3 * u);
            body.wheel(at, out.clone().multiplyScalar(s), 2.8 * u, 2.4 * u, c['car-dark'], c['car-line']);
          }
        }
      }
      body.prism(hull(1.2, 5), 1.5 * u, 5.4 * u, c['car-dark'], { color: c['car-edge'], width: .35 * u, side: c['car-dark'] });
      const shell = hull(3.9, 6), top = hull(4.9, 5.4), deck = 10.4 * u, lift = 11.4 * u;
      const casing = new Solid(this._light, .92).prism(hull(2.2, 5), 5.4 * u, 6.8 * u, '#ffffff');
      casing.prism(shell, 6.8 * u, 7.8 * u, '#ffffff').loft(shell, 7.8 * u, top, deck, '#ffffff');
      casing.prism(top, deck - .1 * u, deck, '#ffffff');
      // 四边居中的避障传感器
      for (const s of [-1, 1]) {
        body.prism(block(s * (across - 4.4), 0, 1.8, 8, .6), 7.6 * u, deck + .15 * u, c['car-dark']);
        body.prism(block(0, s * (upward - 4.4), 8, 1.8, .6), 7.6 * u, deck + .15 * u, c['car-dark']);
        gaps.prism(block(s * (across - 2.95), 0, 2.3, 2 * upward - 18, .3, 1), 5.5 * u, 7.1 * u, c['car-dark']);
        gaps.prism(block(0, s * (upward - 2.95), 2 * across - 18, 2.3, .3, 1), 5.5 * u, 7.1 * u, c['car-dark']);
        body.prism(block(0, s * (upward - 9.2), 2 * across - 14.5, 4, 1.2), deck, lift, c['car-dark'], { color: c['car-edge'], width: .35 * u, side: c['car-dark'] });
      }
      this._cars.set(key, {
        body: body.build(), gaps: gaps.build(), deck, lift, unit: u,
        casing: casing.build(),
        // 货箱顶边外扩，俯视时仍能看到完整的状态色。
        frame: new Solid(this._light).ring(hull(1.5, 4), hull(5.1, 1.5), .42 * Math.min(w, d) + .06, '#ffffff').build(),
        box: this._box(.72 * w, .42 * Math.min(w, d), .72 * d)
      });
    }
    return this._cars.get(key);
  }

  /** 车号贴面，任意长度自动缩到放得下；plate 为载货时货箱顶上的黑底号牌 */
  private _carNumber(id: string, plate: boolean): MeshBasicMaterial {
    const c = this._theme.map;
    return this._decal(`car${plate ? '-plate' : ''}${id}`, .6, .3, g => {
      this._roundRect(g, 0, 0, 24, 12, 2.5, plate ? c['car-dark'] : c.car);
      g.fillStyle = plate ? c.car : c['car-dark'];
      g.font = `bold ${carFont(id, plate ? 11 : 14)}px Consolas, monospace`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(id, 12, 6.5);
    }, 8);
  }

  private _buildCar(id: string, item: any): Unit {
    const c = this._theme.map, w = .93 * (item.size?.x ?? this._cell), d = .93 * (item.size?.y ?? this._cell), m = Math.min(w, d);
    const shape = this._carShape(w, d), u = shape.unit, along = this._right.x !== 0;
    const label = { x: 0, z: 0, w: (along ? 24 : 12) * u, d: (along ? 12 : 24) * u };
    const group = new Group();
    const casing = new Mesh(shape.casing, this._solid), frame = new Mesh(shape.frame, this._solid);
    const gaps = new Mesh(shape.gaps, this._solid);
    const load = new Mesh(shape.box, this._solid);
    load.position.y = shape.lift + .05;
    load.visible = false;
    const loadNumber = this._quad(label, .42 * m + .08, this._carNumber(id, true));
    load.add(frame, loadNumber);
    const glow = this._quad({ x: 0, z: 0, w: 3 * w, d: 3 * d }, .08, this._hidden);
    const pulse = new Mesh(new Solid(this._light, this._dark ? .62 : .82).ring(rounded({ x: 0, z: 0, w: 1.12 * w, d: 1.12 * d }, .28 * m, 5), rounded({ x: 0, z: 0, w: w, d: d }, .25 * m, 5), .1, '#ffffff').build());
    pulse.visible = false;
    this._rings.push(pulse);
    const chassis = new Mesh(shape.body, this._solid), number = this._quad(label, shape.deck + .1, this._carNumber(id, false));
    const led = new Mesh(new BufferGeometry(), this._solid);
    let scultaReady = false;
    group.add(glow, pulse, chassis, casing, led, gaps, number, load);
    group.visible = false;
    const pin = document.createElement('span');
    pin.className = 'plan-pin';
    pin.textContent = id;
    const unit: Unit = {
      id, type: 'rgv', item, group, size: { w, d }, state: 'offline', floor: -1, loaded: load, pin,
      paint: () => {
        // 同尺寸车辆共享几何体，每辆车独立切换状态材质。
        const color = this._stateColor(unit.state);
        casing.material = frame.material = this._tint(color);
        gaps.visible = !scultaReady && unit.state === 'disabled';
        led.visible = scultaReady && !['offline', 'disabled'].includes(unit.state);
        if (led.visible) {
          led.material = this._tint(['error', 'charging'].includes(unit.state) ? color : (this._dark ? '#18f5ff' : '#00c8f8'));
        }
        glow.material = this._glow(color);
        glow.visible = !['offline', 'disabled'].includes(unit.state);
        this._pulses.delete(pulse);
        (pulse.material as MeshBasicMaterial).dispose();
        pulse.material = new MeshBasicMaterial({ color, transparent: true, depthWrite: false });
        pulse.visible = ['running', 'charging', 'error'].includes(unit.state);
        if (pulse.visible) this._pulses.add(pulse);
        pin.style.setProperty('--pin', color);
        // 浅色状态（停用等）用深字，保证看得清
        const { r, g, b } = new Color(color);
        pin.style.color = .3 * r + .59 * g + .11 * b > .7 ? c['car-dark'] : '#fff';
      }
    };
    const tag = this._label(pin, group, new Vector3(0, shape.lift + .42 * m + 1.5, 0), () => group.visible ? unit.floor : -2);
    this._carsWithPins.push({ unit, label: tag });
    const preview = this._models.preview(w, d, 'rgv');
    this._lod.add(group, [
      [chassis, preview.body, preview.body], [casing, preview.shell, preview.shell],
      [led, null, null], [number, null, null], [loadNumber, null, null], [glow, null, null],
      [load, shape.box, shape.box], [frame, shape.frame, shape.frame]
    ], () => id === this.selected || unit.state === 'error');
    const scultaKey = `${w}x${d}:${along ? 1 : 0}`;
    if (!this._scultaCars.has(scultaKey)) {
      this._scultaCars.set(scultaKey, loadScultaCar(w, d, along, this._light, this._dark));
    }
    this._scultaCars.get(scultaKey).then(sculta => {
      if (this._disposed) {
        sculta.body.dispose();
        sculta.casing.dispose();
        sculta.led.dispose();
        return;
      }
      scultaReady = true;
      led.geometry.dispose();
      chassis.geometry = sculta.body;
      casing.geometry = sculta.casing;
      led.geometry = sculta.led;
      load.position.y = sculta.lift + .05;
      number.position.y = (sculta.deck + .08) - (shape.deck + .1);
      number.scale.set(.66, 1, .66);
      tag.position.y = sculta.lift + .42 * m + 1.5;
      unit.paint();
      this._onAssetReady?.();
    }).catch(() => { /* Keep procedural fallback if GLB is unavailable */ });
    return unit;
  }

  /** 设备局部 +Z 指向对接端。转模型，不转地图包围盒、选中环或拾取坐标。 */
  private _machineFrame(item: any, group: Group): { w: number, d: number, model: Group } {
    const r = this._rect(item), axis = String(item.pos.d || (r.w > r.d ? 'x' : 'y'));
    const alongX = axis.replace('-', '') === 'x', model = new Group();
    model.rotation.y = (alongX ? Math.PI / 2 : 0) + (axis.startsWith('-') ? Math.PI : 0);
    group.position.set(r.x, 0, r.z);
    group.add(model);
    return { w: (alongX ? r.d : r.w) - .3, d: (alongX ? r.w : r.d) - .3, model };
  }

  private _machineLoad(w: number, d: number): Mesh {
    const size = .65 * Math.min(w, d);
    const load = new Mesh(this._box(size, .45 * this._step, size), this._solid);
    load.position.y = TRANSFER_TOP + .015;
    load.visible = false;
    return load;
  }

  private _buildChargers(index: number, floor: Group): void {
    const map = this._maps[index];
    if (!map?.chargers.length) return;
    const s = this._cell;
    // GLB normalization: 1 cell ≈ 1 unit, Y is up, the enclosure is on local +X.
    this._chargerAppearance ??= loadScultaCharger(s, this._light, this._dark);
    const hitShape = new BoxGeometry(s*.15,s*.30,s*.64);
    const fallback = new Solid(this._light, this._dark ? .62 : .82)
      .prism(rounded({x:s*.505,z:0,w:s*.075,d:s*.58},s*.023,2), 0, s*.22, '#164955').build();
    for (const dock of map.chargers) {
      const cell = map.cells.get(dock.cell), { x, z } = this._center(cell);
      const frame = new Group(); frame.position.set(x, cell.track ? TRACK_TOP : 0, z);
      frame.rotation.y = dock.yaw; floor.add(frame);
      const body = new Mesh(fallback,this._solid);
      body.name = 'sculta-side-charger'; frame.add(body);
      this._chargerAppearance.then(geometry => {
        if (this._disposed) { geometry.dispose(); return; }
        this._obsoleteGeoms.add(fallback);
        body.geometry = geometry; this._onAssetReady?.();
      }).catch(() => { /* Keep the compact side cabinet if the GLB is unavailable. */ });
      const hit = new Mesh(hitShape,this._hidden);
      hit.position.set(.505*s,.14*s,0); hit.userData.charger = dock.cell; hit.userData.floor = index;
      frame.add(hit); this._chargerHits.push(hit);
    }
  }

  private _buildConveyor(id: string, item: any): Unit {
    const index = this._floors.findIndex((_, i) => (item.layer & (1 << i)) !== 0);
    if (index < 0) return null;
    const group = new Group(), { w, d, model } = this._machineFrame(item, group);
    const kit = this._models.conveyor(w, d);
    const light = new Mesh(kit.indicator, this._hidden);
    const marker = new Mesh(kit.motion, this._tint('#13f1d3'));
    const stripes = new Mesh(kit.stripes, this._solid);
    stripes.visible = marker.visible = false;
    const load = this._machineLoad(w, d);
    const transfer = item.model === 'transfer';
    const dispenser = item.model === 'dispenser';
    if (transfer) load.position.y = TRANSFER_TOP + .38;
    if (dispenser) {
      const dispD = 1.66 * Math.min(w / 1.86, d / 1.66);
      if (d > dispD + 1.0) load.position.z = dispD / 2;
    }
    const joinEnd = this._joinedEnd.get(id) ?? 0;
    const bed = new Mesh(kit.bed, this._solid);
    model.add(bed, light, marker, stripes, load);
    this._floors[index].add(group);
    const unit: Unit = {
      id, type: 'conveyor', item, group, size: this._rect(item), state: 'offline', floor: index, loaded: load,
      marker, travel: d * .76, stripes, radius: kit.radius,
      motion: new EquipmentMotion('conveyor', id, [index + 1], () => !!this._reduce?.matches),
      paint: () => light.material = this._tint(this._stateColor(unit.state))
    };
    if (!dispenser) {
      const preview = this._models.preview(w, d, 'belt');
      this._lod.add(group, [[bed, preview.middle, preview.far], [light, kit.indicator, kit.indicator],
        [stripes, null, null]], () => id === this.selected || unit.state === 'error');
    }
    const scultaKey = `${w}x${d}:${joinEnd}`;
    const cache = dispenser ? this._scultaDispensers : transfer ? this._scultaTransfers : this._scultaConveyors;
    if (!cache.has(scultaKey)) {
      cache.set(scultaKey, dispenser
        ? loadScultaDispenser(w, d, this._light, this._dark)
        : (transfer ? loadScultaTransfer : loadScultaConveyor)(w, d, this._light, this._dark, joinEnd));
    }
    cache.get(scultaKey).then(sculta => {
      if (this._disposed) {
        sculta.bed.dispose();
        sculta.indicator.dispose();
        return;
      }
      this._obsoleteGeoms.add(bed.geometry);
      this._obsoleteGeoms.add(light.geometry);
      bed.geometry = sculta.bed;
      light.geometry = sculta.indicator;
      unit.radius = sculta.radius;
      unit.paint();
      this._onAssetReady?.();
    }).catch(() => { /* Keep procedural fallback if GLB is unavailable */ });
    return unit;
  }

  /** 单叉有轨 RGV 的轨道包围矩形 */
  private _railRect(item: any): Rect | null {
    const from = Number(item.rail?.from), to = Number(item.rail?.to);
    if (!Number.isFinite(from) || !Number.isFinite(to) || to <= from) return null;
    const alongX = String(item.pos?.d || 'x').replace('-', '') === 'x';
    const sx = Number(item.size?.x) || this._cell, sy = Number(item.size?.y) || this._cell;
    return alongX
      ? { x: (from + to) / 2, z: Number(item.pos?.y ?? 0) + sy / 2, w: to - from, d: sy }
      : { x: Number(item.pos?.x ?? 0) + sx / 2, z: (from + to) / 2, w: sx, d: to - from };
  }

  /** 单叉有轨 RGV：轨道仿照四向车双母轨用轻量几何直出，车体异步升级为 Sculta 单叉 RGV 模型 */
  private _buildForkRgv(id: string, item: any): Unit {
    const index = this._floors.findIndex((_, i) => (item.layer & (1 << i)) !== 0);
    if (index < 0) return null;
    const c = this._theme.map;
    const railRect = this._railRect(item);
    const axis = String(item.pos?.d || 'x');
    const alongX = axis.replace('-', '') === 'x';
    const sx = Number(item.size?.x) || this._cell, sy = Number(item.size?.y) || this._cell;
    const across = (alongX ? sy : sx) - .3;
    const carLen = Math.min(railRect ? (alongX ? railRect.w : railRect.d) : across * 1.35, Math.max((alongX ? sx : sy) * 1.55, across * 1.16));

    // 1. 仿照四向车双轨风格的轻量地面双钢轨 + 枕木 + 两端琥珀止挡器（零额外 GLB）
    if (railRect) {
      const solid = new Solid(this._light, this._dark ? .62 : .82);
      const len = alongX ? railRect.w : railRect.d;
      const half = len / 2, gauge = across * .403;
      const darkSteel = new Color(c['track-rim']).lerp(new Color(c['car-dark']), .68).getStyle();
      const brightRail = new Color(c['track-rim']).lerp(new Color('#ffffff'), .52).getStyle();
      const sleeperCol = new Color(c['car-dark']).lerp(new Color(c['track']), .22).getStyle();
      const rect = (a: number, b: number, la: number, lb: number) =>
        rounded({ x: alongX ? railRect.x + a : railRect.x + b, z: alongX ? railRect.z + b : railRect.z + a, w: alongX ? la : lb, d: alongX ? lb : la }, .08, 1);
      // 轨床与等距枕木
      for (let t = -half + 2.5; t <= half - 2.5; t += 5.5) {
        solid.prism(rect(t, 0, .95, across * .92), PLATE_TOP, PLATE_TOP + .14, sleeperCol);
      }
      // 双钢轨（暗轨座 + 亮金属轨冠）
      for (const s of [-1, 1]) {
        solid.prism(rect(0, s * gauge, len - .6, .72), PLATE_TOP, PLATE_TOP + .24, darkSteel);
        solid.prism(rect(0, s * gauge, len - .6, .42), PLATE_TOP + .24, PLATE_TOP + .38, brightRail);
      }
      // 左侧安全滑触线（琥珀色细轨）
      solid.prism(rect(0, -across * .49, len - 2.4, .28), PLATE_TOP + .16, PLATE_TOP + .62, '#ffad1f');
      // 两端液压防撞止挡器
      for (const end of [-1, 1]) {
        const at = end * (half - .55);
        solid.prism(rect(at, 0, .6, across * .84), PLATE_TOP + .18, PLATE_TOP + .46, darkSteel);
        for (const s of [-1, 1]) {
          solid.prism(rect(at, s * gauge, .9, .9), PLATE_TOP, PLATE_TOP + .92, darkSteel);
          solid.prism(rect(at, s * gauge, 1.0, 1.0), PLATE_TOP + .92, PLATE_TOP + 1.25, '#ffad1f');
        }
      }
      this._floors[index].add(new Mesh(solid.build(), this._solid));
    }

    // 2. 轨上单叉 RGV 车体（立即可见于轨道上，异步替换为 Sculta 单叉套件）
    const rect = this._rect(item);
    const group = new Group();
    group.position.set(rect.x, 0, rect.z);
    const model = new Group();
    model.rotation.y = (alongX ? Math.PI / 2 : 0) + (axis.startsWith('-') ? Math.PI : 0);
    group.add(model);

    const fallback = new Solid(this._light, this._dark ? .62 : .82);
    fallback.prism(rounded({ x: 0, z: 0, w: across * .94, d: carLen * .96 }, .4, 2), PLATE_TOP + .38, PLATE_TOP + 1.35, c.conveyor);
    fallback.prism(rounded({ x: 0, z: -carLen * .32, w: across * .84, d: carLen * .26 }, .3, 2), PLATE_TOP + 1.35, PLATE_TOP + 2.85, '#1b3150');
    const fallbackForks = new Solid(this._light, this._dark ? .62 : .82);
    for (const fz of [-.10 * carLen, .26 * carLen]) {
      fallbackForks.prism(rounded({ x: 0, z: fz, w: across * 1.02, d: 1.1 }, .18, 1), TRANSFER_TOP - .32, TRANSFER_TOP, '#d7e7f7');
    }
    const body = new Mesh(fallback.build(), this._solid);
    const forkBase = new Mesh(new BufferGeometry(), this._solid);
    const forkMid = new Mesh(new BufferGeometry(), this._solid);
    const forkTop = new Mesh(fallbackForks.build(), this._solid);
    const led = new Mesh(new BufferGeometry(), this._hidden);
    const loadSpan = Math.min(across, this._cell - .3);
    const load = this._machineLoad(loadSpan, loadSpan);
    load.position.z = -.26 * (carLen / 2.04);
    model.add(body, forkBase, forkMid, forkTop, led, load);
    this._floors[index].add(group);

    const pin = document.createElement('span');
    pin.className = 'plan-pin';
    pin.textContent = id;
    const unit: Unit = {
      id, type: 'railCar', item, group, size: { w: alongX ? carLen : across, d: alongX ? across : carLen },
      state: 'offline', floor: index, loaded: load, pin,
      forkBase, forkMid, forkTop, forkRotY: model.rotation.y, forkStroke: across * .65,
      forkLiftH: .24, loadBaseY: TRANSFER_TOP + .015,
      forkExt: 0, forkTargetExt: 0, lastForkDir: 1,
      paint: () => {
        const color = this._stateColor(unit.state);
        led.visible = !['offline', 'disabled'].includes(unit.state);
        if (led.visible) {
          led.material = this._tint(unit.state === 'error' ? color : (this._dark ? '#18f5ff' : '#00c8f8'));
        }
        pin.style.setProperty('--pin', color);
        const { r, g, b } = new Color(color);
        pin.style.color = .3 * r + .59 * g + .11 * b > .7 ? c['car-dark'] : '#fff';
      }
    };
    const tag = this._label(pin, group, new Vector3(0, TRANSFER_TOP + 4.4, 0), () => group.visible ? unit.floor : -2);
    this._carsWithPins.push({ unit, label: tag });

    const scultaKey = `${across}x${carLen}`;
    if (!this._scultaForkRgvs.has(scultaKey)) {
      this._scultaForkRgvs.set(scultaKey, loadScultaForkRgv(across, carLen, this._light, this._dark));
    }
    this._scultaForkRgvs.get(scultaKey).then(sculta => {
      if (this._disposed) {
        sculta.body.dispose();
        sculta.forkBase.dispose();
        sculta.forkMid.dispose();
        sculta.forkTop.dispose();
        sculta.indicator.dispose();
        return;
      }
      this._obsoleteGeoms.add(body.geometry);
      this._obsoleteGeoms.add(forkBase.geometry);
      this._obsoleteGeoms.add(forkMid.geometry);
      this._obsoleteGeoms.add(forkTop.geometry);
      this._obsoleteGeoms.add(led.geometry);
      body.geometry = sculta.body;
      forkBase.geometry = sculta.forkBase;
      forkMid.geometry = sculta.forkMid;
      forkTop.geometry = sculta.forkTop;
      led.geometry = sculta.indicator;
      unit.loadBaseY = sculta.top + .015;
      load.position.z = sculta.forkCenterZ;
      this._applyForkPose(unit, Number(unit.forkExt ?? 0));
      unit.paint();
      this._onAssetReady?.();
    }).catch(() => { /* Keep procedural fallback if GLB is unavailable */ });
    return unit;
  }

  private _buildLift(id: string, item: any): Unit {
    const layers = this._floors.map((_, i) => i).filter(i => (item.layer & (1 << i)) !== 0);
    if (!layers.length) return null;
    const group = new Group(), { w, d, model } = this._machineFrame(item, group);
    const kit = this._models.lift(w, d);
    const guides = new Mesh(kit.guides, this._solid), crown = new Mesh(kit.crown, this._solid);
    const light = new Mesh(kit.indicator, this._hidden);
    const stations = layers.map(i => new Mesh(kit.station(i + 1), this._solid));
    const carriage = new Group(), load = this._machineLoad(w, d);
    const transferLamp = new Mesh(kit.transferLamp, this._tint('#13f1d3'));
    transferLamp.visible = false;
    const deck = new Mesh(kit.car, this._solid);
    carriage.add(deck, load, transferLamp);
    crown.add(light);
    model.add(guides, ...stations, crown, carriage);
    this.root.add(group);
    const unit: Unit = {
      id, type: 'elevator', item, group, size: this._rect(item), state: 'offline', floor: layers[0], loaded: load,
      carriage, level: null, transferLamp,
      motion: new EquipmentMotion('elevator', id, layers.map(i => i + 1), () => !!this._reduce?.matches),
      arrange: () => {
        const low = this._solo < 0 ? layers[0] : this._solo, high = this._solo < 0 ? layers[layers.length - 1] : this._solo;
        group.visible = layers.includes(low) && (!this._shaft || this._shaft === id);
        stations.forEach((part, k) => {
          part.position.y = this._y(layers[k]);
          part.visible = this._solo < 0 || layers[k] === this._solo;
        });
        const head = .75 * this._step;
        guides.position.y = this._y(low);
        guides.scale.y = this._y(high) - this._y(low) + head;
        crown.position.y = this._y(high) + head;
        carriage.visible = unit.level !== null && (this._solo < 0 || this._solo === unit.level);
        if (carriage.visible) carriage.position.y = this._y(unit.level);
        // When position is unknown, selection points to the machine head, never a false floor.
        if (this._selected?.id === id && this._selected.mesh) {
          this._selected.mesh.position.y = carriage.visible ? carriage.position.y + .5 : crown.position.y + .8;
        }
      },
      paint: () => light.material = this._tint(this._stateColor(unit.state))
    };
    const preview = this._models.preview(w, d, 'lift');
    this._lod.add(group, [[guides, preview.middle, preview.far], [crown, preview.crown, preview.crown],
      [deck, preview.deck, preview.deck], [light, kit.indicator, kit.indicator],
      ...stations.map(s => [s, preview.station, preview.station] as [Mesh, BufferGeometry, BufferGeometry])
    ], () => id === this.selected || unit.state === 'error' || this._shaft === id);
    const scultaKey = `${w}x${d}`;
    if (!this._scultaLifts.has(scultaKey)) {
      this._scultaLifts.set(scultaKey, loadScultaLift(w, d, this._light, this._dark));
    }
    this._scultaLifts.get(scultaKey).then(sculta => {
      if (this._disposed) {
        sculta.guides.dispose();
        sculta.crown.dispose();
        sculta.indicator.dispose();
        sculta.car.dispose();
        sculta.transferLamp.dispose();
        return;
      }
      this._obsoleteGeoms.add(guides.geometry);
      this._obsoleteGeoms.add(crown.geometry);
      this._obsoleteGeoms.add(light.geometry);
      this._obsoleteGeoms.add(deck.geometry);
      this._obsoleteGeoms.add(transferLamp.geometry);
      guides.geometry = sculta.guides;
      crown.geometry = sculta.crown;
      light.geometry = sculta.indicator;
      deck.geometry = sculta.car;
      transferLamp.geometry = sculta.transferLamp;
      stations.forEach((part, k) => {
        this._obsoleteGeoms.add(part.geometry);
        part.geometry = sculta.station(layers[k] + 1, k === 0);
      });
      unit.paint();
      this._onAssetReady?.();
    }).catch(() => { /* Keep procedural fallback if GLB is unavailable */ });
    return unit;
  }

  /** 工业立柱固定式扫码器：接入 Sculta 扫码枪模型，并驱动激光光幕、扫描线与顶灯的实时扫码闪烁动画 */
  private _buildScanner(id: string, item: any): Unit {
    const index = this._floors.findIndex((_, i) => (item.layer & (1 << i)) !== 0);
    if (index < 0) return null;
    const rect = this._rect(item);
    const group = new Group();
    const { w, d, model } = this._machineFrame(item, group);

    const fallback = new Solid(this._light, this._dark ? .62 : .82)
      .prism(rounded({ x: 0, z: 0, w: Math.min(w, 2.2), d: Math.min(d, 2.4) }, .28, 2), PLATE_TOP, Math.max(2.6, item.size.z || 0), '#1f3652').build();
    const body = new Mesh(fallback, this._solid);
    body.name = 'sculta-barcode-scanner';
    const indicator = new Mesh(new BufferGeometry(), this._hidden);
    const fanMat = new MeshBasicMaterial({
      color: this._dark ? '#ff243d' : '#ff1430',
      transparent: true,
      opacity: 0,
      depthWrite: false,
      side: DoubleSide,
      ...(this._dark ? { blending: AdditiveBlending } : {})
    });
    const beamMat = new MeshBasicMaterial({
      color: this._dark ? '#ff4d63' : '#ff0a28',
      transparent: true,
      opacity: 0,
      depthWrite: false,
      side: DoubleSide
    });
    const strobeMat = new MeshBasicMaterial({
      color: '#ff2b3a',
      transparent: true,
      opacity: 0
    });
    const fan = new Mesh(new BufferGeometry(), fanMat);
    const beam = new Mesh(new BufferGeometry(), beamMat);
    const strobe = new Mesh(new BufferGeometry(), strobeMat);
    fan.renderOrder = 4;
    beam.renderOrder = 5;
    strobe.renderOrder = 5;
    fan.visible = beam.visible = strobe.visible = false;
    // Translucent scan rays should not intercept clicks aimed at adjacent conveyors or cells.
    fan.raycast = () => {};
    beam.raycast = () => {};

    model.add(body, indicator, fan, beam, strobe);
    this._floors[index].add(group);

    let scultaReady = false;
    const unit: Unit = {
      id, type: 'scanner', item, group, size: { w: rect.w, d: rect.d }, state: 'offline', floor: index,
      paint: () => {
        if (!scultaReady) {
          body.material = this._tint(this._stateColor(unit.state));
          return;
        }
        body.material = this._solid;
        indicator.material = this._tint(this._stateColor(unit.state));
        indicator.visible = unit.state !== 'disabled';
        if (unit.state === 'disabled') {
          fan.visible = beam.visible = strobe.visible = false;
        }
      }
    };

    let hash = 0;
    for (let i = 0; i < id.length; i++) hash = ((hash * 31) + id.charCodeAt(i)) | 0;
    const fx = { unit, fan, beam, strobe, fanMat, beamMat, strobeMat, phase: Math.abs(hash % 1000) * 1.9 };
    this._scanners.push(fx);

    const scultaKey = `${w}x${d}`;
    if (!this._scultaScanners.has(scultaKey)) {
      this._scultaScanners.set(scultaKey, loadScultaScanner(w, d, this._light, this._dark));
    }
    this._scultaScanners.get(scultaKey).then(sculta => {
      if (this._disposed) {
        sculta.body.dispose();
        sculta.indicator.dispose();
        sculta.laserFan.dispose();
        sculta.laserBeam.dispose();
        sculta.strobe.dispose();
        return;
      }
      this._obsoleteGeoms.add(body.geometry);
      this._obsoleteGeoms.add(indicator.geometry);
      this._obsoleteGeoms.add(fan.geometry);
      this._obsoleteGeoms.add(beam.geometry);
      this._obsoleteGeoms.add(strobe.geometry);
      body.geometry = sculta.body;
      indicator.geometry = sculta.indicator;
      fan.geometry = sculta.laserFan;
      beam.geometry = sculta.laserBeam;
      strobe.geometry = sculta.strobe;
      scultaReady = true;
      unit.paint();
      this._tickScanners(performance.now());
      this._onAssetReady?.();
    }).catch(() => { /* Keep procedural fallback if GLB is unavailable */ });

    return unit;
  }

  /** 充电机以及没有专门造型的设备：按地图尺寸画成状态色方块 */
  private _buildBlock(id: string, item: any): Unit {
    const index = this._floors.findIndex((_, i) => (item.layer & (1 << i)) !== 0);
    if (index < 0) return null;
    const rect = this._rect(item), group = new Group();
    group.position.set(rect.x, 0, rect.z);
    const body = new Mesh(new Solid(this._light, this._dark ? .62 : .82)
      .prism(rounded({ x: 0, z: 0, w: rect.w, d: rect.d }, .5, 2), PLATE_TOP, Math.max(1.6, item.size.z || 0), '#ffffff').build());
    group.add(body);
    this._floors[index].add(group);
    const unit: Unit = {
      id, type: item.type, item, group, size: { w: rect.w, d: rect.d }, state: 'offline', floor: index,
      paint: () => body.material = this._tint(this._stateColor(unit.state))
    };
    return unit;
  }

  // ---------------------------------------------------------------- 图元

  /** 货箱：橙色箱体 + 封箱带 */
  private _box(w: number, h: number, d: number): BufferGeometry {
    const c = this._theme.map, r = .06 * Math.min(w, d);
    const solid = new Solid(this._light, this._dark ? .62 : .82).prism(rounded({ x: 0, z: 0, w, d }, r, 1), 0, h, this._theme.state.loaded, { color: c['goods-rim'], width: .035 * Math.min(w, d), far: c['goods-rim'], up: [this._up.x + this._right.x, this._up.z + this._right.z] });
    const tape = new Color(this._theme.state.loaded).lerp(new Color('#ffffff'), .6).getStyle();
    const along = this._right.x !== 0;
    solid.prism(rounded({ x: 0, z: 0, w: along ? .94 * w : .1 * w, d: along ? .1 * d : .94 * d }, .02, 1), h, h + .04, tape);
    return solid.build();
  }

  /** 顶面贴图：贴图的右/上与屏幕默认朝向一致，文字始终是正的 */
  private _quad(rect: Rect, y: number, material: MeshBasicMaterial): Mesh {
    const r = this._right, u = this._up;
    const hr = (r.x !== 0 ? rect.w : rect.d) / 2, hu = (r.x !== 0 ? rect.d : rect.w) / 2;
    const at = (a: number, b: number) => [rect.x + r.x * a * hr + u.x * b * hu, y, rect.z + r.z * a * hr + u.z * b * hu];
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute([
      ...at(-1, -1), ...at(1, -1), ...at(1, 1), ...at(-1, -1), ...at(1, 1), ...at(-1, 1)], 3));
    geometry.setAttribute('uv', new Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1], 2));
    return new Mesh(geometry, material);
  }

  /** 以平面图的 40×40 格坐标作画，相同内容共用一张贴图 */
  private _decal(key: string, cw: number, ch: number, draw: (g: CanvasRenderingContext2D) => void, scale = 4): MeshBasicMaterial {
    let material = this._decals.get(key);
    if (!material) {
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(4, Math.round(cw * 40 * scale));
      canvas.height = Math.max(4, Math.round(ch * 40 * scale));
      const g = canvas.getContext('2d');
      g.scale(scale, scale);
      draw(g);
      const texture = new CanvasTexture(canvas);
      texture.anisotropy = 8;
      material = new MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false });
      this._decals.set(key, material);
    }
    return material;
  }

  private _roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number, fill: string, stroke?: string, width = 1): void {
    g.beginPath();
    g.moveTo(x + r, y);
    g.arcTo(x + w, y, x + w, y + h, r);
    g.arcTo(x + w, y + h, x, y + h, r);
    g.arcTo(x, y + h, x, y, r);
    g.arcTo(x, y, x + w, y, r);
    g.closePath();
    g.fillStyle = fill;
    g.fill();
    if (stroke) {
      g.strokeStyle = stroke;
      g.lineWidth = width;
      g.stroke();
    }
  }

  private _tint(color: string): MeshBasicMaterial {
    let material = this._tints.get(color);
    if (!material) {
      this._tints.set(color, material = new MeshBasicMaterial({ color, vertexColors: true, side: DoubleSide }));
    }
    return material;
  }

  private _stateColor(state: string): string {
    return this._theme.state[state] || this._theme.state.offline;
  }

  // ---------------------------------------------------------------- 数据

  /** data 为合并后的设备数据，change 为本次推送 */
  public refresh(id: string, data: any, change: any, tween: boolean): void {
    const unit = this._units[id];
    if (!unit || (unit.motion && this._simulated)) return;
    const state = unit.type === 'rgv' ? vehicleDisplayState(data) :
      data.enabled === false || data.enabled === 0 ? 'disabled' : data.state || 'offline';
    // 输送线/提升机状态字非 0/1/2 都会报 error，有故障码才算真故障
    const alarm = state === 'error' && Number(data.error) > 0;
    if (state !== unit.state || alarm !== unit.alarm) {
      unit.state = state;
      unit.alarm = alarm;
      unit.paint();
    }
    if (change.loaded !== undefined && change.loaded !== null && unit.loaded) {
      unit.loaded.visible = !!change.loaded;
    }
    if (unit.type === 'elevator') {
      const floor = Number(data.raw?.currentLayer ?? data.raw?.positionlayer ?? data.raw?.layer);
      unit.level = !['offline', 'disabled'].includes(state) && Number.isInteger(floor) &&
        floor >= 1 && floor <= this._floors.length && (unit.item.layer & (1 << (floor - 1))) ? floor - 1 : null;
      unit.arrange();
    }
    if (unit.type === 'rgv' && data.positionUnknown === true) {
      if (unit.group.visible) {
        this._moves.get(id)?.stop();
        unit.group.visible = false;
        this._syncLabels();
        this._syncPins();
      }
      if (unit.loaded) unit.loaded.visible = false;
    } else if (unit.type === 'rgv' || unit.type === 'railCar') {
      this._moveCar(unit, change.raw ?? data.raw, tween);
      if (unit.type === 'railCar') this._updateFork(unit, data, tween);
    }
  }

  /** 根据目标站台相对轨道车的位置，求 model 局部 +X 轴上的伸叉方向（+1 / -1） */
  private _resolveForkDir3D(unit: Unit, data: any): -1 | 1 {
    const rotY = Number(unit.forkRotY ?? 0);
    const lx = Math.cos(rotY), lz = -Math.sin(rotY);
    const cx = unit.group.position.x, cz = unit.group.position.z;
    const targetId = data?.forkTarget ? String(data.forkTarget) : '';
    const target = targetId ? this._units[targetId] : null;
    if (target) {
      const dot = (target.group.position.x - cx) * lx + (target.group.position.z - cz) * lz;
      return dot >= 0 ? 1 : -1;
    }
    // 兜底：目标指令尚未返回时，按同层沿轨邻接输送机位置与载货状态匹配
    const tx = -lz, tz = lx; // 沿轨切向单位向量
    let posHit: Unit | null = null, negHit: Unit | null = null;
    for (const candidate of Object.values(this._units)) {
      if (candidate.type !== 'conveyor' || candidate.floor !== unit.floor) continue;
      const dx = candidate.group.position.x - cx;
      const dz = candidate.group.position.z - cz;
      const alongDist = Math.abs(dx * tx + dz * tz);
      const sideProj = dx * lx + dz * lz;
      if (alongDist > this._step * .7 || Math.abs(sideProj) < 1) continue;
      if (sideProj > 0 && (!posHit || sideProj < (posHit.group.position.x - cx) * lx + (posHit.group.position.z - cz) * lz)) {
        posHit = candidate;
      } else if (sideProj < 0 && (!negHit || Math.abs(sideProj) < Math.abs((negHit.group.position.x - cx) * lx + (negHit.group.position.z - cz) * lz))) {
        negHit = candidate;
      }
    }
    if (posHit && !negHit) return 1;
    if (negHit && !posHit) return -1;
    if (posHit && negHit) {
      const carLoaded = !!data?.loaded;
      const posLoaded = !!posHit.loaded?.visible;
      const negLoaded = !!negHit.loaded?.visible;
      if (!carLoaded && posLoaded !== negLoaded) return posLoaded ? 1 : -1;
      if (carLoaded && posLoaded !== negLoaded) return posLoaded ? -1 : 1;
    }
    return unit.lastForkDir === -1 ? -1 : 1;
  }

  /** 同步应用单叉轨道车 3D 微升降（消除与输送线滚筒穿模）与三级货叉/随动货物伸缩姿态 */
  private _applyForkPose(unit: Unit, v: number): void {
    const stroke = Number(unit.forkStroke ?? 10);
    const liftMax = Number(unit.forkLiftH ?? .24);
    const baseY = Number(unit.loadBaseY ?? (TRANSFER_TOP + .015));
    const ext = Math.abs(v);
    const t = Math.min(1, ext / .32);
    const liftY = t * t * (3 - 2 * t) * liftMax;
    unit.forkExt = v;
    if (unit.forkBase) unit.forkBase.position.y = liftY;
    if (unit.forkMid) {
      unit.forkMid.position.x = v * stroke * .48;
      unit.forkMid.position.y = liftY;
    }
    if (unit.forkTop) {
      unit.forkTop.position.x = v * stroke;
      unit.forkTop.position.y = liftY;
    }
    if (unit.loaded) {
      unit.loaded.position.x = v * stroke;
      unit.loaded.position.y = baseY + liftY;
    }
  }

  /** 驱动单叉轨道车 3D 二级中叉 / 三级上叉与随动货物平滑伸缩 */
  private _updateFork(unit: Unit, data: any, tween: boolean): void {
    const forkMid = unit.forkMid as Mesh | undefined;
    const forkTop = unit.forkTop as Mesh | undefined;
    if (!forkMid || !forkTop) return;
    const active = !['offline', 'disabled'].includes(unit.state) && data?.raw?.fork1Middle === false;
    const targetExt: -1 | 0 | 1 = active ? this._resolveForkDir3D(unit, data) : 0;
    if (active) unit.lastForkDir = targetExt;
    if (unit.forkTargetExt === targetExt) return;
    unit.forkTargetExt = targetExt;
    this._forkTweens.get(unit.id)?.stop();
    if (!tween) {
      this._applyForkPose(unit, targetExt);
      return;
    }
    const from = Number(unit.forkExt ?? 0);
    this._forkTweens.set(unit.id, new Tween({ v: from }).to({ v: targetExt }, 520)
      .easing(Easing.Cubic.InOut)
      .onUpdate(p => this._applyForkPose(unit, p.v))
      .start());
  }

  private _moveCar(unit: Unit, raw: any, tween: boolean): void {
    // 有轨单叉 RGV：保持在其所属楼层轨道上，按后端上报的连续 mm 坐标（或离散列号）沿轨道轴滑动并裁剪到轨道起止区间
    if (unit.item?.rail) {
      const alongX = String(unit.item.pos?.d || 'x').replace('-', '') === 'x';
      const { pos, size, rail } = unit.item;
      const k = Number(pos?.k ?? this._step), b = Number(pos?.b ?? -this._step);
      const sx = size?.x ?? this._cell, sy = size?.y ?? this._cell;
      const center = railCarWorldCenter(raw, {
        axis: alongX ? 'x' : 'y',
        step: this._step,
        slotAlong: alongX ? sx : sy,
        k, b,
        mmPerStep: Number(rail?.mmPerStep) > 0 ? Number(rail.mmPerStep) : undefined,
        mmOffset: Number.isFinite(Number(rail?.mmOffset)) ? Number(rail.mmOffset) : undefined,
        stops: Array.isArray(rail?.stops) ? rail.stops : undefined
      });
      if (center === null) return;
      const half = (alongX ? unit.size.w : unit.size.d) / 2;
      const target = Math.max(rail.from + half, Math.min(rail.to - half, center));
      const x = alongX ? target : unit.group.position.x;
      const z = alongX ? unit.group.position.z : target;
      if (unit.x === x && unit.z === z) return;
      unit.x = x;
      unit.z = z;
      this._moves.get(unit.id)?.stop();
      if (!tween) { unit.group.position.set(x, 0, z); return; }
      const from = unit.group.position;
      this._moves.set(unit.id, new Tween({ x: from.x, z: from.z }).to({ x, z }, 200).easing(Easing.Quadratic.Out)
        .onUpdate(p => unit.group.position.set(p.x, 0, p.z)).start());
      return;
    }
    const tier = Number(raw?.Tier), bay = Number(raw?.Bay), row = Number(raw?.Row);
    if (![tier, bay, row].every(n => Number.isFinite(n) && n >= 1) || !this._floors[tier - 1]) return;
    const { pos, size } = unit.item;
    const k = Number(pos?.k ?? this._step), b = Number(pos?.b ?? -this._step);
    const sx = size?.x ?? this._cell, sy = size?.y ?? this._cell;
    const x = k * (bay + 1) + b + sx / 2, z = k * (row + 1) + b + sy / 2;
    const jump = !tween || !unit.group.visible || unit.floor !== tier - 1;
    if (unit.floor !== tier - 1) {
      unit.floor = tier - 1;
      this._floors[tier - 1].add(unit.group);
    }
    unit.group.visible = true;
    this._syncLabels();
    this._syncPins();
    if (unit.x === x && unit.z === z && !jump) return;
    unit.x = x;
    unit.z = z;
    this._moves.get(unit.id)?.stop();
    if (jump) {
      unit.group.position.set(x, 0, z);
      return;
    }
    const from = unit.group.position;
    this._moves.set(unit.id, new Tween({ x: from.x, z: from.z }).to({ x, z }, 320).easing(Easing.Quadratic.Out)
      .onUpdate(p => unit.group.position.set(p.x, 0, p.z)).start());
  }

  /** Separate visual channel: no mutations to device.data, control state, vehicles, or inventory. */
  public refreshEquipment(snapshot: Readonly<Record<string, VisualEquipment>>): void {
    this._simulated = true;
    const now = performance.now();
    for (const unit of this._machines) {
      unit.motion.accept(snapshot[unit.id], now);
      this._paintEquipment(unit);
    }
  }

  private _paintEquipment(unit: Unit): void {
    const { sample, position, directionPhase } = unit.motion;
    const status = sample?.status;
    const state = status === 'fault' ? 'error' : status === 'paused' ? 'hand' : status || 'offline';
    if (unit.state !== state) {
      unit.state = state;
      unit.paint();
    }
    unit.loaded.visible = sample?.loaded === true;
    if (unit.marker) {
      // The normal longitudinal hint cannot indicate an embedded lift, cross-feed, or pallet dispenser.
      unit.marker.visible = unit.item.model !== 'transfer' && unit.item.model !== 'dispenser' && directionPhase !== null;
      unit.stripes.visible = unit.marker.visible;
      if (unit.marker.visible) {
        unit.marker.position.z = directionPhase * unit.travel;
        // All rollers share one rim-highlight buffer. Move it through the actual cylinder arc.
        // Units are indicative direction only: the simulator reports no RPM or package progress.
        const angle = directionPhase * Math.PI * 6;
        unit.stripes.position.y = TRANSFER_TOP - unit.radius + unit.radius * Math.cos(angle);
        unit.stripes.position.z = unit.radius * Math.sin(angle);
      }
    } else {
      unit.transferLamp.visible = sample?.status === 'running' && sample.atLayer && sample.transfer;
      const level = position === null ? null : position - 1;
      if (unit.level !== level) {
        unit.level = level;
        unit.arrange();
      }
    }
  }

  public refreshCell(id: string, loaded: boolean): void {
    const index = Number(id.slice(0, 2)) - 1, goods = this._goods[index];
    if (goods && typeof loaded === 'boolean') this._observed.add(index);
    const cell = this._maps[index]?.cells.get(id);
    if (!goods || !cell || cell.track || goods.loaded.has(id) === !!loaded) return;
    loaded ? goods.loaded.add(id) : goods.loaded.delete(id);
    if (!this._goodsDirty.size) {
      Promise.resolve().then(() => this._rebuildGoods());
    }
    this._goodsDirty.add(index);
  }

  private _rebuildGoods(): void {
    const matrix = new Matrix4();
    for (const index of this._goodsDirty) {
      const { mesh, loaded } = this._goods[index];
      let i = 0;
      loaded.forEach(id => {
        const { x, z } = this._center(this._maps[index].cells.get(id));
        if (i < mesh.instanceMatrix.count) mesh.setMatrixAt(i++, matrix.makeTranslation(x, .02, z));
      });
      mesh.count = i;
      mesh.instanceMatrix.needsUpdate = true;
    }
    this._goodsDirty.clear();
  }

  // ---------------------------------------------------------------- 交互

  /** -1 显示全部楼层，否则只显示一层 */
  public solo(layer: number, shaft = ''): void {
    this._solo = layer;
    this._shaft = shaft;
    this._frames.forEach(pair => {
      pair.full.visible = layer >= 0;
      pair.slice.visible = layer < 0;
    });
    this._carsWithPins.forEach(({ unit }) => unit.pin.style.visibility = '');
    this._floors.forEach((floor, i) => floor.visible = !shaft && (layer < 0 || i === layer));
    for (const id in this._units) {
      this._units[id].arrange?.();
    }
    this._syncLabels();
  }

  public badges(): FloorBadge[] {
    const rows = this._goods.map(({ loaded }, index) => ({
      occupied: this._observed.has(index) ? loaded.size : null, alarms: 0
    }));
    for (const u of Object.values(this._units)) {
      if (u.state !== 'error' || (u.motion && !this._simulated && !u.alarm)) continue;
      const floor = u.type === 'elevator' ? u.level : u.floor;
      if (Number.isInteger(floor) && rows[floor]) rows[floor].alarms++;
    }
    return rows;
  }

  public shaftLabel(id: string): string {
    const unit = this._units[id];
    if (!unit || unit.type !== 'elevator') return '';
    if (unit.state === 'error') return '故障';
    if (unit.level === null) return '未知';
    return Number.isInteger(unit.level) && unit.motion.sample?.atLayer !== false ?
      (unit.level + 1) + 'F' : '层间 ' + (unit.level + 1).toFixed(2);
  }

  /** CSS2DRenderer 不看父级是否隐藏，标签要单独同步 */
  private _syncLabels(): void {
    const shown = this.root.visible && !this._shaft;
    for (const { object, floor } of this._labels) {
      const index = floor();
      object.visible = shown && index >= 0 && (this._solo < 0 || index === this._solo);
    }
  }

  /** 叠放时下层车辆被遮住，楼层多时展开了也难数清，车牌都带上楼层号，避免认错层 */
  private _syncPins(): void {
    const stacked = this._gap < 1.5 * this._step || this._floors.length > 4;
    for (const id in this._units) {
      const { pin, floor } = this._units[id];
      if (pin) {
        const text = stacked && floor < this._floors.length - 1 ? `${floor + 1}F·${id}` : id;
        if (pin.textContent !== text) pin.textContent = text;
      }
    }
  }

  public select(id: string): void {
    if (this._selected?.id === id && this._selected?.mesh) return;
    this._selected?.mesh?.traverse((object: any) => object.geometry?.dispose());
    this._selected?.mesh?.parent?.remove(this._selected.mesh);
    this._selected = { id };
    const unit = this._units[id];
    if (!unit) return;
    const { w, d } = unit.size, r = .2 * Math.min(w, d);
    const line = (grow: number) => rounded({ x: 0, z: 0, w: w + grow, d: d + grow }, r + grow / 2, 4);
    const mesh = new Mesh(new Solid(this._light, this._dark ? .62 : .82).ring(line(2.4), line(.9), .14, this._theme.map.path).build(), this._tint('#ffffff'));
    mesh.add(this._quad({ x: 0, z: 0, w: 2.4 * w, d: 2.4 * d }, .06, this._glow(this._theme.map.path)));
    mesh.userData.id = id;
    unit.group.add(mesh);
    this._selected.mesh = mesh;
    if (unit.type === 'elevator') unit.arrange();
  }

  /** 选中车辆的指令路线，数据和规则与平面图相同 */
  public map(index: number): FloorMap | null {
    return this._maps[index] ?? null;
  }

  public route(index: number, route: FloorRoute | null): void {
    this._route?.traverse((object: any) => object.geometry?.dispose());
    this._route?.parent?.remove(this._route);
    this._route = null;
    if (!route || !this._floors[index]) return;
    const solid = new Solid(this._light, this._dark ? .62 : .82), color = this._theme.map.path, y = .25, half = .55;
    const parse = (line: string) => (line ? line.split(' ') : []).map(p => {
      const [px, py] = p.split(',').map(Number);
      return new Vector3((px / pitch + .5) * this._step + this._cell / 2, 0, (py / pitch + .5) * this._step + this._cell / 2);
    });
    const bar = (a: Vector3, b: Vector3) => solid.prism(rounded({
      x: (a.x + b.x) / 2, z: (a.z + b.z) / 2, w: Math.abs(a.x - b.x) + 2 * half, d: Math.abs(a.z - b.z) + 2 * half
    }, half, 2), y, y + .25, color);
    const sent = parse(route.sent), planned = parse(route.planned);
    planned.slice(1).forEach((p, i) => {
      const from = planned[i];
      for (const t of [.15, .65]) bar(from.clone().lerp(p, t), from.clone().lerp(p, t + .2));
    });
    const end = planned[planned.length - 1] ?? sent[sent.length - 1];
    if (end) {
      const line = (s: number) => rounded({ x: end.x, z: end.z, w: s, d: s }, s / 2, 4);
      solid.ring(line(5), line(2.6), y + .3, color);
    }
    this._route = new Mesh(solid.build(), this._solid);
    if (sent.length > 1) this._route.add(this._ribbon(sent));
    this._floors[index].add(this._route);
  }

  /** 已下发路线：发光光带，亮点沿行进方向流动 */
  private _ribbon(points: Vector3[]): Mesh {
    const position: number[] = [], uv: number[] = [], half = 1.9, y = .42, period = 3 * this._step;
    let run = 0;
    points.slice(1).forEach((b, i) => {
      const a = points[i], length = a.distanceTo(b);
      if (!length) return;
      const dir = b.clone().sub(a).divideScalar(length), side = new Vector3(dir.z, 0, -dir.x).multiplyScalar(half);
      const from = a.clone().addScaledVector(dir, -.3), to = b.clone().addScaledVector(dir, .3);
      const at = (p: Vector3, s: number) => [p.x + s * side.x, y, p.z + s * side.z];
      const u0 = run / period, u1 = (run += length) / period;
      position.push(...at(from, -1), ...at(to, -1), ...at(to, 1), ...at(from, -1), ...at(to, 1), ...at(from, 1));
      uv.push(u0, 0, u1, 0, u1, 1, u0, 0, u1, 1, u0, 1);
    });
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute(position, 3));
    geometry.setAttribute('uv', new Float32BufferAttribute(uv, 2));
    const material = this._decal('flow', 4, 1, g => {
      const rgb = this._rgb(this._theme.map.path);
      const soft = g.createLinearGradient(0, 0, 0, 40);
      [[0, 0], [.3, .25], [.4, 1], [.6, 1], [.7, .25], [1, 0]].forEach(([at, alpha]) => soft.addColorStop(at, `rgba(${rgb}, ${alpha})`));
      g.fillStyle = soft;
      g.fillRect(0, 0, 160, 40);
      const spark = g.createLinearGradient(40, 0, 130, 0);
      spark.addColorStop(0, 'rgba(255, 255, 255, 0)');
      spark.addColorStop(.85, 'rgba(255, 255, 255, 1)');
      spark.addColorStop(1, 'rgba(255, 255, 255, 0)');
      g.fillStyle = spark;
      g.fillRect(40, 15, 90, 10);
    }, 1.6);
    material.side = DoubleSide;
    this._flow = material.map as CanvasTexture;
    this._flow.wrapS = RepeatWrapping;
    return new Mesh(geometry, material);
  }

  /** 设备标注点（世界坐标），未定位的车返回 null */
  public anchor(id: string): Vector3 {
    const unit = this._units[id];
    if (!unit || (unit.type === 'rgv' && !unit.group.visible)) return null;
    const point = (unit.carriage?.visible ? unit.carriage : unit.group).getWorldPosition(new Vector3());
    if (unit.carriage && !unit.carriage.visible && this._selected?.id === id) point.y += this._selected.mesh?.position.y || 0;
    return point;
  }

  /** scene.onBeforeRender runs after matrices update but before draw-list construction.
   * This prevents one-frame ghost instances while moving the camera or changing cutaways. */
  public updateDensity(camera: Camera, height: number): void {
    this._lod.update(camera, height, this._step);
  }

  /** CSS2DRenderer 没有深度测试。在小屏或叠放时让被选、故障、运行车辆优先，
   * 仅隐藏重叠的浮签；车身编号、拾取、地图数据保持不变。避免逐帧读取 DOM 尺寸。 */
  public arrangePins(camera: Camera, width: number, height: number): void {
    if (!width || !height) return;
    if (this._shaft) return;
    const projected = new Vector3();
    const boxes: { x: number, y: number, half: number, unit: Unit, count: number }[] = [];
    const candidates = this._carsWithPins.filter(({ unit, label }) => unit.group.visible && label.visible)
      .map(({ unit, label }) => {
        projected.setFromMatrixPosition(label.matrixWorld).project(camera);
        const x = (1 + projected.x) * width * .5, y = (1 - projected.y) * height * .5 - 9;
        const half = 8 + unit.pin.textContent.length * 3.75 + (width < 680 ? 10 : 0);
        const priority = unit.id === this.selected ? 4 : unit.state === 'error' ? 3 :
          unit.state === 'running' ? 2 : unit.loaded.visible ? 1 : 0;
        return { unit, x, y, half, priority, depth: projected.z, count: 0 };
      })
      .sort((a, b) => b.priority - a.priority || a.depth - b.depth);
    for (const item of candidates) {
      const { unit, x, y, half } = item;
      const collides = boxes.find(b => Math.abs(b.y - y) < 22 && Math.abs(b.x - x) < b.half + half + 4);
      if (collides) collides.count++;
      const hidden = x + half < 0 || x - half > width || y < 0 || y > height || !!collides;
      const style = hidden ? 'hidden' : '';
      if (unit.pin.style.visibility !== style) unit.pin.style.visibility = style;
      if (!hidden) boxes.push(item);
    }
    for (const { unit, count } of boxes) {
      if (!count) {
        if (unit.pin.hasAttribute('data-nearby')) unit.pin.removeAttribute('data-nearby');
      } else if (unit.pin.dataset.nearby !== '+' + count) unit.pin.dataset.nearby = '+' + count;
    }
  }

  /** 当前有持续动画（行驶光环、路线流动、扫码激光闪烁） */
  public get animated(): boolean {
    const scanning = !this._reduce?.matches && this._scanners.some(s =>
      s.unit.group.visible && s.unit.state !== 'disabled' && this._floors[s.unit.floor]?.visible !== false);
    return this._pulses.size > 0 || !!this._route || scanning || this._machines.some(unit => unit.motion.animated);
  }

  public tick(now: number): void {
    if (this._simulated) {
      for (const unit of this._machines) {
        if (unit.motion.sample) {
          unit.motion.tick(now);
          this._paintEquipment(unit);
        }
      }
    }
    const t = (now % 1600) / 1600;
    this._pulses.forEach(mesh => {
      mesh.scale.set(1 + 1.1 * t, 1, 1 + 1.1 * t);
      (mesh.material as MeshBasicMaterial).opacity = .9 * (1 - t) * (1 - t);
    });
    if (this._flow) {
      this._flow.offset.x = -(now % 1100) / 1100;
    }
    if (this._scanners.length) {
      this._tickScanners(now);
    }
  }

  /** 扫码枪实时激光闪烁动画：运行态高频扫频双闪、就绪/离线态周期双脉冲瞄准、故障态红橙告警爆闪 */
  private _tickScanners(now: number): void {
    const reduced = !!this._reduce?.matches;
    for (const s of this._scanners) {
      if (!s.fan.geometry.getAttribute('position')) continue;
      const state = s.unit.state;
      if (state === 'disabled' || !s.unit.group.visible) {
        s.fan.visible = s.beam.visible = s.strobe.visible = false;
        continue;
      }
      if (reduced) {
        s.fan.visible = s.beam.visible = s.strobe.visible = true;
        s.beam.position.y = 0;
        s.fanMat.opacity = this._dark ? .26 : .22;
        s.beamMat.opacity = .88;
        s.strobeMat.opacity = .78;
        continue;
      }
      if (state === 'error') {
        const u = ((now + s.phase) % 720) / 720;
        const flash = (u < .18 || (u > .28 && u < .46)) ? 1 : 0.14;
        s.fan.visible = false;
        s.beam.visible = false;
        s.strobe.visible = true;
        s.strobeMat.color.set(u < .24 ? '#ff3b30' : '#ff9500');
        s.strobeMat.opacity = flash;
        continue;
      }

      const active = state === 'running';
      const offline = state === 'offline';
      const period = active ? 1080 : offline ? 2400 : 1900;
      const u = ((now + s.phase) % period) / period;

      // Industrial barcode scanner double-flash cadence: sharp burst 1 -> micro-gap -> lock-on burst 2 -> standby glow
      let pulse = 0;
      if (active) {
        const burst = (u < .20 || (u > .28 && u < .54) || (u > .64 && u < .84)) ? 1 : .28;
        const shimmer = .82 + .18 * Math.sin(u * Math.PI * 16);
        pulse = burst * shimmer;
      } else {
        if (u > .04 && u < .16) pulse = Math.sin(((u - .04) / .12) * Math.PI);
        else if (u > .22 && u < .38) pulse = Math.sin(((u - .22) / .16) * Math.PI);
        else if (u >= .38 && u < .48) pulse = (1 - (u - .38) / .10) * .35;
      }

      const baseScale = offline ? .68 : 1;
      const fanMax = this._dark ? .52 : .42;
      const fanMin = this._dark ? .08 : .06;
      s.fan.visible = true;
      s.beam.visible = true;
      s.strobe.visible = true;
      s.fanMat.opacity = (fanMin + (fanMax - fanMin) * pulse) * baseScale;
      s.beamMat.opacity = (.28 + .72 * pulse) * baseScale;
      s.strobeMat.color.set(pulse > .72 ? '#ff6b57' : '#ff1f36');
      s.strobeMat.opacity = (.22 + .78 * pulse) * baseScale;
      // Subtle vertical laser scan-line sweep oscillation during active burst
      s.beam.position.y = (active ? .13 : .08) * pulse * Math.sin(u * Math.PI * (active ? 10 : 6));
    }
  }

  /** 射线与最近楼层底板的交点，滚轮缩放以它为中心 */
  public hover(raycaster: Raycaster): Vector3 | null {
    let best: Vector3 = null, near = Infinity;
    this._floors.forEach((floor, i) => {
      const f = this._plates[i];
      const point = floor.visible && raycaster.ray.intersectPlane(new Plane(new Vector3(0, 1, 0), -this._y(i)), new Vector3());
      if (!point || Math.abs(point.x - f.x) > f.w / 2 || Math.abs(point.z - f.z) > f.d / 2) return;
      const distance = point.distanceTo(raycaster.ray.origin);
      if (distance < near) {
        near = distance;
        best = point;
      }
    });
    return best;
  }

  /** 射线命中的设备或货格 */
  public pick(raycaster: Raycaster): { id?: string, cell?: string, charger?: string } {
    const targets = Object.values(this._units).filter(u => u.group.visible && (!this._shaft || u.id === this._shaft) && (this._solo < 0 || u.type === 'elevator' || u.floor === this._solo)).map(u => u.group);
    const hits = this._lod.intersections(raycaster, targets);
    const hit = hits.find(h => {
      if (!h.object.userData.id) return false;
      for (let part = h.object; part; part = part.parent) if (!part.visible) return false;
      return true;
    });
    const dock = !this._shaft && raycaster.intersectObjects(this._chargerHits.filter(h =>
      this._floors[h.userData.floor]?.visible && (this._solo < 0 || h.userData.floor === this._solo)), false)[0];
    const cabinet = dock && dock.distance < (hit?.distance ?? Infinity) ? dock : null;
    let near = cabinet?.distance ?? hit?.distance ?? Infinity, cell: string;
    for (let i = 0; i < this._floors.length; i++) {
      if (!this._floors[i].visible || !this._maps[i]) continue;
      const point = (raycaster.ray as Ray).intersectPlane(new Plane(new Vector3(0, 1, 0), -this._y(i)), new Vector3());
      if (!point) continue;
      const f = this._plates[i], distance = point.distanceTo(raycaster.ray.origin);
      if (Math.abs(point.x - f.x) > f.w / 2 || Math.abs(point.z - f.z) > f.d / 2 || distance > near) continue;
      near = distance;
      const id = cellId(i + 1, Math.floor(point.x / this._step), Math.floor(point.z / this._step));
      // 打在底板空白处时也挡住后面的楼层
      cell = this._maps[i].cells.has(id) ? id : '';
    }
    if (cell !== undefined) return cell ? { cell } : {};
    return cabinet ? { charger: cabinet.object.userData.charger } : hit ? { id: hit.object.userData.id } : {};
  }

  public dispose(): void {
    this._disposed = true;
    this._moves.forEach(tween => tween.stop());
    this._forkTweens.forEach(tween => tween.stop());
    this._forkTweens.clear();
    for (const { object } of this._labels) {
      object.element.remove();
    }
    const geometries = new Set<BufferGeometry>(this._obsoleteGeoms);
    this._cars.forEach(shape => {
      geometries.add(shape.body);
      geometries.add(shape.casing);
      geometries.add(shape.frame);
      geometries.add(shape.gaps);
      geometries.add(shape.box);
    });
    this._lod.dispose(geometries);
    this._goods.forEach(({ mesh }) => mesh.dispose());
    this._rings.forEach(ring => (ring.material as MeshBasicMaterial).dispose());
    for (const s of this._scanners) {
      s.fanMat.dispose();
      s.beamMat.dispose();
      s.strobeMat.dispose();
    }
    this._scanners.length = 0;
    this.root.traverse((object: any) => { if (object.geometry) geometries.add(object.geometry); });
    geometries.forEach(geometry => geometry.dispose());
    this.root.parent?.remove(this.root);
    for (const material of [...this._tints.values(), ...this._decals.values(), this._solid, this._plate, this._hidden]) {
      material.map?.dispose();
      material.dispose();
    }
  }
}
