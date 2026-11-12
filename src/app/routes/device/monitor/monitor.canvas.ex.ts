import { HttpClient } from '@angular/common/http';
import { Object3D, Vector2, Vector3, Mesh, MeshLambertMaterial, LineBasicMaterial, BoxGeometry, ShapeGeometry, EdgesGeometry, Shape, LineSegments, BufferGeometry, BufferAttribute } from 'three';
import { Geometry } from 'three/examples/jsm/deprecated/Geometry.js';
import { CSS2DObject } from 'three/examples/jsm/renderers/CSS2DRenderer.js';
import { Three } from '../../../shared/utilities/three';

/** shk - 货位坐标标签样式（3d.json axis 可配置） */
export interface StockAxisLabelStyle {
  /** 字号 px，默认 10 */
  labelSize?: number;
  /** 字体颜色，默认 #666 */
  color?: string;
  /** 字重，如 400 / 500 / 600 / bold，默认 500 */
  fontWeight?: string | number;
  /** 字体族，默认 inherit */
  fontFamily?: string;
  /** 透明度 0~1，默认 0.85 */
  opacity?: number;
}

/** shk - 货位坐标系配置（取值规则与 stock 绘制、tooltip 编码 zz-yy-xx 一致） */
export interface StockAxisConfig extends StockAxisLabelStyle {
  type?: 'stock';
  /** 标签与货格外围距离，默认 8 */
  margin?: number;
  /** 顶边行号标签距离，未设则用 margin */
  marginTop?: number;
  /** 左边列号标签距离，未设则用 margin */
  marginLeft?: number;
  /** 货格步进，需与 stock 绘制一致，默认 11 */
  step?: number;
  /** 货格尺寸，需与 stock 绘制一致，默认 10 */
  cell?: number;
  /** 坐标标签每隔几列/几排显示一个，默认 1；首列、末列始终显示 */
  labelEvery?: number;
}

/** shk - 3d.json view 可选配置（旧文件不写也按默认值运行） */
export interface ViewConfig {
  /** 画布铺满时四周留白 px，默认 24 */
  fitPadding?: number;
  /** 透视视图默认相机；elevation/azimuth 单位为度，distance 为相机到中心的距离 */
  panoramic?: {
    elevation?: number;
    azimuth?: number;
    distance?: number;
  };
}

/**
 * 牧原货位扩展
 */
export class MonitorCanvasEx {

  private _geometry: { [index: string]: BufferGeometry } = {};
  private _mesh: { [index: string]: Mesh } = {};
  private _group: { [index: string]: number } = {};
  private _face: { [index: string]: { [index: number]: string } } = {};
  // yzc - 性能：货位原网格只用于点选（放在图层 1，相机不渲染），显示改用两个合并网格：底板 1 次绘制、有货方块 1 次绘制
  private _cubes: { [index: string]: { mesh: Mesh, start: { [id: string]: number }, loaded: Set<string> } } = {};
  private _cubesDirty = new Set<string>();
  // yzc - 轨道透明货格（几何与 stock 同款，仅 hidden 材质）
  private _trackMesh: { [index: string]: Mesh } = {};
  private _trackFace: { [index: string]: { [index: number]: string } } = {};
  // shk - 平面视图坐标标签，透视视图隐藏
  private _axis: Object3D[] = [];
  private _axisShown = false;
  // yzc - 坐标标签自动疏密：按每格屏幕像素决定每 1/2/5/10 格标一个；3d.json 写了 axis.labelEvery 则固定间隔
  private _axisEvery = 1;
  private _axisFixedEvery = false;
  private _axisLabelSize = 10;

  constructor(
    private _three: Three,
    private _material: { font: MeshLambertMaterial, line: LineBasicMaterial, infra: MeshLambertMaterial, edge: LineBasicMaterial, state: { [key: string]: MeshLambertMaterial }, hidden: MeshLambertMaterial },
    private _httpClient: HttpClient
  ) { }

  /**
   * 绘制货位
   */
  public drawStock(data: number[][][], axis?: StockAxisConfig | boolean, axisThemeColor?: string): void {
    for (let z = 0; z < data.length; z++) {
      const index = (z + 1).toString().padStart(2, '0');
      const geometry = new Geometry();
      let group = -1;
      let face = 0;
      this._face[index] = {};
      for (const range of data[z]) {
        for (let x = range[0]; x <= range[2]; x++) {
          for (let y = range[1]; y <= range[3]; y++) {
            // yzc - 货位底板用圆角矩形，平面视图更接近效果图的柔和货格
            const flat = new Mesh(new ShapeGeometry(this.roundedCellShape(10, 2.4)), this._material.infra);
            flat.add(new LineSegments(new EdgesGeometry(flat.geometry), this._material.edge));
            flat.position.set(11 * y, 10 * z + 5, 11 * x);
            flat.rotateX(Math.PI / 2);
            flat.updateMatrix();
            const geometry0 = new Geometry().fromBufferGeometry(flat.geometry);
            geometry0.faces.forEach(item => item.materialIndex = 2);
            geometry.merge(geometry0, flat.matrix, 0);
            const flatFaceCount = geometry0.faces.length;
            const cube = new Mesh(new BoxGeometry(7, 5, 7));
            cube.position.set(11 * y + 5, 10 * z + 8, 11 * x + 5);
            cube.updateMatrix();
            const geometry1 = new Geometry().fromBufferGeometry(cube.geometry);
            geometry1.faces.forEach(item => item.materialIndex = 0);
            geometry.merge(geometry1, cube.matrix, 0);
            const cubeFaceCount = geometry1.faces.length;
            const id = `${(z + 1).toString().padStart(2, '0')}-${y.toString().padStart(2, '0')}-${Math.abs(x).toString().padStart(2, '0')}`;
            this._group[id] = (group += 2);
            for (let i = 0; i < flatFaceCount + cubeFaceCount; i++) {
              this._face[index][face++] = id;
            }
          }
        }
      }
      const layer = new Mesh(geometry.toBufferGeometry(), [this._material.hidden, this._material.state.loaded, this._material.infra]);
      layer.userData = {
        index: index,
        layer: 1 << z
      };
      // 原网格保留分组和面序号（点选/悬停按 faceIndex 反查货位），但移到图层 1 只参与拾取、不参与渲染
      layer.layers.set(1);
      // 显示网格直接从拾取网格里按分组切片拷贝（每个货位：底板分组 + 方块分组交替），不再重复合并几何体
      const { flats, cubes, cubeStart } = this._splitStockGeometry(layer.geometry as BufferGeometry, index);
      const flatMesh = new Mesh(flats, this._material.infra);
      const cubeMesh = new Mesh(cubes, this._material.state.loaded);
      cubeMesh.geometry.setIndex([]);
      layer.add(flatMesh, cubeMesh);
      this._cubes[index] = { mesh: cubeMesh, start: cubeStart, loaded: new Set() };
      this._three.scene.add(layer);
      this._geometry[index] = layer.geometry;
      this._mesh[index] = layer;
    }
    // shk - 根据 3d.json axis 配置绘制坐标标签，默认隐藏，平面视图再显示
    if (axis) {
      this.drawStockAxis(data, axis === true ? {} : axis, axisThemeColor);
    }
  }

  /**
   * yzc - 清除轨道透明货格
   */
  public clearTrack(): void {
    for (const key in this._trackMesh) {
      this._trackMesh[key].geometry.dispose();
      this._three.scene.remove(this._trackMesh[key]);
      delete this._trackMesh[key];
    }
    this._trackFace = {};
  }

  /**
   * yzc - 绘制轨道透明货格（3d.json track，格式同 stock）
   */
  public drawTrack(data: number[][][]): void {
    this.clearTrack();
    if (!data?.length) {
      return;
    }
    for (let z = 0; z < data.length; z++) {
      if (!data[z]?.length) {
        continue;
      }
      const index = (z + 1).toString().padStart(2, '0');
      const geometry = new Geometry();
      let face = 0;
      this._trackFace[index] = {};
      for (const range of data[z]) {
        for (let x = range[0]; x <= range[2]; x++) {
          for (let y = range[1]; y <= range[3]; y++) {
            const cellFaceCount = this.mergeCellGeometry(geometry, x, y, z);
            const id = `${index}-${y.toString().padStart(2, '0')}-${Math.abs(x).toString().padStart(2, '0')}`;
            for (let i = 0; i < cellFaceCount; i++) {
              this._trackFace[index][face++] = id;
            }
          }
        }
      }
      const layer = new Mesh(geometry.toBufferGeometry(), this._material.hidden);
      layer.userData = {
        index,
        layer: 1 << z,
        track: true
      };
      // 轨道货格本来就是全透明、只用于点选：放到图层 1，不再参与渲染
      layer.layers.set(1);
      this._three.scene.add(layer);
      this._trackMesh[index] = layer;
    }
  }

  /** yzc - 与 stock 同款 flat + cube 几何（仅合并几何，不含可见材质） */
  private mergeCellGeometry(geometry: Geometry, x: number, y: number, z: number): number {
    const before = geometry.faces.length;
    const flat = new Mesh(new ShapeGeometry(this.roundedCellShape(10, 2.4)), this._material.hidden);
    flat.position.set(11 * y, 10 * z + 5, 11 * x);
    flat.rotateX(Math.PI / 2);
    flat.updateMatrix();
    const geometry0 = new Geometry().fromBufferGeometry(flat.geometry);
    geometry.merge(geometry0, flat.matrix, 0);
    const cube = new Mesh(new BoxGeometry(7, 5, 7));
    cube.position.set(11 * y + 5, 10 * z + 8, 11 * x + 5);
    cube.updateMatrix();
    const geometry1 = new Geometry().fromBufferGeometry(cube.geometry);
    geometry.merge(geometry1, cube.matrix, 0);
    return geometry.faces.length - before;
  }

  /** yzc - 生成圆角矩形，保持点位/朝向与原 10×10 货格一致 */
  private roundedCellShape(size: number, radius: number): Shape {
    const r = Math.max(0, Math.min(radius, size / 2));
    const shape = new Shape();
    shape.moveTo(r, 0);
    shape.lineTo(size - r, 0);
    shape.quadraticCurveTo(size, 0, size, r);
    shape.lineTo(size, size - r);
    shape.quadraticCurveTo(size, size, size - r, size);
    shape.lineTo(r, size);
    shape.quadraticCurveTo(0, size, 0, size - r);
    shape.lineTo(0, r);
    shape.quadraticCurveTo(0, 0, r, 0);
    return shape;
  }

  /**
   * shk - 清除坐标标签
   */
  public clearAxis(): void {
    for (const item of this._axis) {
      this._three.scene.remove(item);
    }
    this._axis = [];
    this._axisShown = false;
  }

  /**
   * shk - 透视视图隐藏 / 平面视图显示坐标标签
   */
  public setAxisVisible(visible: boolean): void {
    this._axisShown = visible;
    this.updateAxisVisibility();
  }

  /**
   * shk - 坐标标签随当前楼层图层显示/隐藏
   */
  public applyLayer(layer: number): void {
    for (const item of this._axis) {
      item.userData.layerVisible = layer < 0 || (((1 << layer) & item.userData.layer) > 0);
    }
    this.updateAxisVisibility();
  }

  /**
   * yzc - 按当前缩放调整坐标标签疏密，pxPerStep 为相邻两格在屏幕上的像素距离
   */
  public setAxisScale(pxPerStep: number): void {
    if (this._axisFixedEvery || !(pxPerStep > 0)) {
      return;
    }
    const need = this._axisLabelSize * 1.8;
    const every = [1, 2, 5, 10].find(n => n * pxPerStep >= need) ?? 10;
    if (every !== this._axisEvery) {
      this._axisEvery = every;
      this.updateAxisVisibility();
    }
  }

  private updateAxisVisibility(): void {
    for (const item of this._axis) {
      const dense = item.userData.edge || item.userData.index % this._axisEvery === 0;
      item.visible = this._axisShown && item.userData.layerVisible !== false && dense;
    }
  }

  /**
   * shk - 每层货位 Excel 式坐标标签：顶边水平为行号(y)，左边垂直为列号(x)，与货位编码 zz-yy-xx 一致
   */
  private drawStockAxis(data: number[][][], config: StockAxisConfig, axisThemeColor?: string): void {
    const margin = config.margin ?? 8;
    const marginTop = config.marginTop ?? margin;
    const marginLeft = config.marginLeft ?? margin;
    const step = config.step ?? 11;
    const cell = config.cell ?? 10;
    for (let z = 0; z < data.length; z++) {
      if (!data[z]?.length) {
        continue;
      }
      const layerMask = 1 << z;
      const yBase = 10 * z + 5.3;
      const xValues = new Set<number>();
      const yValues = new Set<number>();
      let xMin = Number.MAX_VALUE;
      let yMin = Number.MAX_VALUE;
      for (const range of data[z]) {
        xMin = Math.min(xMin, range[0]);
        yMin = Math.min(yMin, range[1]);
        for (let x = range[0]; x <= range[2]; x++) {
          xValues.add(x);
        }
        for (let y = range[1]; y <= range[3]; y++) {
          yValues.add(y);
        }
      }
      const ySpanStart = step * yMin;
      const xSpanStart = step * xMin;
      const zTop = xSpanStart - marginTop;
      const xLeft = ySpanStart - marginLeft;
      const labelEvery = Math.max(1, Math.floor(config.labelEvery ?? 1));
      this._axisFixedEvery = config.labelEvery != null;
      this._axisLabelSize = Number(config.labelSize ?? 10);
      const xSorted = Array.from(xValues).sort((a, b) => a - b);
      const ySorted = Array.from(yValues).sort((a, b) => a - b);
      // 顶边：Y（行号 y），水平方向
      for (let i = 0; i < ySorted.length; i++) {
        if (i !== 0 && i !== ySorted.length - 1 && i % labelEvery !== 0) {
          continue;
        }
        const y = ySorted[i];
        const cx = step * y + cell / 2;
        this.addAxisLabel(String(y), cx, yBase, zTop, layerMask, config, axisThemeColor, i, i === 0 || i === ySorted.length - 1);
      }
      // 左边：X（列号 x），垂直方向
      for (let i = 0; i < xSorted.length; i++) {
        if (i !== 0 && i !== xSorted.length - 1 && i % labelEvery !== 0) {
          continue;
        }
        const x = xSorted[i];
        const cz = step * x + cell / 2;
        this.addAxisLabel(String(x), xLeft, yBase, cz, layerMask, config, axisThemeColor, i, i === 0 || i === xSorted.length - 1);
      }
    }
    this.setAxisVisible(false);
  }

  private addAxisLabel(text: string, x: number, y: number, z: number, layer: number, config: StockAxisConfig, axisThemeColor?: string, index = 0, edge = true): void {
    const element = document.createElement('div');
    element.className = 'stock-axis-label';
    element.textContent = text;
    element.style.fontSize = `${config.labelSize ?? 10}px`;
    element.style.fontWeight = String(config.fontWeight ?? 500);
    // yzc - axis.color 写了就用写的（旧配置不变），没写才跟随 --canvas-axis
    element.style.color = config.color ?? axisThemeColor ?? '#666';
    element.style.opacity = String(config.opacity ?? 0.85);
    if (config.fontFamily) {
      element.style.fontFamily = config.fontFamily;
    }
    element.style.pointerEvents = 'none';
    element.style.userSelect = 'none';
    element.style.transform = 'translate(-50%, -50%)';
    const label = new CSS2DObject(element);
    label.position.set(x, y, z);
    label.userData = { layer, axis: true, layerVisible: true, axisColorFixed: !!config.color, index, edge };
    label.visible = false;
    this._three.scene.add(label);
    this._axis.push(label);
  }

  /**
   * 刷新状态
   */
  public refresh(id: string, state: boolean): void {
    const index = id.substring(0, 2);
    const group = this._geometry[index]?.groups[this._group[id]];
    if (group) {
      group.materialIndex = state ? 1 : 0;
    }
    // 显示网格：记录有货货位，同一轮刷新结束后统一重建一次绘制索引
    const cubes = this._cubes[index];
    if (cubes && cubes.start[id] !== undefined && cubes.loaded.has(id) !== !!state) {
      state ? cubes.loaded.add(id) : cubes.loaded.delete(id);
      if (!this._cubesDirty.size) {
        Promise.resolve().then(() => this._rebuildCubes());
      }
      this._cubesDirty.add(index);
    }
  }

  /**
   * yzc - 把某层货位网格拆成“底板”和“方块”两份显示几何（非索引几何，按分组顶点范围直接拷贝属性数组）
   */
  private _splitStockGeometry(source: BufferGeometry, index: string): { flats: BufferGeometry, cubes: BufferGeometry, cubeStart: { [id: string]: number } } {
    const groups = source.groups;
    const cubeGroupToId: { [group: number]: string } = {};
    for (const id in this._group) {
      if (id.startsWith(index + '-')) {
        cubeGroupToId[this._group[id]] = id;
      }
    }
    const flatRanges: { start: number, count: number }[] = [];
    const cubeRanges: { start: number, count: number }[] = [];
    const cubeStart: { [id: string]: number } = {};
    let cubeCursor = 0;
    groups.forEach((g, i) => {
      const id = cubeGroupToId[i];
      if (id !== undefined) {
        cubeStart[id] = cubeCursor;
        cubeCursor += g.count;
        cubeRanges.push(g);
      }
      else {
        flatRanges.push(g);
      }
    });
    const slice = (ranges: { start: number, count: number }[]) => {
      const out = new BufferGeometry();
      const total = ranges.reduce((n, r) => n + r.count, 0);
      for (const name of Object.keys(source.attributes)) {
        const attribute = source.attributes[name] as BufferAttribute;
        const size = attribute.itemSize;
        const array = new (attribute.array.constructor as any)(total * size);
        let offset = 0;
        for (const r of ranges) {
          array.set((attribute.array as any).subarray(r.start * size, (r.start + r.count) * size), offset);
          offset += r.count * size;
        }
        out.setAttribute(name, new BufferAttribute(array, size, attribute.normalized));
      }
      return out;
    };
    return { flats: slice(flatRanges), cubes: slice(cubeRanges), cubeStart };
  }

  /**
   * yzc - 只把有货的方块写进绘制索引：每层 1 次绘制，空货位不画
   */
  private _rebuildCubes(): void {
    for (const index of this._cubesDirty) {
      const cubes = this._cubes[index];
      if (!cubes) {
        continue;
      }
      const indices: number[] = [];
      for (const id of cubes.loaded) {
        const start = cubes.start[id];
        for (let i = 0; i < 36; i++) {
          indices.push(start + i);
        }
      }
      cubes.mesh.geometry.setIndex(indices);
    }
    this._cubesDirty.clear();
  }

  /**
   * 货位焦点（不含轨道，双击载货弹窗专用）
   */
  public focus(e: MouseEvent, callback?: (point: Vector3) => void): string {
    let mesh = this._three.getIntersects(e, Object.values(this._mesh))?.find(item => item.object.visible);
    if (mesh) {
      if (callback) {
        callback(mesh.point);
      }
      return this._face[mesh.object.userData.index][mesh.faceIndex];
    }
    return null;
  }

  /**
   * yzc - 轨道货格焦点
   */
  public focusTrack(e: MouseEvent, callback?: (point: Vector3) => void): string {
    const hit = this._three.getIntersects(e, Object.values(this._trackMesh))?.find(item => item.object.visible);
    if (hit) {
      if (callback) {
        callback(hit.point);
      }
      return this._trackFace[hit.object.userData.index][hit.faceIndex];
    }
    return null;
  }

  /**
   * shk - 解析悬浮货位/轨道编号（由 MonitorCanvas 按鼠标位置展示 tooltip）
   */
  public resolveHoverId(e: MouseEvent): string | null {
    return this.focus(e) || this.focusTrack(e);
  }

  /**
   * 更换主题
   */
  public theme(color: { axis?: string }): void {
    if (color.axis) {
      for (const item of this._axis) {
        if (!item.userData.axisColorFixed) {
          (item as CSS2DObject).element.style.color = color.axis;
        }
      }
    }
  }
}
