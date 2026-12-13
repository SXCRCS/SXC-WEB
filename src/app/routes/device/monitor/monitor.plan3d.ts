import { AdditiveBlending, BufferGeometry, CanvasTexture, Color, DoubleSide, Float32BufferAttribute, Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, Object3D, Plane, Ray, Raycaster, RepeatWrapping, Vector3 } from 'three';
import { CSS2DObject } from 'three/examples/jsm/renderers/CSS2DRenderer.js';
import { Easing, Tween } from '@tweenjs/tween.js';
import { FloorCell, FloorMap, FloorRoute, buildFloor, carFont, cellId, pitch, vehicleDisplayState } from './floor-map';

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
  'goods-rim': '#ffd877',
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
    this._position.push(...a, ...b, ...c);
    this._color.push(ca.r, ca.g, ca.b, cb.r, cb.g, cb.b, cc.r, cc.g, cc.b);
  }

  /** 棱柱：rim 为顶面描边色，far 为远端顶色（与平面图的渐变对应） */
  public prism(line: Point[], y0: number, y1: number, color: string, rim?: { color: string, width: number, far?: string, up?: Point, side?: string }, gain = 1): this {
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
      if (i > 0 && i < n - 1) {
        this.tri([inner[0][0], y1, inner[0][1]], [inner[j][0], y1, inner[j][1]], [inner[i][0], y1, inner[i][1]], tones[0], tones[j], tones[i]);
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
  /** 点击楼层牌 */
  public onfloor: (index: number) => void;

  private _layout: any;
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
  private _labels: { object: CSS2DObject, floor: () => number }[] = [];
  private _units: { [id: string]: Unit } = {};
  private _goods: { mesh: InstancedMesh, loaded: Set<string> }[] = [];
  private _goodsDirty = new Set<number>();
  private _frame: Rect;
  private _gap = 10;
  private _solo = -1;
  private _selected: { id: string, mesh?: Mesh };
  private _route: Mesh;
  private _solid = new MeshBasicMaterial({ vertexColors: true });
  private _hidden = new MeshBasicMaterial({ visible: false });
  private _tints = new Map<string, MeshBasicMaterial>();
  private _decals = new Map<string, MeshBasicMaterial>();
  private _cars = new Map<string, CarShape>();
  private _moves = new Map<string, Tween<any>>();
  private _plate = new MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: .86, depthWrite: false });
  // 底板为深色时用加色发光，浅色时用普通混合的彩色柔光（加色在白底上看不见）
  private _dark: boolean;
  private _flow: CanvasTexture;
  // 行驶中的车：脚下扩散光环
  private _pulses = new Set<Mesh>();

  constructor(layout: any, theme: PlanTheme) {
    this._layout = layout;
    this._theme = theme;
    this._dark = new Color(theme.map.plate).getHSL({ h: 0, s: 0, l: 0 }).l < .4;
    this._plate.opacity = this._dark ? .86 : .95;
    this._build();
  }

  public get wide(): boolean { return this._wide; }
  public get floors(): number { return this._floors.length; }
  public get gap(): number { return this._gap; }
  public get selected(): string { return this._selected?.id; }

  // ---------------------------------------------------------------- 尺寸

  /** 画面需要容纳的包围点 */
  public corners(gap = this._gap): Vector3[] {
    const f = this._frame, from = this._solo < 0 ? 0 : this._solo, to = this._solo < 0 ? this._floors.length - 1 : this._solo;
    const top = to * gap + (this._has('elevator') ? 9 : 6);
    const list: Vector3[] = [];
    for (const x of [f.x - f.w / 2, f.x + f.w / 2]) {
      for (const z of [f.z - f.d / 2, f.z + f.d / 2]) {
        list.push(new Vector3(x, from * gap + PLATE_BOTTOM, z), new Vector3(x, top, z));
      }
    }
    return list;
  }

  /**
   * 层间距：展开时让相邻楼层在屏幕上尽量互不遮挡，画面高度不够就按画布比例收紧；叠放时接近实际层高
   */
  public gapFor(open: boolean, elevation: number, aspect: number): number {
    const closed = 1.3 * this._step;
    if (!open || this._floors.length < 2) {
      return closed;
    }
    const width = this._wide ? this._frame.d : this._frame.w, depth = this._wide ? this._frame.w : this._frame.d;
    const sin = Math.sin(elevation), cos = Math.cos(elevation);
    const clear = 1.06 * depth * sin / cos;
    const room = (width / (.86 * aspect) - depth * sin) / cos / (this._floors.length - 1);
    return Math.max(closed, Math.min(clear, Math.max(room, .6 * clear)));
  }

  /** 默认俯角：层数多就压低视线，让各层在当前画布里刚好排开；层数少则抬高，更接近平面图 */
  public elevationFor(open: boolean, aspect: number): number {
    const width = this._wide ? this._frame.d : this._frame.w, depth = this._wide ? this._frame.w : this._frame.d;
    const sin = width / (.86 * aspect) / (1.06 * depth * (open ? this._floors.length : 1));
    return Math.max(open ? 28 : 34, Math.min(46, Math.asin(Math.min(1, sin)) * 180 / Math.PI));
  }

  public setGap(gap: number): void {
    this._gap = gap;
    this._syncPins();
    this._floors.forEach((floor, i) => floor.position.y = i * gap);
    for (const id in this._units) {
      this._units[id].arrange?.();
    }
  }

  /** 3d.json 里按实际高度写的构筑物（墙、文字等）换算到展开后的高度 */
  public placeInfra(object: Object3D): void {
    const mask = Number(object.userData.layer) || 0;
    object.userData.planY ??= object.position.y;
    const index = this._floors.findIndex((_, i) => (mask & (1 << i)) !== 0);
    object.position.y = object.userData.planY + (index < 0 ? -5 : index * (this._gap - 10) - 5 + .06);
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
    this._maps = Array.from({ length: count }, (_, i) => buildFloor(layout, i, () => null, true));

    // 各层共用一个外框，上下对齐
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    const grow = (x: number, z: number, w: number, d: number) => {
      x0 = Math.min(x0, x); x1 = Math.max(x1, x + w); z0 = Math.min(z0, z); z1 = Math.max(z1, z + d);
    };
    for (const map of this._maps) {
      map?.cells.forEach(cell => {
        const p = this._center(cell);
        grow(p.x - this._cell / 2, p.z - this._cell / 2, this._cell, this._cell);
      });
    }
    const bays = x1 - x0, rows = z1 - z0;
    this._wide = rows >= bays;
    for (const item of layout.device || []) {
      if (item.type !== 'rgv') {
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
    x0 -= ext('x', -1); x1 += ext('x', 1); z0 -= ext('z', -1); z1 += ext('z', 1);
    this._frame = { x: (x0 + x1) / 2, z: (z0 + z1) / 2, w: x1 - x0, d: z1 - z0 };

    for (let i = 0; i < count; i++) {
      const floor = new Group();
      this._floors.push(floor);
      this.root.add(floor);
      this._buildFloor(i, floor);
    }
    for (const item of layout.device || []) {
      const id = String(item.id);
      const unit = item.type === 'rgv' ? this._buildCar(id, item) :
        item.type === 'elevator' ? this._buildLift(id, item) :
          item.type === 'conveyor' ? this._buildConveyor(id, item) : this._buildBlock(id, item);
      if (unit) {
        this._units[id] = unit;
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
    return this._decal('halo', cw * k, ch * k, g => {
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
    const f = this._frame, size = .92 * this._step;
    // 半透明玻璃底板 + 发光描边 + 外侧柔光
    const line = rounded(f, 5, 5), inside = rounded({ ...f, w: f.w - 1.1, d: f.d - 1.1 }, 4.5, 5);
    const plate = new Mesh(new Solid(this._light, this._dark ? .62 : .82).prism(line, PLATE_BOTTOM, PLATE_TOP, c.plate, { color: c.plate, width: .4, side: c['plate-rim'] }).build(), this._plate);
    plate.renderOrder = -2;
    const halo = this._quad({ x: f.x, z: f.z, w: 1.16 * f.w, d: f.d + .16 * f.w }, PLATE_BOTTOM - .2, this._halo(f.w, f.d));
    halo.renderOrder = -3;
    floor.add(halo, plate, new Mesh(new Solid(this._light, this._dark ? .62 : .82).ring(line, inside, PLATE_TOP + .03, c['plate-rim']).build(), this._solid));
    // 整层由近左到远右逐渐提亮，像一束斜光扫过
    const gain = (x: number, z: number) => (this._dark ? .84 : .97) + (this._dark ? .2 : .03) * (((x - f.x) / f.w) * (this._right.x + this._up.x) + ((z - f.z) / f.d) * (this._right.z + this._up.z) + 1);
    const covered = this._footprints(index);
    const shelves: FloorCell[] = [];
    const segments = (map?.cells.size || 0) > 4000 ? 1 : 3;
    const pending: { at: Rect, charging: boolean }[] = [];
    map?.cells.forEach(cell => {
      const { x, z } = this._center(cell);
      if (covered.some(r => Math.abs(x - r.x) < r.w / 2 && Math.abs(z - r.z) < r.d / 2)) {
        return;
      }
      const at = { x, z, w: size, d: size };
      if (cell.charging) {
        solid.prism(rounded(at, .08 * this._step, segments), PLATE_TOP, TRACK_TOP, c.track, { color: c['track-rim'], width: .2, side: c['track-rim'] }, gain(x, z));
        solid.prism(rounded({ x, z, w: .85 * this._step, d: .85 * this._step }, .13 * this._step, segments), TRACK_TOP, 0, c.charger);
        pending.push({ at: { x, z, w: .85 * this._step, d: .85 * this._step }, charging: true });
      }
      else if (cell.track) {
        solid.prism(rounded(at, .08 * this._step, 1), PLATE_TOP, TRACK_TOP, c.track, { color: c['track-rim'], width: .2, side: c['track-rim'] }, gain(x, z));
        const r = .06 * this._step;
        solid.prism(rounded({ x, z, w: 2 * r, d: 2 * r }, r, 2), TRACK_TOP, TRACK_TOP + .03, c.node);
      }
      else {
        solid.prism(rounded(at, .18 * this._step, segments), PLATE_TOP, 0, c.shelf, { color: c['shelf-rim'], width: .2, far: c['shelf-top'], up, side: this._dark ? c.shelf : c['shelf-rim'] }, gain(x, z));
        shelves.push(cell);
      }
    });
    floor.add(new Mesh(solid.build(), this._solid));
    for (const { at } of pending) {
      floor.add(this._quad(at, .03, this._decal('charger', 1, 1, g => {
        g.fillStyle = '#fff';
        g.beginPath();
        [[22, 6], [11, 22], [19, 22], [17, 34], [29, 17], [21, 17]].forEach(([x, y]) => g.lineTo(x, y));
        g.fill();
      })));
    }
    // 有货货位：每层一个实例化网格，一次绘制
    const unit = .7 * this._step;
    const goods = new InstancedMesh(this._box(unit, .45 * this._step, unit), this._solid, Math.max(1, shelves.length));
    goods.count = 0;
    goods.frustumCulled = false;
    floor.add(goods);
    this._goods[index] = { mesh: goods, loaded: new Set() };
    this._buildRuler(index, floor);
    this._buildTag(index, floor);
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
      const f = this._frame, half = other === 'x' ? f.w / 2 : f.d / 2;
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

  private _buildTag(index: number, floor: Group): void {
    const element = document.createElement('button');
    element.type = 'button';
    element.className = 'plan-floor-tag';
    element.textContent = `${index + 1}F`;
    element.addEventListener('pointerdown', e => e.stopPropagation());
    element.addEventListener('click', e => {
      e.stopPropagation();
      this.onfloor?.(index);
    });
    const f = this._frame;
    const at = new Vector3(f.x, PLATE_TOP, f.z)
      .addScaledVector(this._right, -(this._wide ? f.d : f.w) / 2)
      .addScaledVector(this._up, -.12 * (this._wide ? f.w : f.d));
    this._label(element, floor, at, () => index);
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
    const c = this._theme.map, w = .93 * item.size.x, d = .93 * item.size.y, m = Math.min(w, d);
    const shape = this._carShape(w, d), u = shape.unit, along = this._right.x !== 0;
    const label = { x: 0, z: 0, w: (along ? 24 : 12) * u, d: (along ? 12 : 24) * u };
    const group = new Group();
    const casing = new Mesh(shape.casing, this._solid), frame = new Mesh(shape.frame, this._solid);
    const gaps = new Mesh(shape.gaps, this._solid);
    const load = new Mesh(shape.box, this._solid);
    load.position.y = shape.lift + .05;
    load.visible = false;
    load.add(frame, this._quad(label, .42 * m + .08, this._carNumber(id, true)));
    const glow = this._quad({ x: 0, z: 0, w: 3 * w, d: 3 * d }, .08, this._hidden);
    const pulse = new Mesh(new Solid(this._light, this._dark ? .62 : .82).ring(rounded({ x: 0, z: 0, w: 1.12 * w, d: 1.12 * d }, .28 * m, 5), rounded({ x: 0, z: 0, w: w, d: d }, .25 * m, 5), .1, '#ffffff').build());
    pulse.visible = false;
    group.add(glow, pulse, new Mesh(shape.body, this._solid), casing, gaps, this._quad(label, shape.deck + .1, this._carNumber(id, false)), load);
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
        gaps.visible = unit.state === 'disabled';
        glow.material = this._glow(color);
        glow.visible = !['offline', 'disabled'].includes(unit.state);
        this._pulses.delete(pulse);
        (pulse.material as MeshBasicMaterial).dispose();
        pulse.material = new MeshBasicMaterial({ color, transparent: true, depthWrite: false });
        pulse.visible = unit.state === 'running' || unit.state === 'error';
        if (pulse.visible) this._pulses.add(pulse);
        pin.style.setProperty('--pin', color);
        // 浅色状态（停用等）用深字，保证看得清
        const { r, g, b } = new Color(color);
        pin.style.color = .3 * r + .59 * g + .11 * b > .7 ? c['car-dark'] : '#fff';
      }
    };
    this._label(pin, group, new Vector3(0, shape.lift + .42 * m + 1.5, 0), () => group.visible ? unit.floor : -2);
    return unit;
  }

  private _buildConveyor(id: string, item: any): Unit {
    const index = this._floors.findIndex((_, i) => (item.layer & (1 << i)) !== 0);
    if (index < 0) return null;
    const c = this._theme.map, rect = this._rect(item), w = rect.w - .3, d = rect.d - .3, top = 1.1;
    const group = new Group();
    group.position.set(rect.x, 0, rect.z);
    const body = new Mesh(new Solid(this._light, this._dark ? .62 : .82).prism(rounded({ x: 0, z: 0, w, d }, .9, 3), PLATE_TOP, top, '#ffffff').build());
    const face = this._quad({ x: 0, z: 0, w, d }, top + .03, this._hidden);
    const unitSize = .7 * Math.min(w, d), load = new Mesh(this._box(unitSize, .45 * this._step, unitSize), this._solid);
    load.position.y = top + .05;
    load.visible = false;
    const glow = this._quad({ x: 0, z: 0, w: w + 12, d: d + 12 }, PLATE_TOP + .06, this._hidden);
    group.add(glow, body, face, load);
    this._floors[index].add(group);
    // 输送方向：pos.d 指定，否则取长边
    const alongX = item.pos.d ? String(item.pos.d).replace('-', '') === 'x' : item.size.x >= item.size.y;
    const across = alongX === (this._right.x !== 0);
    const [cw, ch] = this._cells(w, d);
    const unit: Unit = {
      id, type: 'conveyor', item, group, size: { w, d }, state: 'offline', floor: index, loaded: load,
      paint: () => {
        const color = this._stateColor(unit.state);
        // 与平面图一致：平时天蓝机身，运行或真故障时整块换状态色
        const frame = unit.alarm || unit.state === 'running' ? color : c.conveyor;
        body.material = this._tint(frame);
        glow.material = frame === c.conveyor ? this._hidden : this._glow(color);
        face.material = this._decal(`conveyor${cw.toFixed(2)}x${ch.toFixed(2)}${across}${frame}${color}`, cw, ch, g => {
          const W = cw * 40, H = ch * 40;
          this._roundRect(g, 0, 0, W, H, 4, frame, frame === c.conveyor ? c['conveyor-rim'] : frame, 1.4);
          g.fillStyle = c['conveyor-slot'];
          g.fillRect(3, across ? 6 : 3, W - 6, H - (across ? 12 : 6));
          if (!across) {
            g.fillStyle = frame;
            g.fillRect(1, 3, 5, H - 6);
            g.fillRect(W - 6, 3, 5, H - 6);
          }
          const length = across ? W : H;
          for (let i = 5; i + 5 < length - 3; i += 7) {
            const steel = across ? g.createLinearGradient(i, 0, i + 5.5, 0) : g.createLinearGradient(0, i, 0, i + 5.5);
            steel.addColorStop(0, c.roller);
            steel.addColorStop(.45, c['roller-light']);
            steel.addColorStop(1, c.roller);
            g.fillStyle = steel;
            across ? g.fillRect(i, 7.5, 5.5, H - 15) : g.fillRect(7.5, i, W - 15, 5.5);
          }
          this._dot(g, W - 6, 6, color);
        });
      }
    };
    return unit;
  }

  private _buildLift(id: string, item: any): Unit {
    const c = this._theme.map, rect = this._rect(item), w = rect.w - .3, d = rect.d - .3;
    const layers = this._floors.map((_, i) => i).filter(i => (item.layer & (1 << i)) !== 0);
    if (!layers.length) return null;
    const group = new Group();
    group.position.set(rect.x, 0, rect.z);
    this.root.add(group);
    const [cw, ch] = this._cells(w, d);
    const post = Math.min(.9, .08 * Math.min(w, d));
    const station = new Solid(this._light, this._dark ? .62 : .82)
      .prism(rounded({ x: 0, z: 0, w, d }, 1.2, 3), PLATE_TOP, .5, c.lift).build();
    // 各层工位：井口外框，载货台不在本层时露出深色井道
    const well = this._decal(`well${cw.toFixed(2)}x${ch.toFixed(2)}`, cw, ch, g => {
      this._roundRect(g, 4, 4, cw * 40 - 8, ch * 40 - 8, 4, c['lift-well']);
    });
    const stations = layers.map(i => {
      const part = new Group();
      part.add(new Mesh(station, this._solid), this._quad({ x: 0, z: 0, w, d }, .53, well));
      part.userData.floor = i;
      group.add(part);
      return part;
    });
    const shaft = new Solid(this._light, this._dark ? .62 : .82), cap = new Solid(this._light, this._dark ? .62 : .82);
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        shaft.prism(rounded({ x: sx * (w / 2 - post), z: sz * (d / 2 - post), w: post, d: post }, .1, 1), 0, 1, c.lift);
      }
    }
    // 顶框只有四根梁，状态色，不挡住载货台
    for (const s of [-1, 1]) {
      cap.prism(rounded({ x: 0, z: s * (d / 2 - post), w: w - post, d: 1.2 * post }, .1, 1), 0, 1.1, '#ffffff');
      cap.prism(rounded({ x: s * (w / 2 - post), z: 0, w: 1.2 * post, d: d - post }, .1, 1), 0, 1.1, '#ffffff');
    }
    const shaftMesh = new Mesh(shaft.build(), this._solid), capMesh = new Mesh(cap.build());
    // 载货台
    const carriage = new Group();
    const deck = { x: 0, z: 0, w: w - 2.6 * post, d: d - 2.6 * post };
    const face = this._quad(deck, 1.33, this._hidden);
    const load = new Mesh(this._box(.68 * w, .45 * this._step, .68 * d), this._solid);
    load.position.y = 1.35;
    load.visible = false;
    carriage.add(new Mesh(new Solid(this._light, this._dark ? .62 : .82).prism(rounded(deck, .8, 3), .4, 1.3, c['lift-well']).build(), this._solid), face, load);
    group.add(shaftMesh, capMesh, carriage);
    const unit: Unit = {
      id, type: 'elevator', item, group, size: { w, d }, state: 'offline', floor: layers[0], loaded: load, carriage, level: layers[0],
      arrange: () => {
        const low = this._solo < 0 ? layers[0] : this._solo, high = this._solo < 0 ? layers[layers.length - 1] : this._solo;
        group.visible = layers.includes(low);
        stations.forEach(part => {
          part.position.y = part.userData.floor * this._gap;
          part.visible = this._solo < 0 || part.userData.floor === this._solo;
        });
        const head = .75 * this._step;
        shaftMesh.position.y = low * this._gap;
        shaftMesh.scale.y = (high - low) * this._gap + head;
        capMesh.position.y = high * this._gap + head;
        carriage.position.y = unit.level * this._gap;
        carriage.visible = this._solo < 0 || Math.round(unit.level) === this._solo;
      },
      paint: () => {
        const color = this._stateColor(unit.state);
        capMesh.material = this._tint(color);
        face.material = this._decal(`lift${cw.toFixed(2)}x${ch.toFixed(2)}${color}${!!unit.alarm}`, cw, ch, g => {
          const W = cw * 40, H = ch * 40;
          g.fillStyle = unit.alarm ? color : c['lift-well'];
          g.fillRect(0, 0, W, H);
          g.translate(W / 2 - 20, H / 2 - 20);
          g.strokeStyle = c.lift;
          g.lineWidth = 3;
          g.lineCap = g.lineJoin = 'round';
          g.stroke(new Path2D('M5 6V34M35 6V34'));
          g.strokeStyle = c['lift-mark'];
          g.lineWidth = 3.6;
          g.stroke(new Path2D('M13 17L20 10L27 17M13 23L20 30L27 23'));
        });
      }
    };
    return unit;
  }

  /** 扫码器、充电机以及没有专门造型的设备：按地图尺寸画成状态色方块 */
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

  /** 占地换算成贴图的格数：[向右, 向上] */
  private _cells(w: number, d: number): [number, number] {
    const a = w / this._step, b = d / this._step;
    return this._right.x !== 0 ? [a, b] : [b, a];
  }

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

  private _dot(g: CanvasRenderingContext2D, x: number, y: number, color: string): void {
    g.beginPath();
    g.arc(x, y, 4.6, 0, 2 * Math.PI);
    g.fillStyle = color;
    g.fill();
    g.strokeStyle = this._theme.map.plate;
    g.lineWidth = 1.6;
    g.stroke();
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
    if (!unit) return;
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
    if (unit.type === 'elevator') this._moveLift(unit, change.raw, tween);
    if (unit.type === 'rgv') this._moveCar(unit, change.raw, tween);
  }

  private _moveCar(unit: Unit, raw: any, tween: boolean): void {
    const tier = Number(raw?.Tier), bay = Number(raw?.Bay), row = Number(raw?.Row);
    if (![tier, bay, row].every(n => Number.isFinite(n) && n >= 1) || !this._floors[tier - 1]) return;
    const { pos, size } = unit.item;
    const k = Number(pos.k ?? this._step), b = Number(pos.b ?? -this._step);
    const x = k * (bay + 1) + b + size.x / 2, z = k * (row + 1) + b + size.y / 2;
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

  private _moveLift(unit: Unit, raw: any, tween: boolean): void {
    const floor = Number(raw?.currentLayer ?? raw?.positionlayer ?? raw?.layer);
    if (!Number.isFinite(floor) || floor < 1) return;
    const level = Math.min(floor, this._floors.length) - 1;
    if (unit.target === level) return;
    unit.target = level;
    this._moves.get(unit.id)?.stop();
    if (!tween) {
      unit.level = level;
      unit.arrange();
      return;
    }
    this._moves.set(unit.id, new Tween({ level: unit.level }).to({ level }, 1500).easing(Easing.Quadratic.InOut)
      .onUpdate(p => {
        unit.level = p.level;
        unit.arrange();
      }).start());
  }

  public refreshCell(id: string, loaded: boolean): void {
    const index = Number(id.slice(0, 2)) - 1, goods = this._goods[index];
    const cell = this._maps[index]?.cells.get(id);
    if (!goods || !cell || cell.track || cell.charging || goods.loaded.has(id) === !!loaded) return;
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
  public solo(layer: number): void {
    this._solo = layer;
    this._floors.forEach((floor, i) => floor.visible = layer < 0 || i === layer);
    for (const id in this._units) {
      this._units[id].arrange?.();
    }
    this._syncLabels();
  }

  /** CSS2DRenderer 不看父级是否隐藏，标签要单独同步 */
  private _syncLabels(): void {
    const shown = this.root.visible;
    for (const { object, floor } of this._labels) {
      const index = floor();
      object.visible = shown && index >= 0 && (this._solo < 0 || index === this._solo);
    }
  }

  /** 叠放时下层车辆被遮住，车牌带上楼层号，避免误认成顶层的车 */
  private _syncPins(): void {
    const stacked = this._gap < 1.5 * this._step;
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
    mesh.position.y = unit.type === 'elevator' ? .5 : 0;
    (unit.carriage ?? unit.group).add(mesh);
    this._selected.mesh = mesh;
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
    return (unit.carriage ?? unit.group).getWorldPosition(new Vector3());
  }

  /** 当前有持续动画（行驶光环、路线流动） */
  public get animated(): boolean {
    return this._solo < 0 && (this._pulses.size > 0 || !!this._route);
  }

  public tick(now: number): void {
    const t = (now % 1600) / 1600;
    this._pulses.forEach(mesh => {
      mesh.scale.set(1 + 1.1 * t, 1, 1 + 1.1 * t);
      (mesh.material as MeshBasicMaterial).opacity = .9 * (1 - t) * (1 - t);
    });
    if (this._flow) {
      this._flow.offset.x = -(now % 1100) / 1100;
    }
  }

  /** 射线与最近楼层底板的交点，滚轮缩放以它为中心 */
  public hover(raycaster: Raycaster): Vector3 | null {
    const f = this._frame;
    let best: Vector3 = null, near = Infinity;
    this._floors.forEach((floor, i) => {
      const point = floor.visible && raycaster.ray.intersectPlane(new Plane(new Vector3(0, 1, 0), -i * this._gap), new Vector3());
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
  public pick(raycaster: Raycaster): { id?: string, cell?: string } {
    const targets = Object.values(this._units).filter(u => u.group.visible && (this._solo < 0 || u.type === 'elevator' || u.floor === this._solo)).map(u => u.group);
    const hit = raycaster.intersectObjects(targets, true).find(h => h.object.visible && h.object.userData.id);
    let near = hit?.distance ?? Infinity, cell: string;
    for (let i = 0; i < this._floors.length; i++) {
      if (!this._floors[i].visible || !this._maps[i]) continue;
      const point = (raycaster.ray as Ray).intersectPlane(new Plane(new Vector3(0, 1, 0), -i * this._gap), new Vector3());
      if (!point) continue;
      const f = this._frame, distance = point.distanceTo(raycaster.ray.origin);
      if (Math.abs(point.x - f.x) > f.w / 2 || Math.abs(point.z - f.z) > f.d / 2 || distance > near) continue;
      near = distance;
      const id = cellId(i + 1, Math.floor(point.x / this._step), Math.floor(point.z / this._step));
      // 打在底板空白处时也挡住后面的楼层
      cell = this._maps[i].cells.has(id) ? id : '';
    }
    if (cell !== undefined) return cell ? { cell } : {};
    return hit ? { id: hit.object.userData.id } : {};
  }

  public dispose(): void {
    this._moves.forEach(tween => tween.stop());
    for (const { object } of this._labels) {
      object.element.remove();
    }
    this.root.traverse((object: any) => object.geometry?.dispose());
    this.root.parent?.remove(this.root);
    for (const material of [...this._tints.values(), ...this._decals.values(), this._solid, this._plate, this._hidden]) {
      material.map?.dispose();
      material.dispose();
    }
  }
}
