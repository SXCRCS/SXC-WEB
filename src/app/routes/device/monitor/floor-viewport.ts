import { FloorCell, FloorMap, pitch } from './floor-map';

export type PlanDetail = 'far' | 'medium' | 'near';
export interface PlanSize { width: number; height: number; }
export interface PlanPoint { x: number; y: number; }

// 与透视图共用 CSS 像素口径。不是设备像素，也不是简单的相机放大倍数。
export function planDetail(cssPitch: number, last?: PlanDetail): PlanDetail {
  if (!last) return cssPitch < 24 ? 'far' : cssPitch >= 52 ? 'near' : 'medium';
  if (cssPitch < (last === 'far' ? 28 : 20)) return 'far';
  if (cssPitch >= (last === 'near' ? 48 : 56)) return 'near';
  return 'medium';
}

// 保持原有轴标留白，轴标换到对侧时留白跟着换。SVG 采用 xMidYMid meet，CSS 缩放围绕 SVG 自身中心。
export function planProjection({ view, labels }: Pick<FloorMap, 'view' | 'labels'>, size: PlanSize) {
  const width = view.width + 40, height = view.height + 39;
  const x = view.x - (labels.right ? 10 : 30), y = view.y - (labels.bottom ? 10 : 29);
  const scale = Math.min(size.width / width, size.height / height);
  return {
    viewBox: [x, y, width, height].join(' '),
    cx: x + width / 2, cy: y + height / 2, scale,
    minZoom: Math.min(1, Math.max(.15, 14 / (pitch * scale))),
    maxZoom: Math.max(5, 72 / (pitch * scale))
  };
}

export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

// 数组只索引当前层。一格外扩用于平移缓冲；窗口未跨格时复用同一批 SVG 图元。
export class FloorWindow {
  private readonly across: number;
  private readonly down: number;
  private readonly byPosition = new Map<number, FloorCell>();
  private previous = '';
  cells: FloorCell[] = [];
  columns: { index: number; label: string }[] = [];
  bays: { index: number; label: string }[] = [];
  shelves = '';
  rails = '';
  chargers = '';
  bolts = '';
  goods = '';
  private readonly cargo: { id: string; shape: string; loaded?: boolean }[] = [];

  constructor(private map: FloorMap) {
    this.across = map.width / pitch;
    this.down = map.height / pitch;
    for (const cell of map.cells.values()) this.byPosition.set(this.across * cell.y / pitch + cell.x / pitch, cell);
  }

  at(x: number, y: number): FloorCell | undefined {
    if (x < 0 || y < 0 || x >= this.map.width || y >= this.map.height) return;
    return this.byPosition.get(Math.floor(y / pitch) * this.across + Math.floor(x / pitch));
  }

  project(size: PlanSize, zoom: number, dx: number, dy: number, detail: PlanDetail, loaded: Set<string>): void {
    const { cx, cy, scale } = planProjection(this.map, size);
    const ratio = scale * zoom;
    // 使用宿主的外框（含上下悬浮 HUD/Dock 留白），避免放大时边缘出现空白。
    const halfW = size.width / 2 + 16, halfH = size.height / 2 + 56;
    const left = Math.max(0, Math.floor((cx + (-halfW - dx) / ratio) / pitch) - 1);
    const right = Math.min(this.across, Math.ceil((cx + (halfW - dx) / ratio) / pitch) + 1);
    const top = Math.max(0, Math.floor((cy + (-halfH - dy) / ratio) / pitch) - 1);
    const bottom = Math.min(this.down, Math.ceil((cy + (halfH - dy) / ratio) / pitch) + 1);
    const key = [left, right, top, bottom, detail === 'far'].join(':');
    if (key === this.previous) return;
    this.previous = key;
    this.cells = [];
    this.columns = [];
    this.bays = [];
    this.shelves = this.rails = this.chargers = this.bolts = this.goods = '';
    this.cargo.length = 0;
    const pad = (n: number) => String(n).padStart(2, '0');
    for (let x = left; x < right; x++) this.columns.push({ index: x, label: pad(x + 1) });
    for (let y = top; y < bottom; y++) {
      this.bays.push({ index: y, label: pad(this.map.original ? y + 1 : this.down - y) });
      for (let x = left; x < right; x++) {
        const cell = this.byPosition.get(y * this.across + x);
        if (!cell) continue;
        this.cells.push(cell);
        if (detail === 'far') this.append(cell);
      }
    }
    if (detail === 'far') this.refreshCargo(loaded);
  }

  // 同一批格位共用少数 path，不逐格构建 <g>、事件、渐变、文字或货箱细节。
  private append(cell: FloorCell): void {
    const { x, y } = cell;
    const base = 'M' + (x + 2) + ' ' + (y + 2) + 'h36v36h-36Z';
    if (cell.charging) {
      this.chargers += base;
      this.bolts += 'M' + (x + 22) + ' ' + (y + 5) + 'l-12 17h9l-2 13 13-18h-9Z';
    } else if (cell.track) {
      this.rails += base;
    } else {
      this.shelves += base;
      this.cargo.push({ id: cell.id, shape: 'M' + (x + 7) + ' ' + (y + 7) + 'h26v26h-26Z' });
    }
  }

  // SignalR 广播会原地更新 Set，不能只比较引用/总量（等量移库）。
  refreshCargo(loaded: Set<string>): void {
    let dirty = false;
    for (const item of this.cargo) {
      const value = loaded.has(item.id);
      if (item.loaded !== value) {
        dirty = true;
        item.loaded = value;
      }
    }
    if (dirty) {
      this.goods = '';
      for (const item of this.cargo) if (item.loaded) this.goods += item.shape;
    }
  }
}

