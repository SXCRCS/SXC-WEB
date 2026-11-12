import { ElementRef } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { EventEmitter } from 'events';
import { debounce } from 'lodash-es';
import { Color, Quaternion, Vector2, Vector3, Group, Mesh, Material, MeshBasicMaterial, MeshLambertMaterial, LineBasicMaterial, BoxGeometry, CylinderGeometry, ConeGeometry, ShapeGeometry, ExtrudeGeometry, EdgesGeometry, BufferGeometry, DoubleSide, Shape, LineSegments, CanvasTexture, Object3D, Box3, MeshStandardMaterial, RepeatWrapping, PMREMGenerator, HemisphereLight, DirectionalLight, PCFShadowMap, BufferAttribute } from 'three';
import { Geometry, Face3 } from 'three/examples/jsm/deprecated/Geometry.js';
import { TextGeometry } from 'three/examples/jsm/geometries/TextGeometry.js';
import { FontLoader } from 'three/examples/jsm/loaders/FontLoader.js';
import { CSS2DObject } from 'three/examples/jsm/renderers/CSS2DRenderer.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { CSG } from 'three-csg-ts';
import { Tween, Easing, update, getAll as getAllTweens } from '@tweenjs/tween.js';
import { Three } from '../../../shared/utilities/three';
import { MonitorCanvasEx, ViewConfig } from './monitor.canvas.ex';

/** yzc - 设备工业漆固有色系数：抵消场景总光照偏强，使受光面颜色接近状态色 */
const PAINT_GAIN = .54;
/** yzc - 工业漆去饱和比例：状态色向中性灰靠一点，画面更柔和，不刺眼 */
const PAINT_SOFTEN = .32;
/** yzc - 状态色 → 工业漆颜色 */
const toPaint = (color: Color) => color.clone().lerp(new Color('#8a96a3'), PAINT_SOFTEN).multiplyScalar(PAINT_GAIN);

/** yzc - 监控画布主题色，由组件从 --canvas-* / --state-* 读取后传入 */
export interface MonitorCanvasTheme {
  font: string;
  line: string;
  infra: string;
  edge: string;
  laser: string;
  ground: string;
  axis: string;
  tooltipBg: string;
  tooltipText: string;
  // yzc - 光照强度随主题：深色主题调低，避免设备颜色被光照放大成刺眼的亮色
  lightAmbient?: number;
  lightPoint?: number;
  state: { [key: string]: string };
}

export class MonitorCanvas extends EventEmitter {


  // private _gridLines: (LineSegments | Mesh)[] = []; // 刻度线+坐标文本
  // private _gridInterval = 10; // 刻度间隔（可根据需求调整，如10单位）
  // private _gridLayer = 100; // 刻度线图层（用于控制显示/隐藏）




  private _ex: MonitorCanvasEx;
  private _three: Three;
  private _material: { font: MeshLambertMaterial, line: LineBasicMaterial, infra: MeshLambertMaterial, ground: MeshLambertMaterial, edge: LineBasicMaterial, laser: MeshBasicMaterial, state: { [key: string]: MeshLambertMaterial }, hidden: MeshLambertMaterial };
  private _layout: any;
  private _scope: number;
  private _infrastructure: Mesh[];
  private _device: { [key: string]: Group };
  private _tween: { [key: string]: Tween<{ pos: number }> };
  private _tooltip: CSS2DObject;
  private _canvasHost: HTMLElement;
  private _hoverTipEl: HTMLDivElement;
  private _theme: MonitorCanvasTheme;
  private _resizeObserver: ResizeObserver;
  private _fitPadding = 24;
  // yzc - 正交相机 zoom=1 时每像素对应的世界长度，用于计算坐标标签疏密
  private _orthoScale = 0;
  private _panoramicConfig: ViewConfig['panoramic'];
  private _perspectiveFov = 60;
  // yzc - 选点建任务模式：开启后单击货格/输送线用于选取起终点
  private _pickMode = false;
  private _activeLayer = -1;
  private _world = {
    center: new Vector3(),
    ceil: 0,
    span: new Vector3(),
    panoramic: {
      position: new Vector3(),
      quaternion: new Quaternion()
    },
    top: {
      position: new Vector3(),
      quaternion: new Quaternion()
    }
  };
  // yzc - 货架主体范围：相机优先按货位/轨道/设备铺满，不把外围地面算进主体
  private _focusCenter = new Vector3();
  private _focusSpan = new Vector3();
  // yzc - 四向车车轮固定深色，不随设备状态变色
  private _rgvWheelMaterial: MeshLambertMaterial;
  // yzc - 四向车两端灯条，固定浅色，不受光照影响
  private _rgvLightMaterial: MeshBasicMaterial;
  // yzc - 输送线/提升机链条（黑色）、提升机载货台与链轮（钢灰）、提升机顶部电机（深灰），固定颜色不随状态变化
  private _chainMaterial: MeshStandardMaterial;
  private _steelMaterial: MeshStandardMaterial;
  private _motorMaterial: MeshStandardMaterial;
  private _envReady = false;
  // yzc - 拟真外观：透视图里设备用工业配色、状态改由发光灯条表示；俯视（分层视图）仍整块状态色，便于一眼看全局
  private _viewMode: 'perspective' | 'top' = 'perspective';
  private _looks = new WeakMap<Object3D, { body: Material, deck?: Mesh, deckMaterial?: Material, accents: Mesh[], details?: Object3D[], topOnly?: Mesh[], neutral?: boolean }>();
  private _glowMap = new Map<Material, MeshStandardMaterial>();
  private _lookMaterial: { [name: string]: MeshStandardMaterial } = {};
  private _hemiLight: HemisphereLight;
  private _sunLight: DirectionalLight;
  private _animate =(pos0: Vector3, pos1: Vector3) => ({
    duration: 500 * Math.abs(pos0.distanceTo(pos1)) / this._world.top.position.y
  });

  constructor(private _httpClient: HttpClient) {
    super();
  }

  /**
   * 获取区域范围
   */
  public get scope() {
    return this._layout ? this._layout.map((item: any) => item.scope) : [];
  }

  /**
   * 获取分层信息
   */
  public get layer() {
    return this._layout ? this._layout[this._scope]?.layer : [];
  }

  /**
   * yzc - 大屏右侧车辆列表数据源：当前 scope 下 type = rgv 的设备，按 id 排序
   */
  public get rgvDevices() {
    if (!this._layout?.[this._scope]?.device) {
      return [];
    }
    return this._layout[this._scope].device
      .filter((item: any) => item.type === 'rgv')
      .slice()
      .sort((a: any, b: any) => String(a.id).localeCompare(String(b.id)));
  }

  /**
   * 初始化场景
   */
  public init(canvas: ElementRef, theme: MonitorCanvasTheme): Promise<void> {
    this._theme = theme;
    this._infrastructure = [];
    this._device = {};
    this._tween = {};
    this._material = {
      font: new MeshLambertMaterial({ color: new Color(theme.font) }),
      line: new LineBasicMaterial({ color: new Color(theme.line) }),
      infra: new MeshLambertMaterial({
        color: new Color(theme.infra),
        depthWrite: false,
        side: DoubleSide,
        transparent: true,
        opacity: .25
      }),
      ground: new MeshLambertMaterial({
        color: new Color(theme.ground),
        depthWrite: false,
        side: DoubleSide,
        transparent: true,
        opacity: .25
      }),
      edge: new LineBasicMaterial({
        color: new Color(theme.edge),
        transparent: true,
        opacity: .5
      }),
      laser: new MeshBasicMaterial({
        map: this._makeLaserTexture(theme.laser),
        transparent: true,
        side: DoubleSide
      }),
      state: Object.keys(theme.state).reduce((obj: any, item: any) => {
        obj[item] = new MeshLambertMaterial({
          color: new Color(theme.state[item]),
          side: DoubleSide
        });
        return obj;
      }, {}),
      hidden: new MeshLambertMaterial({
        depthWrite: false,
        transparent: true,
        opacity: 0
      })
    };
    this._material.state.loaded.transparent = true;
    this._material.state.loaded.opacity = .25;
    return new Promise(resolve => this._httpClient.get(`assets/settings/3d.json?timestamp=${Date.now()}`).subscribe((data: any) => {
      this._layout = data;
      this._three = new Three(canvas.nativeElement);
      this._three.initScene();
      this._three.initCamera();
      this._three.initRenderer();
      this._three.initCSS2DRenderer();
      this._three.initAmbientLight();
      this._three.initPointLight();
      this._setupRealisticLighting();
      this._applyLightTheme();
      this._three.initControls();
      this._three.initRaycaster();
      this._three.render();
      this._canvasHost = canvas.nativeElement;
      this._hoverTipEl = document.createElement('div');
      this._hoverTipEl.className = 'monitor-hover-tooltip';
      Object.assign(this._hoverTipEl.style, {
        position: 'absolute',
        zIndex: '10000',
        display: 'none',
        pointerEvents: 'none',
        margin: '0',
        padding: '6px 8px',
        borderRadius: '4px',
        whiteSpace: 'nowrap'
      });
      this._canvasHost.appendChild(this._hoverTipEl);
      this._applyTooltipTheme();
      this._resizeObserver = new ResizeObserver(debounce(() => this._onCanvasResize(), 100));
      this._resizeObserver.observe(this._canvasHost);
      const hoverLayer = this._three.css2dRenderer.domElement;
      hoverLayer.onmousemove = debounce((e: MouseEvent) => this.updateHoverTooltip(e), 25);
      hoverLayer.onmouseleave = () => this.hideHoverTooltip();
      hoverLayer.onselectstart = _ => false;
      // yzc - 选点建任务：单击货格/输送线触发 cellclick 事件
      this._three.css2dRenderer.domElement.onclick = e => this.cellclick(e);
      this._three.css2dRenderer.domElement.ondblclick = e => this.dblclick(e);
      let touch = 0;
      this._three.css2dRenderer.domElement.ontouchstart = e => {
        touch++;
        setTimeout(() => touch = 0, 500);
        if (touch > 1) {
          this.dblclick(e);
          touch = 0;
        }
      };
      this._three.onrender.subscribe(update);
      this._three.onrender.subscribe(() => this._tickShadows());
      this._ex = new MonitorCanvasEx(this._three, this._material, this._httpClient);
      // yzc - 滚轮缩放时同步调整坐标标签疏密
      this._three.controls.addEventListener('change', () => this._updateAxisDensity());
      resolve();
    }));
  }

  /**
   * 销毁
   */
  public dispose(): void {
    this._resizeObserver?.disconnect();
    this._resizeObserver = null;
    this._hoverTipEl?.remove();
    this._hoverTipEl = null;
    this._three.onrender.unsubscribe();
    this._three.dispose();
  }

  /**
   * 绘制视图
   */
  public async draw(scope: number): Promise<void> {
    this._scope = scope;
    return new Promise(resolve => setTimeout(() => {
      // 清理
      for (let i = 0; i < this._infrastructure.length;) {
        this._infrastructure[0].geometry.dispose();
        this._three.scene.remove(this._infrastructure[0]);
        this._infrastructure.shift();
      }
      for (const key in this._device) {
        for (const item of this._device[key].children) {
          (item as Mesh).geometry.dispose();
          this._device[key].remove(item);
        }
        this._three.scene.remove(this._device[key]);
        delete this._device[key];
      }
      // 重置
      if (this._three.camera.type === 'OrthographicCamera') {
        this._material.state.loaded.opacity = .25;
        this._three.controls.mouseButtons.LEFT = 0;
        this._three.controls.mouseButtons.RIGHT = 2;
        this._three.controls.maxPolarAngle = Math.PI;
        this._three.changeCamera('perspective');
      }
      // 边界
      let xmin = Number.MAX_VALUE,
        xmax = Number.MIN_VALUE,
        ymin = Number.MAX_VALUE,
        ymax = Number.MIN_VALUE,
        zmin = Number.MAX_VALUE,
        zmax = Number.MIN_VALUE;
      const range = (minx: number, maxx: number, miny: number, maxy: number, minz: number, maxz: number) => {
        xmin = Math.min(xmin, minx);
        xmax = Math.max(xmax, maxx);
        ymin = Math.min(ymin, miny);
        ymax = Math.max(ymax, maxy);
        zmin = Math.min(zmin, minz);
        zmax = Math.max(zmax, maxz);
      };
      // 绘制基础设施
      let anyFlat = false;
      const texts = [];
      for (const item of this._layout[scope].infra) {
        switch (item.type) {
          case 'flat':
            anyFlat = true;
            const path = [];
            if (item.size.xy) {
              let left = Number.MAX_VALUE, right = Number.MIN_VALUE, top = Number.MAX_VALUE, bottom = Number.MIN_VALUE;
              path.push(...item.size.xy.map((point: number[]) => {
                const vector = new Vector2(point[0], point[1]);
                vector.x < left && (left = vector.x);
                vector.x > right && (right = vector.x);
                vector.y < top && (top = vector.y);
                vector.y > bottom && (bottom = vector.y);
                return vector;
              }));
              range(item.pos.x + left, item.pos.x + right, item.pos.z, item.pos.z, item.pos.y + top, item.pos.y + bottom);
            }
            else {
              path.push(new Vector2(0, 0), new Vector2(item.size.x, 0), new Vector2(item.size.x, item.size.y), new Vector2(0, item.size.y));
              range(item.pos.x, item.pos.x + item.size.x, item.pos.z, item.pos.z, item.pos.y, item.pos.y + item.size.y);
            }
            const flat = new Mesh(new ShapeGeometry(new Shape(path)), this._material.infra);
            // flat.add(new LineSegments(new EdgesGeometry(flat.geometry), this._material.edge));
            flat.position.set(item.pos.x, item.pos.z, item.pos.y);
            flat.rotateX(Math.PI / 2);
            flat.userData = { layer: item.layer };
            this._three.scene.add(flat);
            this._infrastructure.push(flat);
            break;
          case 'cube':
            let mesh: Mesh;
            if (item.size.xy) {
              let left = Number.MAX_VALUE, right = Number.MIN_VALUE, top = Number.MAX_VALUE, bottom = Number.MIN_VALUE;
              const shape = new Shape(item.size.xy.map((xy: number[]) => {
                const vector = new Vector2(item.pos.x + xy[0], item.pos.y + xy[1]);
                vector.x < left && (left = vector.x);
                vector.x > right && (right = vector.x);
                vector.y < top && (top = vector.y);
                vector.y > bottom && (bottom = vector.y);
                return vector;
              }));
              range(left, right, item.pos.z, item.pos.z + item.size.z, top, bottom);
              mesh = new Mesh(new ExtrudeGeometry(shape, { depth: item.size.z, bevelEnabled: false }));
              mesh.position.setY(item.pos.z + item.size.z);
              mesh.rotateX(Math.PI / 2);
            }
            else if (item.size.yz) {
              let left = Number.MAX_VALUE, right = Number.MIN_VALUE, top = Number.MAX_VALUE, bottom = Number.MIN_VALUE;
              const shape = new Shape(item.size.yz.map((yz: number[]) => {
                const vector = new Vector2(item.pos.y + yz[0], item.pos.z + yz[1]);
                vector.x < left && (left = vector.x);
                vector.x > right && (right = vector.x);
                vector.y < top && (top = vector.y);
                vector.y > bottom && (bottom = vector.y);
                return vector;
              }));
              range(item.pos.x, item.pos.x + item.size.x, left, right, top, bottom);
              mesh = new Mesh(new ExtrudeGeometry(shape, { depth: item.size.x, bevelEnabled: false }));
              mesh.position.setX(item.pos.x + item.size.x);
              mesh.rotateY(-Math.PI / 2);
            }
            else if (item.size.xz) {
              let left = Number.MAX_VALUE, right = Number.MIN_VALUE, top = Number.MAX_VALUE, bottom = Number.MIN_VALUE;
              const shape = new Shape(item.size.xz.map((xz: number[]) => {
                const vector = new Vector2(item.pos.x + xz[0], item.pos.z + xz[1]);
                vector.x < left && (left = vector.x);
                vector.x > right && (right = vector.x);
                vector.y < top && (top = vector.y);
                vector.y > bottom && (bottom = vector.y);
                return vector;
              }));
              range(left, right, top, bottom, item.pos.y, item.pos.y + item.size.y);
              mesh = new Mesh(new ExtrudeGeometry(shape, { depth: item.size.y, bevelEnabled: false }));
              mesh.position.setZ(item.pos.y);
            }
            else {
              mesh = new Mesh(new BoxGeometry(item.size.x, item.size.z, item.size.y));
              mesh.position.set(item.pos.x + item.size.x / 2, item.pos.z + item.size.z / 2, item.pos.y + item.size.y / 2);
              range(item.pos.x, item.pos.x + item.size.x, item.pos.z, item.pos.z + item.size.z, item.pos.y, item.pos.y + item.size.y);
            }
            if (item.sub) {
              mesh.updateMatrix();
              let csg = CSG.fromMesh(mesh);
              for (const sub of item.sub) {
                const cube = new Mesh(new BoxGeometry(sub.size.x, sub.size.z, sub.size.y));
                cube.position.set(sub.pos.x + sub.size.x / 2, sub.pos.z + sub.size.z / 2, sub.pos.y + sub.size.y / 2);
                cube.updateMatrix();
                csg = csg.subtract(CSG.fromMesh(cube));
              }
              mesh = csg.toMesh(mesh.matrix);
            }
            // mesh.add(new LineSegments(new EdgesGeometry(mesh.geometry), this._material.edge));
            mesh.material = this._material.infra;
            mesh.userData = { layer: item.layer };
            this._three.scene.add(mesh);
            this._infrastructure.push(mesh);
            break;
          case 'path':
            let left = Number.MAX_VALUE, right = Number.MIN_VALUE, top = Number.MAX_VALUE, bottom = Number.MIN_VALUE;
            const point = item.point.map((point: number[]) => {
              const vector = new Vector3(item.pos.x + point[0], item.pos.z, item.pos.y + point[1]);
              vector.x < left && (left = vector.x);
              vector.x > right && (right = vector.x);
              vector.z < top && (top = vector.z);
              vector.z > bottom && (bottom = vector.z);
              return vector;
            });
            range(left, right, item.pos.z, item.pos.z, top, bottom);
            const line = new Mesh();
            line.add(new LineSegments(new BufferGeometry().setFromPoints(point), this._material.line));
            line.userData = { layer: item.layer };
            this._three.scene.add(line);
            this._infrastructure.push(line);
            break;
          case 'text':
            texts.push(item);
            break;
        }
      }
      // 文本
      if (texts.length) {
        new FontLoader().load("/assets/fonts/arial.json", font => {
          for (const item of texts) {
            var text = new Mesh(new TextGeometry(item.content, {
              font: font,
              height: 0,
              size: item.size
            }), this._material.font);
            text.position.set(item.pos.x, item.pos.z, item.pos.y);
            text.rotateX(-Math.PI / 2);
            text.userData = { layer: item.layer };
            this._three.scene.add(text);
            this._infrastructure.push(text);
          }
        });
      }
      // 绘制监控设备
      for (const item of this._layout[scope].device) {
        const data: any = {
          id: item.id,
          type: item.type,
          layer: item.layer
        };
        range(item.pos.x, item.pos.x + item.size.x, item.pos.z, item.pos.z, item.pos.y, item.pos.y + item.size.y);
        let group: Group; // [设备，载货]
        switch (item.type) {
          case 'conveyor': {
            const geometry = new Geometry().fromBufferGeometry(item.size.b ? new BoxGeometry(item.size.x, item.size.z, item.size.y, 3, 1, 3) : this._bevelBox(item.size.x, item.size.z, item.size.y, .15));
            geometry.faces.forEach(item => item.materialIndex = 0);
            if (item.size.b) {
              geometry.faces[0].materialIndex = 1;
              geometry.faces.splice(38, 2);
              geometry.faceVertexUvs[0].splice(38, 2);
              geometry.faces.splice(20, 2);
              geometry.faceVertexUvs[0].splice(20, 2);
              geometry.faces.push(
                new Face3(22, 42, 26, new Vector3(-1, 0, 0)),
                new Face3(38, 26, 42, new Vector3(-1, 0, 0)),
                new Face3(25, 37, 21, new Vector3(1, 0, 0)),
                new Face3(41, 21, 37, new Vector3(1, 0, 0)),
                new Face3(26, 38, 25, new Vector3(0, 0, -1)),
                new Face3(37, 25, 38, new Vector3(0, 0, -1)),
                new Face3(21, 41, 22, new Vector3(0, 0, 1)),
                new Face3(42, 22, 41, new Vector3(0, 0, 1)));
              geometry.faceVertexUvs[0].push(
                [new Vector2(1 / 3, 1), new Vector2(1 / 3, 0), new Vector2(2 / 3, 1)],
                [new Vector2(2 / 3, 0), new Vector2(2 / 3, 1), new Vector2(1 / 3, 0)],
                [new Vector2(1 / 3, 1), new Vector2(1 / 3, 0), new Vector2(2 / 3, 1)],
                [new Vector2(2 / 3, 0), new Vector2(2 / 3, 1), new Vector2(1 / 3, 0)],
                [new Vector2(1 / 3, 1), new Vector2(1 / 3, 0), new Vector2(2 / 3, 1)],
                [new Vector2(2 / 3, 0), new Vector2(2 / 3, 1), new Vector2(1 / 3, 0)],
                [new Vector2(1 / 3, 1), new Vector2(1 / 3, 0), new Vector2(2 / 3, 1)],
                [new Vector2(2 / 3, 0), new Vector2(2 / 3, 1), new Vector2(1 / 3, 0)]
              );
              geometry.vertices.forEach(v => {
                if (v.x > 0 && v.x < item.size.x / 2) {
                  v.x = item.size.x / 2 - item.size.b[1];
                }
                else if (v.x < 0 && v.x > -item.size.x / 2) {
                  v.x = item.size.b[3] - item.size.x / 2;
                }
                if (v.z > 0 && v.z < item.size.y / 2) {
                  v.z = item.size.y / 2 - item.size.b[2];
                }
                else if (v.z < 0 && v.z > -item.size.y / 2) {
                  v.z = item.size.b[0] - item.size.y / 2;
                }
              });
            }
            const object = new Mesh(geometry.toBufferGeometry(), [this._material.state.offline, this._material.state.offline]);
            object.userData = { id: item.id };
            group = new Group();
            group.position.set(item.pos.x + item.size.x / 2, item.pos.z + item.size.z / 2, item.pos.y + item.size.y / 2);
            group.add(object);
            if (item.size.h) {
              const load = new Mesh(new BoxGeometry(item.size.x - 1, item.size.h, item.size.y - 1), this._material.state.loaded);
              load.position.set(0, item.size.h / 2 + item.size.z / 2 + .5, 0);
              load.visible = false;
              const squire = .75 * Math.min(item.size.x, item.size.y);
              load.userData = { id: item.id, scaleX: squire / (item.size.x - 1), scaleY: squire / (item.size.y - 1) };
              group.add(load);
            }
            else {
              // children[1] 约定为货物，没有货物时放空占位，避免链条被当成货物隐藏
              group.add(new Group());
            }
            // yzc - 链式输送机：两侧钢导轨上各走一条滚子链，两端链轮，驱动端外侧挂减速电机；
            // 沿输送方向（pos.d 指定 x/y，否则取长边）。children[2] 链条，children[3] 导轨/链轮/电机
            {
              this._ensureDeviceMaterials();
              const alongX = item.pos.d ? String(item.pos.d).replace('-', '') === 'x' : item.size.x >= item.size.y;
              const length = alongX ? item.size.x : item.size.y;
              const span = alongX ? item.size.y : item.size.x;
              // 环形输送线（size.b 为四边框宽：上、右、下、左）链条走在两侧边框中线上，普通输送线靠边内缩
              const rails = item.size.b
                ? (alongX ? [item.size.b[0], item.size.b[2]] : [item.size.b[3], item.size.b[1]])
                : [1.4, 1.4];
              const width = Math.min(.42, .5 * Math.min(rails[0], rails[1]));
              const railH = .3, thick = .18, sprocketR = .32;
              const top = item.size.z / 2;
              const place = (geometry: Geometry, source: BufferGeometry, along: number, y: number, across: number, rotateAcross = false) => {
                const mesh = new Mesh(source);
                if (rotateAcross) {
                  // 圆柱轴线沿“横向”（垂直于输送方向的水平轴）
                  alongX ? mesh.rotation.x = Math.PI / 2 : mesh.rotation.z = Math.PI / 2;
                }
                mesh.position.set(alongX ? along : across, y, alongX ? across : along);
                mesh.updateMatrix();
                geometry.merge(new Geometry().fromBufferGeometry(mesh.geometry), mesh.matrix);
              };
              const chains = new Geometry();
              const steel = new Geometry();
              const offsets = [-(span / 2 - rails[0] / 2), span / 2 - rails[1] / 2];
              for (const offset of offsets) {
                // 导轨（略宽于链条）
                place(steel, new BoxGeometry(alongX ? length - .2 : width + .24, railH, alongX ? width + .24 : length - .2), 0, top + railH / 2, offset);
                // 链条压在导轨上，两端绕过链轮
                place(chains, this._chainStrip(length - 2 * sprocketR - .2, alongX ? 'x' : 'z', 'y', width, thick), 0, top + railH + thick / 2, offset);
                for (const end of [-1, 1]) {
                  place(steel, new CylinderGeometry(sprocketR, sprocketR, width + .1, 20), end * (length / 2 - sprocketR - .1), top + railH + thick / 2 - sprocketR + .09, offset, true);
                }
              }
              // 驱动：+端一根横向传动轴连两侧链轮，外侧挂减速机 + 电机（环形输送线不画驱动）
              const drive = new Geometry();
              if (!item.size.b && length >= 6) {
                const along = length / 2 - sprocketR - .1, y = top + railH + thick / 2 - sprocketR + .09;
                place(steel, new CylinderGeometry(.12, .12, span - .6, 12), along, y, 0, true);
                const side = offsets[1] + width / 2 + .7;
                place(drive, new BoxGeometry(alongX ? .9 : 1.1, 1.0, alongX ? 1.1 : .9), along - .2, y - .1, side);
                const motor = new Mesh(new CylinderGeometry(.38, .38, 1.5, 20));
                alongX ? motor.rotation.z = Math.PI / 2 : motor.rotation.x = Math.PI / 2;
                motor.position.set(alongX ? along - 1.35 : side, y - .1, alongX ? side : along - 1.35);
                motor.updateMatrix();
                drive.merge(new Geometry().fromBufferGeometry(motor.geometry), motor.matrix);
              }
              const chainMesh = new Mesh(chains.toBufferGeometry(), this._chainMaterial);
              chainMesh.userData = { id: item.id };
              const steelMesh = new Mesh(steel.toBufferGeometry(), this._steelMaterial);
              steelMesh.userData = { id: item.id };
              const parts = new Group();
              parts.add(steelMesh);
              // 只在透视图显示的件：驱动电机、侧面灯带（俯视时会显得乱）；链条和导轨俯视也保留
              const perspectiveOnly: Object3D[] = [];
              if (drive.faces.length) {
                const driveMesh = new Mesh(drive.toBufferGeometry(), this._motorMaterial);
                driveMesh.userData = { id: item.id };
                parts.add(driveMesh);
                perspectiveOnly.push(driveMesh);
              }
              // 状态边条：机身是钢灰色，状态改由两条长边的状态色边条表示（顶面边缘 + 外侧面），俯视、透视都看得到
              const glowStrips = new Geometry();
              const addStrip = (w: number, h: number, d: number, x: number, y: number, z: number) => {
                const strip = new Mesh(new BoxGeometry(w, h, d));
                strip.position.set(x, y, z);
                strip.updateMatrix();
                glowStrips.merge(new Geometry().fromBufferGeometry(strip.geometry), strip.matrix);
              };
              const sideH = .32 * Math.max(.6, item.size.z);
              for (const s of [-1, 1]) {
                // 外侧面一条
                addStrip(alongX ? length - .4 : .1, sideH, alongX ? .1 : length - .4,
                  alongX ? 0 : s * (span / 2 + .04), top - .2 * Math.max(.6, item.size.z), alongX ? s * (span / 2 + .04) : 0);
                // 顶面边缘一条（环形输送线的边框上走链条，不加顶面边条）
                if (!item.size.b) {
                  const bandW = Math.min(.7, .085 * span);
                  addStrip(alongX ? length - .2 : bandW, .03, alongX ? bandW : length - .2,
                    alongX ? 0 : s * (span / 2 - bandW / 2), top + .015, alongX ? s * (span / 2 - bandW / 2) : 0);
                }
              }
              const glowMesh = new Mesh(glowStrips.toBufferGeometry());
              glowMesh.userData = { id: item.id };
              parts.add(glowMesh);
              group.add(chainMesh, parts);
              this._looks.set(group, { body: this._industrial('conveyor'), accents: [glowMesh], details: perspectiveOnly, neutral: true });
              // 货物落在链条上
              if (item.size.h) {
                group.children[1].position.y = item.size.h / 2 + top + railH + thick + .02;
              }
            }
            break;
          }
          case 'jacking': {
            const geometry = new Geometry().fromBufferGeometry(new BoxGeometry(item.size.x - item.size.b[1] - item.size.b[3] - item.size.z, item.size.z, item.size.y - item.size.b[0] - item.size.b[2] - item.size.z));
            geometry.faces.forEach(item => item.materialIndex = 0);
            const object = new Mesh(geometry.toBufferGeometry(), [this._material.state.offline, this._material.state.offline]);
            object.userData = { id: item.id };
            const load = new Mesh(new BoxGeometry(item.size.x - 1, item.size.h, item.size.y - 1), this._material.state.loaded);
            load.position.set((item.size.b[1] - item.size.b[3]) / 2, item.size.h / 2 + item.size.z / 2 + .5, (item.size.b[2] - item.size.b[0]) / 2);
            load.visible = false;
            const squire = .75 * Math.min(item.size.x, item.size.y);
            load.userData = { id: item.id, scaleX: squire / (item.size.x - 1), scaleY: squire / (item.size.y - 1) };
            group = new Group();
            group.position.set(item.pos.x + (item.size.x + item.size.b[3] - item.size.b[1]) / 2, item.pos.z + item.size.z / 2, item.pos.y + (item.size.y + item.size.b[0] - item.size.b[2]) / 2);
            group.add(object, load);
            break;
          }
          case 'elevator': {
            group = this._buildElevator(item, scope, data);
            break;
          }
          case 'pallet': {
            const geometry = new Geometry().fromBufferGeometry(new BoxGeometry(item.size.x, item.size.z, item.size.y, 3, 1, 3));
            switch (item.pos.d) {
              case 'x':
                geometry.faces.splice(56, 2);
                geometry.faceVertexUvs[0].splice(56, 2);
                geometry.faces.splice(50, 2);
                geometry.faceVertexUvs[0].splice(50, 2);
                geometry.faces.splice(0, 12);
                geometry.faceVertexUvs[0].splice(0, 12);
                geometry.faces.forEach((item, index) => item.materialIndex = index <= 17 ? 1 : 0);
                break;
              case 'y':
                geometry.faces.splice(48, 12);
                geometry.faceVertexUvs[0].splice(48, 12);
                geometry.faces.splice(8, 2);
                geometry.faceVertexUvs[0].splice(8, 2);
                geometry.faces.splice(2, 2);
                geometry.faceVertexUvs[0].splice(2, 2);
                geometry.faces.forEach((item, index) => item.materialIndex = index >= 8 && index <= 25 ? 1 : 0);
                break;
              default:
                geometry.faces.splice(56, 2);
                geometry.faceVertexUvs[0].splice(56, 2);
                geometry.faces.splice(50, 2);
                geometry.faceVertexUvs[0].splice(50, 2);
                geometry.faces.splice(8, 2);
                geometry.faceVertexUvs[0].splice(8, 2);
                geometry.faces.splice(2, 2);
                geometry.faceVertexUvs[0].splice(2, 2);
                geometry.faces.forEach((item, index) => item.materialIndex = index >= 8 && index <= 25 ? 1 : 0);
                break;
            }
            const object = new Mesh(geometry.toBufferGeometry(), [this._material.state.offline, this._material.state.offline]);
            object.userData = { id: item.id };
            const load = new Mesh(new BoxGeometry(item.size.x - 1, item.size.z - 1, item.size.y - 1), this._material.state.loaded);
            load.visible = false;
            const squire = .75 * Math.min(item.size.x, item.size.y);
            load.userData = { id: item.id, scaleX: squire / (item.size.x - 1), scaleY: squire / (item.size.y - 1), collider: true };
            group = new Group();
            group.position.set(item.pos.x + item.size.x / 2, item.pos.z + item.size.z / 2, item.pos.y + item.size.y / 2);
            group.add(object, load);
            break;
          }
          case 'stacker': {
            data.feature = {
              dir: null,
              k: item.pos.k,
              b: item.pos.b
            };
            const geometry = new Geometry();
            const param = { front: 0, side: 0, height: item.size.z, angle: 0 };
            switch (item.pos.d) {
              case 'x':
                param.front = item.size.y;
                param.side = item.size.x;
                param.angle = -Math.PI / 2;
                data.feature.dir = 'x';
                data.feature.b += item.size.x / 2;
                break;
              case '-x':
                param.front = item.size.y;
                param.side = item.size.x;
                param.angle = Math.PI / 2;
                data.feature.dir = 'x';
                data.feature.b += item.size.x / 2;
                break;
              case 'y':
                param.front = item.size.x;
                param.side = item.size.y;
                param.angle = Math.PI;
                data.feature.dir = 'z';
                data.feature.b += item.size.y / 2;
                break;
              case '-y':
                param.front = item.size.x;
                param.side = item.size.y;
                data.feature.dir = 'z';
                data.feature.b += item.size.y / 2;
                break;
            }
            [
              { pos: { x: 0, y: -param.height / 2 + param.front / 4 / 2, z: 0 }, size: { x: param.front, y: param.front / 4, z: param.side } },
              { pos: { x: 0, y: param.height / 2 - param.front / 4 / 2, z: 0 }, size: { x: param.front / 4, y: param.front / 4, z: param.side * .8 } },
              { pos: { x: 0, y: 0, z: param.side / 4 }, size: { x: param.front / 4, y: param.height - 2 * param.front / 4, z: param.front / 4 } },
              { pos: { x: 0, y: 0, z: -param.side / 4 }, size: { x: param.front / 4, y: param.height - 2 * param.front / 4, z: param.front / 4 } },
              { pos: { x: 0, y: -param.height / 2 + param.front / 4 / 2 + param.front / 4 + 1, z: 0 }, size: { x: param.front, y: param.front / 4, z: param.side / 2 - param.front / 4 } },
              { pos: { x: 0, y: -param.height / 2 + param.front / 4 + param.front * 1.5 / 2, z: param.side / 4 + param.front / 4 / 2 + param.front / 3 / 2 }, size: { x: param.front / 2, y: param.front * 1.5, z: param.front / 3 } },
              { pos: { x: 0, y: -param.height / 2 + param.front / 4 + param.front / 2, z: -param.side / 4 - param.front / 4 / 2 - param.front / 4 / 2 }, size: { x: param.front / 4, y: param.front, z: param.front / 4 } },
              { pos: { x: 0, y: -param.height / 2 + param.front / 4 + param.front - param.front / 3, z: -param.side / 4 - param.front / 4 / 2 - param.front / 3 / 2 }, size: { x: param.front / 3, y: param.front / 2, z: param.front / 3 } }
            ].forEach((item, index) => {
              const mesh = index < 7 ?
                new Mesh(new BoxGeometry(item.size.x, item.size.y, item.size.z)) :
                new Mesh(new CylinderGeometry(item.size.x / 2, item.size.z / 2, item.size.y, 32)).rotateZ(Math.PI / 2)
              mesh.position.set(item.pos.x, item.pos.y, item.pos.z);
              mesh.updateMatrix();
              const buffer: Geometry = new Geometry().fromBufferGeometry(mesh.geometry);
              buffer.faces.forEach(item => item.materialIndex = index == 0 ? 0 : 1);
              geometry.merge(buffer, mesh.matrix);
            });
            const object = new Mesh(geometry.toBufferGeometry(), [this._material.state.offline, this._material.state.offline]);
            object.userData = { id: item.id };
            const load = new Mesh(new BoxGeometry(param.front - 1, param.height - 2 - 3 * param.front / 4, param.side / 2 - param.front / 4 - 1), this._material.state.loaded);
            load.position.set(0, param.front / 4 - 1, 0);
            load.visible = false;
            const squire = .75 * Math.min(param.front, param.side);
            load.userData = { id: item.id, scaleX: squire / (param.front - 1), scaleY: squire / (param.side / 2 - param.front / 4 - 1), collider: true };
            group = new Group();
            group.position.set(item.pos.x + item.size.x / 2, item.pos.z + item.size.z / 2, item.pos.y + item.size.y / 2);
            group.add(object, load);
            if (param.angle) {
              group.rotateY(param.angle);
            }
            break;
          }
          case 'rgv': {
            data.feature = {
              k: item.pos.k,
              b: item.pos.b,
              l: item.pos.l
            };
            const geometry = new Geometry();
            const param = { front: 0, side: 0, height: item.size.z, angle: 0 };
            switch (item.pos.d) {
              case 'x':
                param.front = item.size.y;
                param.side = item.size.x;
                data.feature.b += item.size.x / 2;
                break;
              case 'y':
                param.front = item.size.x;
                param.side = item.size.y;
                param.angle = Math.PI / 2;
                data.feature.b += item.size.y / 2;
                break;
            }
            // yzc - 四向车造型：圆角车体 + 薄顶升板（状态色）+ 深色顶升柱 + 两套深色车轮（不加外圈描边/防撞条，俯视保持干净）；现场多为核显，分段数取最低档，每车约 400 面
            // yzc - 结构约定不可改：children[0] 车体（材质 [状态色, 侧件]，层视图会隐藏侧件），children[1] 货物，children[2] 占位，children[3] 顶升板，children[4] 顶升柱，children[5] 灯条，children[6]/[7] 两套车轮
            const s = param.side, f = param.front;
            // yzc - 3d.json 的车高常配得很薄，显示高度至少取占地短边的 1/4，避免像一张薄片
            const hv = Math.max(param.height, .35 * Math.min(s, f));
            const roundedRect = (w: number, d: number, r: number) => {
              const x0 = -w / 2, y0 = -d / 2;
              const shape = new Shape();
              shape.moveTo(x0 + r, y0);
              shape.lineTo(x0 + w - r, y0);
              shape.quadraticCurveTo(x0 + w, y0, x0 + w, y0 + r);
              shape.lineTo(x0 + w, y0 + d - r);
              shape.quadraticCurveTo(x0 + w, y0 + d, x0 + w - r, y0 + d);
              shape.lineTo(x0 + r, y0 + d);
              shape.quadraticCurveTo(x0, y0 + d, x0, y0 + d - r);
              shape.lineTo(x0, y0 + r);
              shape.quadraticCurveTo(x0, y0, x0 + r, y0);
              return shape;
            };
            // 圆角板：占地 w×d，厚度 t，底面高度 bottom（局部坐标，向上为 y）
            const slab = (w: number, d: number, t: number, bottom: number) => {
              const bevelSize = .04 * Math.min(w, d);
              const bevelThickness = Math.min(.18 * t, bevelSize);
              const g = new ExtrudeGeometry(
                roundedRect(w - 2 * bevelSize, d - 2 * bevelSize, .16 * Math.min(w, d)),
                { depth: Math.max(.01, t - 2 * bevelThickness), bevelEnabled: true, bevelThickness, bevelSize, bevelSegments: 3, curveSegments: 8 }
              );
              g.rotateX(-Math.PI / 2);
              g.translate(0, bottom + bevelThickness, 0);
              return g;
            };
            const wheelR = .14 * hv;
            const wheelW = .12 * s;
            // 车体有一定厚度，车轮下半露出；顶升板是一块薄板，平时直接压在车体上
            const bodyBottom = -.25 * hv + .9 * wheelR;
            const bodyTop = .12 * hv;
            const deckBottom = bodyTop;
            const deckTop = bodyTop + .06 * hv;
            const chassis: Geometry = new Geometry().fromBufferGeometry(slab(s, f, bodyTop - bodyBottom, bodyBottom));
            chassis.faces.forEach(face => face.materialIndex = 0);
            geometry.merge(chassis);
            const object = new Mesh(geometry.toBufferGeometry(), [this._material.state.offline, this._material.state.offline]);
            object.userData = { id: item.id };
            // yzc - 顶升台面单独成件以便升降；与车身共用同一个材质数组，状态变色时一起变
            const deckGeometry: Geometry = new Geometry().fromBufferGeometry(slab(.86 * s, .86 * f, deckTop - deckBottom, deckBottom));
            deckGeometry.faces.forEach(face => face.materialIndex = 0);
            const deck = new Mesh(deckGeometry.toBufferGeometry(), object.material);
            deck.userData = { id: item.id };
            // yzc - 顶升行程按实物比例取小值：顶升位升满，中间位升一半，换向位不升（取实时数据 raw.HighStatus）
            data.feature.lift = .1 * hv;
            data.feature.liftBase = bodyTop;
            // yzc - 顶升柱：深色方柱藏在顶升板下，升起时随行程拉长，把顶升板和车体连在一起，不会出现悬空的缝
            const column = new Mesh(new BoxGeometry(.55 * s, 1, .55 * f));
            column.userData = { id: item.id };
            const load = new Mesh(new BoxGeometry(.6 * param.side - 1, item.size.h, param.front - 1), this._material.state.loaded);
            // yzc - 货物直接压在顶升板上，不留缝
            load.position.set(0, .5 * item.size.h + deckTop + .02, 0);
            load.visible = false;
            const squire = .75 * Math.min(param.front, param.side);
            load.userData = { id: item.id, scaleX: squire / (.6 * param.side - 1), scaleY: squire / (param.front - 1), collider: true, baseY: load.position.y };
            // yzc - 两套车轮（四向车换向）：一套沿局部 z 滚动（放四角），一套沿局部 x 滚动（放两端中部），互不重叠；
            // yzc - 当前轮系落地，另一套收进车体，由实时数据 raw.TowardX 驱动（见 _applyRgvToward），俯视时都被车身遮住
            const wheelSet = (rollAlongZ: boolean) => {
              const g = new Geometry();
              for (const sx of [-1, 1]) {
                for (const sz of [-1, 1]) {
                  const wheel = new Mesh(new CylinderGeometry(wheelR, wheelR, wheelW, 20));
                  if (rollAlongZ) {
                    wheel.rotation.z = Math.PI / 2;
                    wheel.position.set(sx * (s / 2 - wheelW / 2 - .06 * s), -.25 * hv + wheelR, sz * (f / 2 - wheelR - .1 * f));
                  }
                  else {
                    wheel.rotation.x = Math.PI / 2;
                    wheel.position.set(sx * .22 * s, -.25 * hv + wheelR, sz * (f / 2 - wheelW / 2 - .06 * f));
                  }
                  wheel.updateMatrix();
                  g.merge(new Geometry().fromBufferGeometry(wheel.geometry), wheel.matrix);
                }
              }
              return g.toBufferGeometry();
            };
            // 车体未旋转时局部 x 即世界 X（主通道）；旋转 90° 后沿局部 z 滚动的那套才是 X 向轮系
            data.feature.xWheelChild = param.angle ? 6 : 7;
            data.feature.wheelLift = .9 * wheelR;
            this._rgvWheelMaterial ??= new MeshLambertMaterial({ color: '#2b2f36' });
            // children[2] 占位（保持子对象顺序不变），不画任何东西
            const placeholder = new Group();
            column.material = this._rgvWheelMaterial;
            this._fitRgvColumn(column, bodyTop, 0);
            // yzc - 两端状态灯条：车头车尾各一条，透视图里按设备状态发光（见 _applyLook）
            const bodyH = bodyTop - bodyBottom;
            const lights = new Geometry();
            for (const sz of [-1, 1]) {
              const light = new Mesh(new BoxGeometry(.5 * s, .16 * bodyH, .02 * f));
              light.position.set(0, bodyBottom + .62 * bodyH, sz * (f / 2 + .01 * f));
              light.updateMatrix();
              lights.merge(new Geometry().fromBufferGeometry(light.geometry), light.matrix);
            }
            this._rgvLightMaterial ??= new MeshBasicMaterial({ color: '#cfe3f7' });
            const lightMesh = new Mesh(lights.toBufferGeometry(), this._rgvLightMaterial);
            lightMesh.userData = { id: item.id };
            const wheelsZ = new Mesh(wheelSet(true), this._rgvWheelMaterial);
            const wheelsX = new Mesh(wheelSet(false), this._rgvWheelMaterial);
            wheelsZ.userData = { id: item.id };
            wheelsX.userData = { id: item.id };
            // 默认（未收到 TowardX 前）子通道轮系落地，X 向轮系收起
            (data.feature.xWheelChild === 6 ? wheelsZ : wheelsX).position.y = data.feature.wheelLift;
            group = new Group();
            group.position.set(item.pos.x + item.size.x / 2, item.pos.z + item.size.z / 2, item.pos.y + item.size.y / 2);
            group.add(object, load, placeholder, deck, column, lightMesh, wheelsZ, wheelsX);
            // yzc - children[8] 细节件（只在透视图显示）：车身一圈状态色腰线、两端黑色橡胶防撞块、端面光电传感器
            const details = new Group();
            const band = new Geometry();
            const bandH = .08 * bodyH, bandY = bodyBottom + .32 * bodyH;
            for (const sz of [-1, 1]) {
              const strip = new Mesh(new BoxGeometry(.66 * s, bandH, .015 * f));
              strip.position.set(0, bandY, sz * (f / 2 + .006 * f));
              strip.updateMatrix();
              band.merge(new Geometry().fromBufferGeometry(strip.geometry), strip.matrix);
            }
            for (const sx of [-1, 1]) {
              const strip = new Mesh(new BoxGeometry(.015 * s, bandH, .66 * f));
              strip.position.set(sx * (s / 2 + .006 * s), bandY, 0);
              strip.updateMatrix();
              band.merge(new Geometry().fromBufferGeometry(strip.geometry), strip.matrix);
            }
            const bandMesh = new Mesh(band.toBufferGeometry());
            bandMesh.userData = { id: item.id };
            const bumpers = new Geometry();
            const sensors = new Geometry();
            for (const sz of [-1, 1]) {
              for (const sx of [-1, 1]) {
                const bumper = new Mesh(new BoxGeometry(.13 * s, .42 * bodyH, .045 * f));
                bumper.position.set(sx * .37 * s, bodyBottom + .45 * bodyH, sz * (f / 2 + .02 * f));
                bumper.updateMatrix();
                bumpers.merge(new Geometry().fromBufferGeometry(bumper.geometry), bumper.matrix);
                const sensor = new Mesh(new CylinderGeometry(.035 * s, .035 * s, .03 * f, 12));
                sensor.rotation.x = Math.PI / 2;
                sensor.position.set(sx * .2 * s, bodyBottom + .3 * bodyH, sz * (f / 2 + .012 * f));
                sensor.updateMatrix();
                sensors.merge(new Geometry().fromBufferGeometry(sensor.geometry), sensor.matrix);
              }
            }
            const bumperMesh = new Mesh(bumpers.toBufferGeometry(), this._industrial('rubber'));
            bumperMesh.userData = { id: item.id };
            const sensorMesh = new Mesh(sensors.toBufferGeometry(), this._industrial('sensor'));
            sensorMesh.userData = { id: item.id };
            // 接触阴影：车底一片柔和暗影，贴在车轮着地的高度
            const contact = this._contactShadow(1.25 * s, 1.25 * f, .5);
            contact.position.y = -.25 * hv + .02;
            details.add(bandMesh, bumperMesh, sensorMesh, contact);
            group.add(details);
            this._looks.set(group, {
              body: this._industrial('rgvBody'),
              deck,
              deckMaterial: this._industrial('rgvDeck'),
              accents: [lightMesh, bandMesh],
              details: [details]
            });
            if (param.angle) {
              group.rotateY(param.angle);
            }
            break;
          }
          case 'scanner': {
            const geometry = new Geometry().fromBufferGeometry(new BoxGeometry(item.size.x, item.size.z, item.size.y));
            geometry.faces.forEach(item => item.materialIndex = 0);
            const cone = new Mesh(new ConeGeometry(Math.PI / 2, item.size.l, 32, 1, true));
            switch (item.pos.d) {
              case 'x':
                cone.position.setX((item.size.x + item.size.l) / 2);
                cone.rotateZ(Math.PI / 2);
                break;
              case '-x':
                cone.position.setX(-(item.size.x + item.size.l) / 2);
                cone.rotateZ(-Math.PI / 2);
                break;
              case 'y':
                cone.position.setZ((item.size.y + item.size.l) / 2);
                cone.rotateX(-Math.PI / 2);
                break;
              case '-y':
                cone.position.setZ(-(item.size.y + item.size.l) / 2);
                cone.rotateX(Math.PI / 2);
                break;
              case 'z':
                cone.position.setY((item.size.z + item.size.l) / 2);
                cone.rotateZ(Math.PI);
                break;
              case '-z':
                cone.position.setY(-(item.size.z + item.size.l) / 2);
                break;
            }
            cone.updateMatrix();
            const laser = new Geometry().fromBufferGeometry(cone.geometry);
            laser.faces.forEach(item => item.materialIndex = 2);
            geometry.merge(laser, cone.matrix);
            const object = new Mesh(geometry.toBufferGeometry(), [this._material.state.offline, this._material.state.offline, this._material.laser]);
            object.userData = { id: item.id };
            group = new Group();
            group.position.set(item.pos.x + item.size.x / 2, item.pos.z + item.size.z / 2, item.pos.y + item.size.y / 2);
            group.add(object);
            break;
          }
          case 'charger': {
            const geometry = new Geometry().fromBufferGeometry(new BoxGeometry(item.size.x, item.size.z, item.size.y));
            geometry.faces.forEach(item => item.materialIndex = 0);
            const object = new Mesh(geometry.toBufferGeometry(), [this._material.state.offline, this._material.state.offline]);
            object.userData = { id: item.id };
            group = new Group();
            group.position.set(item.pos.x + item.size.x / 2, item.pos.z + item.size.z / 2, item.pos.y + item.size.y / 2);
            group.add(object);
            break;
          }
        }
        if (group) {
          group.userData = data;
          this._three.scene.add(group);
          this._device[item.id] = group;
          this._prepareShadows(group);
          this._applyLook(group);
        }
      }
      // 绘制扩展项
      this._ex.clearAxis();
      this._ex.drawStock(this._layout[scope].stock, this._layout[scope].axis, this._theme.axis);
      this._ex.drawTrack(this._layout[scope].track);
      // 自动地面
      if (!anyFlat) {
        const margin = 50;
        const ground = new Mesh(new ShapeGeometry(new Shape([
          new Vector2(xmin - margin, zmin - margin),
          new Vector2(xmin - margin, zmax + margin),
          new Vector2(xmax + margin, zmax + margin),
          new Vector2(xmax + margin, zmin - margin)
        ])), this._material.ground);
        // ground.add(new LineSegments(new EdgesGeometry(ground.geometry), this._material.edge));
        ground.rotateX(Math.PI / 2);
        ground.translateZ(.1);
        ground.userData = { layer: 255 };
        ground.receiveShadow = true;
        this._three.scene.add(ground);
      }
      // yzc - 资源控制：货位（大面积半透明、多层叠加）不接收阴影，只有地面和设备接收
      this._shadowDirty = true;
      // 世界参数
      this._world.center.set(
        xmin + (xmax - xmin) / 2,
        ymin + (ymax - ymin) / 2,
        zmin + (zmax - zmin) / 2
      );
      this._world.ceil = ymax;
      this._world.span.set(xmax - xmin, ymax - ymin, zmax - zmin);
      this._computeFocusBounds();
      this._fitPadding = Number(this._layout[scope].view?.fitPadding ?? 24);
      this._panoramicConfig = this._layout[scope].view?.panoramic;
      this._computeCameraFit();
      this._three.camera.position.copy(this._world.panoramic.position);
      this._three.camera.quaternion.copy(this._world.panoramic.quaternion);
      this._three.pointLight.position.set(this._world.center.x, ymax * 2, zmax * 2);
      this._placeSunLight(this._world.center, this._world.span, ymax);
      this._three.controls.target.copy(this._focusSpan.x > 0 ? this._focusCenter : this._world.center)
      this._three.controls.update();
      resolve();
    }));
  }

  /**
   * yzc - 按容器尺寸重新计算正交/透视相机的铺满参数，四周留 view.fitPadding
   */
  private _computeCameraFit(): void {
    const width = this._canvasHost?.clientWidth;
    const height = this._canvasHost?.clientHeight;
    if (!width || !height || this._world.span.x <= 0) {
      return;
    }
    this._three.resize(width, height);

    const pad = this._fitPadding;
    const availW = Math.max(1, width - pad * 2);
    const availH = Math.max(1, height - pad * 2);
    const aspect = availW / availH;
    const span = this._world.span;
    const focusSpan = this._focusSpan.x > 0 ? this._focusSpan : span;
    const focusCenter = this._focusSpan.x > 0 ? this._focusCenter : this._world.center;

    // yzc - 透视默认相机：分别按货架宽度和投影后的深度计算距离，避免宽扁场景被包围球推远
    const vFov = this._perspectiveFov * Math.PI / 180;
    const hFov = 2 * Math.atan(Math.tan(vFov / 2) * aspect);
    const elevation = ((this._panoramicConfig?.elevation ?? 55) * Math.PI) / 180;
    const azimuth = ((this._panoramicConfig?.azimuth ?? 0) * Math.PI) / 180;
    // yzc - 按方位角计算画面横向宽度和投影深度，四边都要留在视口内
    const projectedWidth = Math.abs(Math.cos(azimuth)) * focusSpan.x + Math.abs(Math.sin(azimuth)) * focusSpan.z;
    const projectedDepth = (
      Math.abs(Math.sin(azimuth)) * focusSpan.x +
      Math.abs(Math.cos(azimuth)) * focusSpan.z
    ) * Math.cos(elevation) + focusSpan.y * Math.sin(elevation);
    const fitDistanceX = (projectedWidth / 2) / Math.tan(hFov / 2);
    const fitDistanceZ = (projectedDepth / 2) / Math.tan(vFov / 2);
    let distance = Math.max(fitDistanceX, fitDistanceZ) * (1.15 + pad / Math.max(1, Math.min(availW, availH)));
    if (Number.isFinite(this._panoramicConfig?.distance)) {
      distance = this._panoramicConfig.distance;
    }
    const horizontal = distance * Math.cos(elevation);
    const panoramic = new Vector3(
      focusCenter.x + Math.sin(azimuth) * horizontal,
      focusCenter.y + Math.sin(elevation) * distance,
      focusCenter.z + Math.cos(azimuth) * horizontal
    );
    this._world.panoramic.position.copy(panoramic);
    this._world.panoramic.quaternion.copy(this._cameraQuaternion(panoramic, focusCenter));

    // yzc - 先算正交铺满范围，再按它反推俯视高度：透视相机在正上方看到的范围与正交相机一致，切换相机时画面不再缩放跳动
    const scale = Math.max(focusSpan.x / availW, focusSpan.z / availH);
    this._orthoScale = scale;
    const halfW = scale * width / 2;
    const halfH = scale * height / 2;
    const top = new Vector3(
      focusCenter.x,
      focusCenter.y + halfH / Math.tan(vFov / 2),
      focusCenter.z
    );
    this._world.top.position.copy(top);
    this._world.top.quaternion.copy(this._cameraQuaternion(top, focusCenter));

    if (this._three.camera.type === 'OrthographicCamera') {
      const camera: any = this._three.camera;
      camera.left = -halfW;
      camera.right = halfW;
      camera.top = halfH;
      camera.bottom = -halfH;
      // yzc - 重置滚轮缩放，否则切回层视图时按上次缩放倍数跳一下
      camera.zoom = 1;
      camera.updateProjectionMatrix();
    }
    this._updateAxisDensity();
  }

  /**
   * yzc - 按当前正交缩放计算相邻两格的屏幕像素距离，交给坐标标签决定疏密
   */
  private _updateAxisDensity(): void {
    if (!this._ex || !(this._orthoScale > 0)) {
      return;
    }
    const camera: any = this._three.camera;
    const zoom = camera.type === 'OrthographicCamera' ? (camera.zoom || 1) : 1;
    const step = Number(this._layout?.[this._scope]?.axis?.step ?? 11);
    this._ex.setAxisScale(step * zoom / this._orthoScale);
  }

  private _cameraQuaternion(position: Vector3, target: Vector3 = this._world.center): Quaternion {
    const camera = this._three.camera;
    const pos = camera.position.clone();
    const quat = camera.quaternion.clone();
    camera.position.copy(position);
    camera.lookAt(target);
    const result = camera.quaternion.clone();
    camera.position.copy(pos);
    camera.quaternion.copy(quat);
    return result;
  }

  /**
   * yzc - 容器尺寸变化时按当前视图立即重新铺满
   */
  private _onCanvasResize(): void {
    if (!this._three || !this._canvasHost || this._world.span.x <= 0) {
      return;
    }
    this._computeCameraFit();
    if (this._activeLayer > -1) {
      this._three.changeCamera('orthographic');
      this._three.camera.position.copy(this._world.top.position);
      this._three.camera.quaternion.copy(this._world.top.quaternion);
    }
    else {
      this._three.changeCamera('perspective');
      this._three.camera.position.copy(this._world.panoramic.position);
      this._three.camera.quaternion.copy(this._world.panoramic.quaternion);
    }
    this._three.controls.target.copy(this._focusSpan.x > 0 ? this._focusCenter : this._world.center);
    this._three.controls.update();
  }

  /**
   * yzc - 设备数据就绪后重新计算主体范围，并保持当前视图居中铺满
   */
  public fit(): void {
    if (!this._three || !this._canvasHost || this._world.span.x <= 0) {
      return;
    }
    this._computeFocusBounds();
    this._computeCameraFit();
    if (this._activeLayer > -1) {
      this._three.changeCamera('orthographic');
      this._three.camera.position.copy(this._world.top.position);
      this._three.camera.quaternion.copy(this._world.top.quaternion);
    }
    else {
      this._three.changeCamera('perspective');
      this._three.camera.position.copy(this._world.panoramic.position);
      this._three.camera.quaternion.copy(this._world.panoramic.quaternion);
    }
    this._three.controls.target.copy(this._focusSpan.x > 0 ? this._focusCenter : this._world.center);
    this._three.controls.update();
  }

  /**
   * yzc - 取货位、轨道和设备的外接范围，作为画布铺满的主体
   */
  private _computeFocusBounds(): void {
    const layout = this._layout?.[this._scope];
    let minX = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let minZ = Number.POSITIVE_INFINITY;
    let maxZ = Number.NEGATIVE_INFINITY;
    const add = (x: number, z: number, width: number, depth: number) => {
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x + width);
      minZ = Math.min(minZ, z);
      maxZ = Math.max(maxZ, z + depth);
    };
    // yzc - 货格步进/尺寸取 3d.json 的 axis 配置（缺省 11/10），换项目只改 3d.json 即可
    const step = Number(layout?.axis?.step ?? 11);
    const cell = Number(layout?.axis?.cell ?? 10);
    // yzc - 只按货位算主体范围：track 的坐标写法与 stock 不同（含 14/15 排线段），混算会让中心下偏、地图下方留大片空白；无货位时才用轨道
    const hasStock = (layout?.stock || []).some((layer: any[]) => layer?.length);
    for (const group of hasStock ? [layout.stock] : [layout?.track]) {
      for (const layer of group || []) {
        for (const range of layer || []) {
          add(step * range[1], step * range[0], step * (range[3] - range[1]) + cell, step * (range[2] - range[0]) + cell);
        }
      }
    }
    // yzc - 设备用场景中实际模型的包围盒，包含实时坐标，避免初始画面遗漏设备
    const deviceBox = new Box3();
    for (const key in this._device) {
      const device = this._device[key];
      device.updateMatrixWorld(true);
      deviceBox.expandByObject(device);
    }
    if (!deviceBox.isEmpty()) {
      minX = Math.min(minX, deviceBox.min.x);
      maxX = Math.max(maxX, deviceBox.max.x);
      minZ = Math.min(minZ, deviceBox.min.z);
      maxZ = Math.max(maxZ, deviceBox.max.z);
    }
    if (!Number.isFinite(minX) || !Number.isFinite(minZ)) {
      this._focusCenter.copy(this._world.center);
      this._focusSpan.copy(this._world.span);
      return;
    }
    const pad = 12;
    minX -= pad;
    maxX += pad;
    minZ -= pad;
    maxZ += pad;
    this._focusCenter.set((minX + maxX) / 2, this._world.center.y, (minZ + maxZ) / 2);
    this._focusSpan.set(maxX - minX, this._world.span.y, maxZ - minZ);
  }

  /**
   * 显示图层
   */
  public visible(layer: number): void {
    this._activeLayer = layer;
    if (layer > -1) {
      for (const object of this._three.scene.children) {
        if (object.userData.layer !== undefined && !object.userData.axis) {
          object.visible = ((1 << layer) & object.userData.layer) > 0;
        }
      }
      // shk - 坐标标签与货格同步显示，不等待相机动画结束
      if (this._layout[this._scope]?.axis) {
        this._ex.setAxisVisible(true);
      }
    }
    else {
      for (const object of this._three.scene.children) {
        if (!object.userData.axis) {
          object.visible = true;
        }
      }
      // shk - 透视视图隐藏坐标标签
      this._ex.setAxisVisible(false);
    }
    this._ex.applyLayer(layer);
  }

  private _syncObjectVisibility(object: Object3D): void {
    if (object.userData.layer === undefined || object.userData.axis) {
      return;
    }
    if (this._activeLayer > -1) {
      object.visible = ((1 << this._activeLayer) & object.userData.layer) > 0;
    }
    else {
      object.visible = true;
    }
  }

  /**
   * yzc - 输送线/提升机部件材质：链条（滚子链纹理）、钢件、电机用金属质感的物理材质，
   * 并给场景加一次室内环境光（只影响 MeshStandardMaterial，原有货架/四向车的 Lambert 材质不受影响）
   */
  private _ensureDeviceMaterials(): void {
    if (!this._envReady && this._three?.renderer) {
      // 环境反射贴图生成要几十毫秒，放到下一轮事件里做，避免和建场景挤在同一个长任务里卡住打开
      this._envReady = true;
      setTimeout(() => {
        if (!this._three?.renderer) {
          return;
        }
        const pmrem = new PMREMGenerator(this._three.renderer);
        this._three.scene.environment = pmrem.fromScene(new RoomEnvironment(), .04).texture;
        pmrem.dispose();
        this._three.markActive(300);
      }, 120);
    }
    this._chainMaterial ??= new MeshStandardMaterial({ map: this._makeChainTexture(), color: '#ffffff', metalness: .55, roughness: .45, envMapIntensity: .45 });
    this._steelMaterial ??= new MeshStandardMaterial({ color: '#9aa3ad', metalness: .55, roughness: .48, envMapIntensity: .45 });
    this._motorMaterial ??= new MeshStandardMaterial({ color: '#2f4f6e', metalness: .35, roughness: .5, envMapIntensity: .4 });
  }

  /**
   * yzc - 滚子链俯视纹理：一个纹理周期 = 两个节距（外链板 + 内链板），销轴高光；远处 mipmap 自然融成深色金属
   */
  private _makeChainTexture(): CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 32;
    const g = canvas.getContext('2d');
    g.fillStyle = '#141619';
    g.fillRect(0, 0, 128, 32);
    const plate = (x: number, w: number, h: number, color: string) => {
      const y = (32 - h) / 2, r = h / 2;
      g.fillStyle = color;
      g.beginPath();
      g.moveTo(x + r, y);
      g.arcTo(x + w, y, x + w, y + h, r);
      g.arcTo(x + w, y + h, x, y + h, r);
      g.arcTo(x, y + h, x, y, r);
      g.arcTo(x, y, x + w, y, r);
      g.fill();
    };
    // 销轴在 x=16、x=80（节距 64px）。内链板（窄、暗）连 80→144，跨过纹理边界，左右各画一份保证平铺无缝
    plate(68, 88, 18, '#2c3036');
    plate(-60, 88, 18, '#2c3036');
    // 外链板（宽、亮）连 16→80
    plate(4, 88, 26, '#4b525b');
    // 销轴，带一点高光
    for (const x of [16, 80]) {
      g.fillStyle = '#1b1e22';
      g.beginPath();
      g.arc(x, 16, 6, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#9aa3ad';
      g.beginPath();
      g.arc(x - 1.2, 14.8, 3, 0, Math.PI * 2);
      g.fill();
    }
    const texture = new CanvasTexture(canvas);
    texture.wrapS = RepeatWrapping;
    texture.anisotropy = 8;
    return texture;
  }

  /**
   * yzc - 一段链条：连续链条带 + 滚子链纹理（每个纹理周期 = 1 个场景单位，即两个节距）
   * dir 链条走向，thickAxis 链板厚度方向，另一个轴为链条宽度方向；中心在原点
   */
  private _chainStrip(length: number, dir: 'x' | 'y' | 'z', thickAxis: 'x' | 'y' | 'z', width: number, thick: number): BufferGeometry {
    const geometry = new BoxGeometry(length, thick, width);
    const uv = geometry.attributes.uv, normal = geometry.attributes.normal;
    for (let i = 0; i < uv.count; i++) {
      // 除两个端面外，各面的 u 都沿链条长度方向，按长度重复纹理
      if (Math.abs(normal.getX(i)) < .5) {
        uv.setX(i, uv.getX(i) * length);
      }
    }
    if (dir === 'z') {
      geometry.rotateY(Math.PI / 2);
    }
    else if (dir === 'y') {
      geometry.rotateZ(Math.PI / 2);
      if (thickAxis === 'z') {
        geometry.rotateY(Math.PI / 2);
      }
    }
    return geometry;
  }

  /**
   * yzc - 判断提升机载货台的输送方向：哪一侧（x 两侧 / y 两侧）贴着输送线，就沿哪个方向；都不贴时取长边
   */
  private _elevatorTransferAlongX(item: any, scope: number): boolean {
    const gap = 2;
    const x0 = item.pos.x, x1 = item.pos.x + item.size.x, y0 = item.pos.y, y1 = item.pos.y + item.size.y;
    let xSide = 0, ySide = 0;
    for (const other of this._layout[scope].device) {
      if (other.type !== 'conveyor') {
        continue;
      }
      const ox0 = other.pos.x, ox1 = other.pos.x + other.size.x, oy0 = other.pos.y, oy1 = other.pos.y + other.size.y;
      const overlapX = ox0 < x1 && ox1 > x0, overlapY = oy0 < y1 && oy1 > y0;
      if (overlapY && (Math.abs(ox1 - x0) <= gap || Math.abs(ox0 - x1) <= gap)) {
        xSide++;
      }
      if (overlapX && (Math.abs(oy1 - y0) <= gap || Math.abs(oy0 - y1) <= gap)) {
        ySide++;
      }
    }
    return xSide || ySide ? xSide > ySide : item.size.x >= item.size.y;
  }

  /**
   * yzc - 往复式提升机：四立柱钢框架（状态色）+ 两侧垂直提升链条与上下链轮 + 顶部电机，载货台自带链式输送机，随 currentLayer 升降
   * 子对象约定：children[0] 框架（材质 [状态色, 状态色]），children[1] 货物（随载货台升降），children[2] 载货台，children[3] 提升机构，children[4] 点选碰撞体
   * 楼层台面高度取 pos.l（如 [5,15,25]），未配置时沿用同设备组四向车的 pos.l，再缺省 [5,15,25]
   */
  private _buildElevator(item: any, scope: number, data: any): Group {
    const W = item.size.x, D = item.size.y, H = item.size.z; // 场景坐标：X=W，Y(高)=H，Z=D
    const post = Math.min(1.2, .08 * Math.min(W, D));
    // 框架、电机等都用倒角立方体，棱边受光有柔和过渡
    const addBox = (geometry: Geometry, w: number, h: number, d: number, x: number, y: number, z: number) => {
      const box = new Mesh(this._bevelBox(w, h, d, Math.min(.16, .15 * Math.min(w, h, d))));
      box.position.set(x, y, z);
      box.updateMatrix();
      geometry.merge(new Geometry().fromBufferGeometry(box.geometry), box.matrix);
    };
    const addCylinder = (geometry: Geometry, r: number, len: number, axis: 'x' | 'z', x: number, y: number, z: number) => {
      const cylinder = new Mesh(new CylinderGeometry(r, r, len, 28));
      if (axis === 'x') {
        cylinder.rotation.z = Math.PI / 2;
      }
      else {
        cylinder.rotation.x = Math.PI / 2;
      }
      cylinder.position.set(x, y, z);
      cylinder.updateMatrix();
      geometry.merge(new Geometry().fromBufferGeometry(cylinder.geometry), cylinder.matrix);
    };
    // 框架：四根立柱 + 顶部、底部一圈横梁
    const frame = new Geometry();
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        addBox(frame, post, H, post, sx * (W / 2 - post / 2), 0, sz * (D / 2 - post / 2));
      }
    }
    for (const y of [H / 2 - post / 2, -H / 2 + post / 2]) {
      for (const s of [-1, 1]) {
        addBox(frame, W, post, post, 0, y, s * (D / 2 - post / 2));
        addBox(frame, post, post, D, s * (W / 2 - post / 2), y, 0);
      }
    }
    frame.faces.forEach(face => face.materialIndex = 0);
    const object = new Mesh(frame.toBufferGeometry(), [this._material.state.offline, this._material.state.offline]);
    object.userData = { id: item.id };

    this._ensureDeviceMaterials();

    // 载货台：钢平台 + 两条导轨上的链条，沿输送方向（与对接输送线方向一致）
    const alongX = item.pos.d ? String(item.pos.d).replace('-', '') === 'x' : this._elevatorTransferAlongX(item, scope);
    const pw = W - 2 * post - .6, pd = D - 2 * post - .6, pt = .8;
    const carriage = new Group();
    // 台面用中灰钢板色（俯视时正面受光，浅色钢会发白）
    const platform = new Mesh(new BoxGeometry(pw, pt, pd), this._industrial('platform'));
    platform.position.y = -pt / 2;
    platform.userData = { id: item.id };
    const carriageChains = new Geometry();
    const carriageRails = new Geometry();
    const length = alongX ? pw : pd, span = alongX ? pd : pw;
    for (const offset of [-(span / 2 - 1.4), span / 2 - 1.4]) {
      const rail = new Mesh(new BoxGeometry(alongX ? length - .2 : .66, .3, alongX ? .66 : length - .2));
      rail.position.set(alongX ? 0 : offset, .15, alongX ? offset : 0);
      rail.updateMatrix();
      carriageRails.merge(new Geometry().fromBufferGeometry(rail.geometry), rail.matrix);
      const strand = new Mesh(this._chainStrip(length - .6, alongX ? 'x' : 'z', 'y', .42, .18));
      strand.position.set(alongX ? 0 : offset, .39, alongX ? offset : 0);
      strand.updateMatrix();
      carriageChains.merge(new Geometry().fromBufferGeometry(strand.geometry), strand.matrix);
    }
    const carriageChainMesh = new Mesh(carriageChains.toBufferGeometry(), this._chainMaterial);
    carriageChainMesh.userData = { id: item.id };
    const carriageRailMesh = new Mesh(carriageRails.toBufferGeometry(), this._steelMaterial);
    carriageRailMesh.userData = { id: item.id };
    carriage.add(platform, carriageRailMesh, carriageChainMesh);

    // 货物：放在载货台链条上，随载货台升降
    const h = item.size.h || 5;
    const load = new Mesh(new BoxGeometry(pw - 1, h, pd - 1), this._material.state.loaded);
    load.visible = false;
    const squire = .75 * Math.min(pw, pd);
    load.userData = { id: item.id, scaleX: squire / (pw - 1), scaleY: squire / (pd - 1) };

    // 提升机构：不进出货的两侧立面中间各一组垂直链条（上下链轮之间的一圈），顶部传动轴 + 电机
    const lift = new Geometry();
    const liftChains = new Geometry();
    const r = Math.min(1.1, .09 * (alongX ? D : W));
    const sideOffset = (alongX ? D : W) / 2 - post - .35; // 链条所在立面（垂直于输送方向的两侧）
    const top = H / 2 - post - r - .3, bottom = -H / 2 + post + r + .3;
    for (const s of [-1, 1]) {
      for (const y of [top, bottom]) {
        addCylinder(lift, r + .15, .5, alongX ? 'z' : 'x', alongX ? 0 : s * sideOffset, y, alongX ? s * sideOffset : 0);
      }
      for (const strandOffset of [-r, r]) {
        const strand = new Mesh(this._chainStrip(top - bottom, 'y', alongX ? 'z' : 'x', .45, .22));
        strand.position.set(alongX ? strandOffset : s * sideOffset, (top + bottom) / 2, alongX ? s * sideOffset : strandOffset);
        strand.updateMatrix();
        liftChains.merge(new Geometry().fromBufferGeometry(strand.geometry), strand.matrix);
      }
      // 载货台与提升链条之间的连接耳板（随载货台走，放到 carriage 里）
      const lug = new Mesh(new BoxGeometry(alongX ? 2.4 * r : .5, 1.2, alongX ? .5 : 2.4 * r), this._steelMaterial);
      lug.position.set(alongX ? 0 : s * (sideOffset - .1), -pt / 2, alongX ? s * (sideOffset - .1) : 0);
      lug.userData = { id: item.id };
      carriage.add(lug);
    }
    addCylinder(lift, .25, (alongX ? D : W) - 2 * post, alongX ? 'z' : 'x', 0, top, 0);
    const liftMesh = new Mesh(lift.toBufferGeometry(), this._steelMaterial);
    liftMesh.userData = { id: item.id };
    const liftChainMesh = new Mesh(liftChains.toBufferGeometry(), this._chainMaterial);
    liftChainMesh.userData = { id: item.id };
    const motor = new Geometry();
    addBox(motor, alongX ? 2.2 : 3.2, 1.8, alongX ? 3.2 : 2.2, 0, H / 2 + .9, 0);
    addCylinder(motor, .7, 2, alongX ? 'x' : 'z', alongX ? 2.4 : 0, H / 2 + .9, alongX ? 0 : 2.4);
    const motorMesh = new Mesh(motor.toBufferGeometry(), this._motorMaterial);
    motorMesh.userData = { id: item.id };
    const mechanism = new Group();
    mechanism.add(liftMesh, liftChainMesh, motorMesh);

    // 点选碰撞体：框架是镂空的，用整机大小的透明盒子保证点击/悬停仍能选中提升机
    const collider = new Mesh(new BoxGeometry(W, H, D), this._material.hidden);
    collider.userData = { id: item.id, collider: true };

    const group = new Group();
    group.position.set(item.pos.x + W / 2, item.pos.z + H / 2, item.pos.y + D / 2);
    group.add(object, load, carriage, mechanism, collider);
    // yzc - 状态显示：顶部角上一个警示灯 + 顶框外侧一圈状态色灯带（透视图里框架是浅灰钢色）
    const status = new Geometry();
    for (const s of [-1, 1]) {
      addBox(status, W + .12, .28, .1, 0, H / 2 - post * .5, s * (D / 2 + .05));
      addBox(status, .1, .28, D + .12, s * (W / 2 + .05), H / 2 - post * .5, 0);
    }
    const statusBand = new Mesh(status.toBufferGeometry());
    statusBand.userData = { id: item.id };
    const beacon = new Mesh(new CylinderGeometry(.45, .55, .9, 20));
    beacon.position.set(W / 2 - post / 2, H / 2 + .45, D / 2 - post / 2);
    beacon.userData = { id: item.id };
    // 接触阴影：提升机底座周围一圈柔和暗影
    const contact = this._contactShadow(W + 4, D + 4, .4);
    contact.position.y = -H / 2 + .03;
    mechanism.add(statusBand, beacon, contact);
    // 俯视（分层视图）：显示状态色框架 + 载货台（钢台面、输送链条，看得出进出货方向）；
    // 顶部电机、横穿的传动轴、警示灯/灯带从正上方看会显得乱，只在透视图显示
    this._looks.set(group, { body: this._industrial('frame'), accents: [statusBand, beacon], details: [mechanism] });
    const levels: number[] = Array.isArray(item.pos.l) ? item.pos.l
      : this._layout[scope].device.find((d: any) => d.type === 'rgv' && Array.isArray(d.pos?.l))?.pos.l ?? [5, 15, 25];
    data.feature = { l: levels, loadHalf: h / 2 };
    // 初始停在一层（data 之后会成为 group.userData，所以当前高度记在 data 上）
    this._setElevatorLift(group, levels[0] - group.position.y, h / 2);
    data.liftY = levels[0] - group.position.y;
    return group;
  }

  /**
   * yzc - 提升机载货台与货物移动到局部高度 y（载货台台面所在高度）
   */
  private _setElevatorLift(group: Group, y: number, loadHalf: number): void {
    group.children[2].position.y = y;
    group.children[1].position.y = y + .5 + loadHalf;
    group.userData.liftY = y;
  }

  /**
   * yzc - 提升机升降联动：按推送的当前层（currentLayer，缺省 positionlayer/layer）把载货台移到对应楼层台面
   */
  private _applyElevatorLift(key: string, raw: any, tween: boolean): void {
    const group = this._device[key];
    const feature = group?.userData.feature;
    const floor = Number(raw?.currentLayer ?? raw?.positionlayer ?? raw?.layer);
    if (!feature?.l || !Number.isFinite(floor) || floor < 1) {
      return;
    }
    const height = feature.l[Math.min(floor, feature.l.length) - 1];
    if (!Number.isFinite(height)) {
      return;
    }
    const target = height - group.position.y;
    if (group.userData.liftY === target) {
      return;
    }
    const tweenKey = `${key}#elevator`;
    this._tween[tweenKey]?.stop();
    if (tween) {
      this._tween[tweenKey] = new Tween({ pos: group.userData.liftY ?? target })
        .to({ pos: target }, 1500)
        .easing(Easing.Quadratic.InOut)
        .onUpdate(e => this._setElevatorLift(group, e.pos, feature.loadHalf))
        .start();
    }
    else {
      this._setElevatorLift(group, target, feature.loadHalf);
    }
  }

  /**
   * yzc - 四向车顶升联动：HighStatus 3 顶升位升满、2 中间位升一半、1 换向位/0 不在位落下；货物随台面一起升降
   */
  private _applyRgvLift(key: string, highStatus: any, tween: boolean): void {
    const group = this._device[key];
    const load = group?.children[1];
    const deck = group?.children[3];
    if (!deck || highStatus === undefined || highStatus === null) {
      return;
    }
    const level = Number(highStatus) === 3 ? 1 : Number(highStatus) === 2 ? .5 : 0;
    const offset = (group.userData.feature?.lift ?? 0) * level;
    if (group.userData.liftOffset === offset) {
      return;
    }
    group.userData.liftOffset = offset;
    const column = group.children[4];
    const base = group.userData.feature?.liftBase ?? 0;
    const apply = (y: number) => {
      deck.position.y = y;
      if (load) {
        load.position.y = (load.userData.baseY ?? load.position.y) + y;
      }
      if (column) {
        this._fitRgvColumn(column, base, y);
      }
    };
    const tweenKey = `${key}#lift`;
    this._tween[tweenKey]?.stop();
    if (tween) {
      this._tween[tweenKey] = new Tween({ pos: deck.position.y })
        .to({ pos: offset }, this._rgvAnimMs('liftMs'))
        .easing(Easing.Sinusoidal.InOut)
        .onUpdate(e => apply(e.pos))
        .start();
    }
    else {
      apply(offset);
    }
  }

  /**
   * yzc - 四向车动作时长（毫秒）：取 3d.json 当前设备组 rgvMotion.towardMs（换向）/ rgvMotion.liftMs（顶升），缺省 1500，按现场实际时间匹配
   */
  private _rgvAnimMs(name: 'towardMs' | 'liftMs'): number {
    const value = Number(this._layout?.[this._scope]?.rgvMotion?.[name]);
    return Number.isFinite(value) && value >= 0 ? value : 1500;
  }

  /**
   * yzc - 四向车换向联动：TowardX 1 = 主通道 X 向轮系落地，0 = 子通道轮系落地；另一套收进车体
   */
  private _applyRgvToward(key: string, towardX: any, tween: boolean): void {
    const group = this._device[key];
    const feature = group?.userData.feature;
    if (!feature?.xWheelChild || towardX === undefined || towardX === null) {
      return;
    }
    const xOn = Number(towardX) === 1;
    if (group.userData.towardX === xOn) {
      return;
    }
    group.userData.towardX = xOn;
    const xSet = group.children[feature.xWheelChild];
    const ySet = group.children[feature.xWheelChild === 6 ? 7 : 6];
    if (!xSet || !ySet) {
      return;
    }
    const lift = feature.wheelLift ?? 0;
    const xFrom = xSet.position.y, yFrom = ySet.position.y;
    const xTo = xOn ? 0 : lift, yTo = xOn ? lift : 0;
    const apply = (t: number) => {
      xSet.position.y = xFrom + (xTo - xFrom) * t;
      ySet.position.y = yFrom + (yTo - yFrom) * t;
    };
    const tweenKey = `${key}#toward`;
    this._tween[tweenKey]?.stop();
    if (tween) {
      this._tween[tweenKey] = new Tween({ pos: 0 })
        .to({ pos: 1 }, this._rgvAnimMs('towardMs'))
        .easing(Easing.Sinusoidal.InOut)
        .onUpdate(e => apply(e.pos))
        .start();
    }
    else {
      apply(1);
    }
  }

  /**
   * yzc - 顶升柱从车体顶面延伸到顶升板底面（上下各插入一点，避免缝隙），行程为 0 时几乎看不到
   */
  private _fitRgvColumn(column: Object3D, base: number, offset: number): void {
    const overlap = .02;
    const height = Math.max(.001, offset + 2 * overlap);
    column.scale.y = height;
    column.position.y = base - overlap + height / 2;
  }

  private _applyLightTheme(): void {
    if (!this._three?.ambientLight || !this._three?.pointLight) {
      return;
    }
    const ambient = Number(this._theme?.lightAmbient);
    const point = Number(this._theme?.lightPoint);
    // yzc - 环境光/点光源按主题值打折，余下亮度交给天空光 + 带阴影的主光，顶面亮度与原来接近、侧面更有层次
    // 货架、地面等原有 Lambert 材质的亮度基本保持原样（不发灰），主光只补一点方向感和阴影
    this._three.ambientLight.intensity = .85 * (Number.isFinite(ambient) ? ambient : 1);
    this._three.pointLight.intensity = .6 * (Number.isFinite(point) ? point : 1);
    if (this._hemiLight && this._sunLight) {
      // 主题里没有明暗标记，按地面颜色亮度判断
      const dark = new Color(this._theme?.ground ?? '#e8e8e8').getHSL({ h: 0, s: 0, l: 0 }).l < .35;
      // 天空光多一点、主光少一点：明暗过渡和阴影更柔和
      this._hemiLight.intensity = dark ? .28 : .38;
      this._sunLight.intensity = dark ? .32 : .4;
    }
  }

  /**
   * yzc - 拟真光照：高分屏按实际像素渲染（上限 2 倍，照顾核显），天空光 + 方向主光 + 柔和阴影
   */
  private _setupRealisticLighting(): void {
    const renderer = this._three.renderer;
    // 先按屏幕原生像素渲染，随后按像素预算决定超采样倍率；
    // 阴影用 PCF（比 PCFSoft 便宜），且不逐帧重算，只在设备变化/动画/镜头移动时按需更新（见 _tickShadows）
    renderer.setPixelRatio(window.devicePixelRatio || 1);
    // 画质与资源：按像素预算超采样（小画布最高 1.5 倍屏幕像素，全屏时回到原生分辨率），空闲时每秒只渲染 10 帧
    const dpr = window.devicePixelRatio || 1;
    this._three.pixelBudget = 1.6e6;
    this._three.maxPixelRatio = Math.min(2, dpr * 1.5);
    this._three.idleFps = 10;
    this._three.isBusy = () => getAllTweens().length > 0 || this._shadowDirty;
    this._three.applyPixelBudget();
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = PCFShadowMap;
    renderer.shadowMap.autoUpdate = false;
    renderer.shadowMap.needsUpdate = true;
    this._hemiLight = new HemisphereLight(0xffffff, 0xb8bec6, .4);
    this._three.scene.add(this._hemiLight);
    this._sunLight = new DirectionalLight(0xffffff, .75);
    this._sunLight.castShadow = true;
    this._sunLight.shadow.mapSize.set(2048, 2048);
    // 偏移取大一些，避免大平面（输送线台面、地面）出现条纹状的自阴影
    this._sunLight.shadow.bias = -.0015;
    this._sunLight.shadow.normalBias = .25;
    this._sunLight.shadow.radius = 3;
    this._three.scene.add(this._sunLight, this._sunLight.target);
  }

  /**
   * yzc - 阴影只在透视图开启；俯视（分层视图）是平面监控风格，不要阴影
   */
  private _setShadowsForView(): void {
    if (this._sunLight) {
      this._sunLight.castShadow = this._viewMode === 'perspective';
      this._shadowDirty = true;
    }
  }

  private _shadowDirty = true;
  private _shadowAt = 0;

  /**
   * yzc - 阴影按需更新：有数据刷新或补间动画（升降、行驶、顶升）时才重算，且最多每 100ms 一次；静止时不重算
   */
  private _tickShadows(): void {
    const shadowMap = this._three?.renderer?.shadowMap;
    if (!shadowMap?.enabled) {
      return;
    }
    this._followShadowCamera();
    const now = performance.now();
    if ((this._shadowDirty || getAllTweens().length > 0) && now - this._shadowAt >= 100) {
      shadowMap.needsUpdate = true;
      this._shadowAt = now;
      this._shadowDirty = false;
    }
  }

  private _sceneReach = 200;
  private _sceneCeil = 30;
  private _sunAim = { x: NaN, z: NaN, reach: NaN };

  /**
   * yzc - 记录场景范围，先按整个场景摆主光；之后由 _followShadowCamera 跟随镜头收紧阴影范围
   */
  private _placeSunLight(center: Vector3, span: Vector3, ceil: number): void {
    this._sceneReach = Math.max(span.x, span.z) * .6 + 20;
    this._sceneCeil = ceil;
    this._aimSun(center, this._sceneReach);
  }

  /**
   * yzc - 主光从左前上方照射，阴影相机罩住 center 周围 reach 范围（范围越小，阴影越细腻）
   */
  private _aimSun(center: Vector3, reach: number): void {
    if (!this._sunLight) {
      return;
    }
    const ceil = this._sceneCeil;
    this._sunLight.position.set(center.x - .35 * reach, ceil + reach, center.z + .55 * reach);
    this._sunLight.target.position.set(center.x, 0, center.z);
    const cam = this._sunLight.shadow.camera;
    cam.left = -reach;
    cam.right = reach;
    cam.top = reach;
    cam.bottom = -reach;
    cam.near = 1;
    cam.far = 4 * reach + 2 * ceil;
    cam.updateProjectionMatrix();
    this._sunAim = { x: center.x, z: center.z, reach };
  }

  /**
   * yzc - 阴影跟随镜头：镜头拉近时阴影只覆盖看得到的区域，同样大小的阴影贴图精度高得多；镜头明显移动才重算
   */
  private _followShadowCamera(): void {
    const controls = this._three?.controls;
    if (!controls || !this._sunLight?.castShadow) {
      return;
    }
    const target = controls.target;
    const distance = this._three.camera.position.distanceTo(target);
    const reach = Math.min(this._sceneReach, Math.max(35, distance * .85));
    const moved = Math.hypot(target.x - this._sunAim.x, target.z - this._sunAim.z) > .2 * this._sunAim.reach;
    if (moved || !(Math.abs(reach - this._sunAim.reach) < .2 * this._sunAim.reach)) {
      this._aimSun(target, reach);
      this._shadowDirty = true;
    }
  }


  /**
   * yzc - 倒角立方体：所有棱边带小圆角倒角（受光后有一条柔和高光），中心在原点
   */
  private _bevelBox(w: number, h: number, d: number, r = .12): BufferGeometry {
    const b = Math.max(.01, Math.min(r, w / 2 - .01, h / 2 - .01, d / 2 - .01));
    const shape = new Shape();
    shape.moveTo(-w / 2 + b, -d / 2 + b);
    shape.lineTo(w / 2 - b, -d / 2 + b);
    shape.lineTo(w / 2 - b, d / 2 - b);
    shape.lineTo(-w / 2 + b, d / 2 - b);
    shape.lineTo(-w / 2 + b, -d / 2 + b);
    const geometry = new ExtrudeGeometry(shape, { depth: Math.max(.001, h - 2 * b), bevelEnabled: true, bevelThickness: b, bevelSize: b, bevelSegments: 3, curveSegments: 1 });
    geometry.rotateX(-Math.PI / 2);
    geometry.translate(0, -(h - 2 * b) / 2, 0);
    return geometry;
  }

  private _blobMaterial: MeshBasicMaterial;

  /**
   * yzc - 接触阴影：设备脚下一片柔和的径向渐变暗影，让设备“落”在地面/货架上（只在透视图显示，几乎零开销）
   */
  private _contactShadow(w: number, d: number, opacity = .45): Mesh {
    if (!this._blobMaterial) {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 64;
      const g = canvas.getContext('2d');
      const gradient = g.createRadialGradient(32, 32, 4, 32, 32, 32);
      gradient.addColorStop(0, 'rgba(0,0,0,1)');
      gradient.addColorStop(.55, 'rgba(0,0,0,.55)');
      gradient.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = gradient;
      g.fillRect(0, 0, 64, 64);
      this._blobMaterial = new MeshBasicMaterial({ map: new CanvasTexture(canvas), transparent: true, depthWrite: false, opacity });
    }
    const blob = new Mesh(new ShapeGeometry(new Shape([new Vector2(-w / 2, -d / 2), new Vector2(w / 2, -d / 2), new Vector2(w / 2, d / 2), new Vector2(-w / 2, d / 2)])), this._blobMaterial);
    // ShapeGeometry 的 UV 等于形状坐标，换算到 0~1 才能铺满整张渐变贴图
    const uv = blob.geometry.attributes.uv;
    for (let i = 0; i < uv.count; i++) {
      uv.setXY(i, uv.getX(i) / w + .5, uv.getY(i) / d + .5);
    }
    blob.rotateX(-Math.PI / 2);
    blob.renderOrder = -1;
    return blob;
  }

  /**
   * yzc - 设备投射/接收阴影（透明货物、碰撞体不投影），其余场景物体只接收阴影
   */
  private _prepareShadows(group: Object3D): void {
    group.traverse((object: any) => {
      if (!object.isMesh) {
        return;
      }
      if (Array.isArray(object.material)) {
        this._compactGroups(object.geometry);
      }
      const materials = Array.isArray(object.material) ? object.material : [object.material];
      const ghost = materials.some((m: any) => m === this._material.hidden || m?.transparent);
      object.castShadow = !ghost;
      // 设备之间不互相投影（阴影贴图精度有限，投在台面上会成斑纹），只投到地面
      object.receiveShadow = false;
    });
  }

  /**
   * yzc - 性能：多材质网格每个分组就是一次绘制调用。把材质相同的分组挪到一起合并成一段（非索引几何），
   * 例如四向车车身从 24 次绘制降到 1~2 次；只改顶点顺序，不改外观
   */
  private _compactGroups(geometry: BufferGeometry): void {
    const groups = geometry.groups;
    if (geometry.index || groups.length <= 1) {
      return;
    }
    const order = [...new Set(groups.map(g => g.materialIndex))].sort((a, b) => a - b);
    if (order.length === groups.length) {
      return;
    }
    const ranges: { start: number, count: number }[] = [];
    const merged: { start: number, count: number, materialIndex: number }[] = [];
    let cursor = 0;
    for (const materialIndex of order) {
      const start = cursor;
      for (const g of groups) {
        if (g.materialIndex === materialIndex) {
          ranges.push(g);
          cursor += g.count;
        }
      }
      merged.push({ start, count: cursor - start, materialIndex });
    }
    for (const name of Object.keys(geometry.attributes)) {
      const attribute = geometry.attributes[name] as BufferAttribute;
      const size = attribute.itemSize;
      const array = new (attribute.array.constructor as any)(cursor * size);
      let offset = 0;
      for (const range of ranges) {
        array.set((attribute.array as any).subarray(range.start * size, (range.start + range.count) * size), offset);
        offset += range.count * size;
      }
      geometry.setAttribute(name, new BufferAttribute(array, size, attribute.normalized));
    }
    geometry.clearGroups();
    merged.forEach(g => geometry.addGroup(g.start, g.count, g.materialIndex));
  }

  private _paintMap = new Map<Material, MeshStandardMaterial>();
  private _neutralTop: MeshLambertMaterial;

  /**
   * yzc - 俯视时钢灰机身（输送线）用的平涂材质：与地面、货位拉开层次，又不抢四向车的状态色
   */
  private _neutralTopMaterial(): MeshLambertMaterial {
    // 深湖蓝：俯视正上方受光强，固有色要更深，显示出来才与透视图一致
    return this._neutralTop ??= new MeshLambertMaterial({ color: '#1a4a59', side: DoubleSide });
  }

  /**
   * yzc - 状态色对应的工业漆材质（随主题色同步）
   */
  private _paintOf(state: Material): MeshStandardMaterial {
    let paint = this._paintMap.get(state);
    if (!paint) {
      this._ensureDeviceMaterials();
      const color = (state as MeshLambertMaterial).color ?? new Color('#1677ff');
      // 场景灯光是按原来的 Lambert 材质配的，总亮度对物理材质偏高；固有色按 PAINT_GAIN 压暗，受光面显示出来的正好是状态色，不发白发青
      paint = new MeshStandardMaterial({ color: toPaint(color), metalness: .08, roughness: .72, envMapIntensity: .22, side: DoubleSide });
      this._paintMap.set(state, paint);
    }
    return paint;
  }

  /**
   * yzc - 状态色对应的发光灯条材质（随主题色同步）
   */
  private _glowOf(state: Material): MeshStandardMaterial {
    let glow = this._glowMap.get(state);
    if (!glow) {
      const color = (state as MeshLambertMaterial).color ?? new Color('#1677ff');
      // 纯自发光（底色黑、几乎不反光），显示出来的颜色与页面图例的状态色一致，不被光照提亮
      glow = new MeshStandardMaterial({ color: '#000000', emissive: color.clone(), emissiveIntensity: 1, roughness: .9, metalness: 0, envMapIntensity: 0 });
      this._glowMap.set(state, glow);
    }
    return glow;
  }

  /**
   * yzc - 工业配色材质：四向车石墨灰机身、拉丝钢顶升板、提升机/输送线浅灰钢架、黑色橡胶防撞块、深色传感器
   */
  private _industrial(name: 'rgvBody' | 'rgvDeck' | 'platform' | 'frame' | 'conveyor' | 'rubber' | 'sensor' | 'warning'): MeshStandardMaterial {
    this._ensureDeviceMaterials();
    // 环境反射强度压低（envMapIntensity），否则浅色环境会把金属件反射成一片白
    const spec = {
      rgvBody: { color: '#30353c', metalness: .3, roughness: .45, envMapIntensity: .5 },
      rgvDeck: { color: '#b9c0c7', metalness: .7, roughness: .32, envMapIntensity: .55 },
      platform: { color: '#5f6871', metalness: .45, roughness: .5, envMapIntensity: .3 },
      frame: { color: '#b4bcc4', metalness: .35, roughness: .5, envMapIntensity: .35 },
      // 输送线机身：深湖蓝（偏绿的蓝），哑光
      conveyor: { color: '#1c5a6e', metalness: .2, roughness: .66, envMapIntensity: .25 },
      rubber: { color: '#16181b', metalness: 0, roughness: .85, envMapIntensity: .2 },
      sensor: { color: '#0d0f12', metalness: .6, roughness: .2, envMapIntensity: .6 },
      warning: { color: '#f2b51d', metalness: .15, roughness: .5, envMapIntensity: .35 }
    }[name];
    return this._lookMaterial[name] ??= new MeshStandardMaterial(spec);
  }

  /**
   * yzc - 按当前视图切换设备外观：透视图用工业配色 + 状态灯条，俯视用整块状态色并收起细节件
   */
  private _applyLook(group: Object3D): void {
    const look = this._looks.get(group);
    if (!look) {
      return;
    }
    const body = group.children[0] as Mesh;
    const materials = body.material as Material[];
    const state = group.userData.stateMaterial ?? this._material.state.offline;
    if (this._viewMode === 'perspective') {
      // 主体用状态色的“工业漆”（带光泽的物理材质），远看颜色清楚，近看有质感
      // neutral：机身固定钢灰色（如输送线），状态只看边条；否则主体用状态色工业漆
      const paint = look.neutral ? look.body : this._paintOf(state);
      materials[0] = paint;
      if (materials[1] !== this._material.hidden) {
        materials[1] = paint;
      }
      if (look.deck) {
        look.deck.material = look.deckMaterial;
      }
      look.details?.forEach(o => o.visible = true);
      look.topOnly?.forEach(o => o.visible = false);
    }
    else {
      materials[0] = look.neutral ? this._neutralTopMaterial() : state;
      if (look.deck) {
        look.deck.material = materials;
      }
      look.details?.forEach(o => o.visible = false);
      look.topOnly?.forEach(o => {
        o.visible = true;
        o.material = state;
      });
    }
    const glow = this._glowOf(state);
    look.accents.forEach(mesh => mesh.material = glow);
  }

  private _hasRgvCoordinate(raw: any): boolean {
    return raw && Number.isFinite(Number(raw.Tier)) && Number.isFinite(Number(raw.Bay)) && Number.isFinite(Number(raw.Row));
  }

  /**
   * 全景视图
   */
  public panoramic(): void {
    // shk - 透视视图不显示坐标系
    this._ex.setAxisVisible(false);
    this._computeFocusBounds();
    this._computeCameraFit();
    // 操作方式
    this._three.controls.enabled = false;
    this._three.controls.mouseButtons.LEFT = 0;
    this._three.controls.mouseButtons.RIGHT = 2;
    // 载货样式
    this._material.state.loaded.opacity = .25;
    this._viewMode = 'perspective';
    this._setShadowsForView();
    for (const key in this._device) {
      const material = ((this._device[key].children[0] as Mesh).material as Material[]);
      material[1] = material[0];
      this._device[key].children[1]?.scale.set(1, 1, 1);
      this._applyLook(this._device[key]);
    }
    // 切换透视相机
    this._three.changeCamera('perspective');
    const pos0 = this._three.camera.position.clone(), pos1 = this._world.panoramic.position.clone();
    const qua0 = this._three.camera.quaternion.clone(), qua1 = this._world.panoramic.quaternion.clone();
    new Tween({ val: 0 })
      .to({ val: 1 }, this._animate(pos0, pos1).duration)
      .onUpdate(proc => {
        this._three.camera.position.copy(pos0.lerp(pos1, proc.val));
        this._three.camera.quaternion.copy(qua0.slerp(qua1, proc.val));
      })
      .onComplete(() => {
        this._three.controls.maxPolarAngle = Math.PI;
        this._three.controls.target.copy(this._focusSpan.x > 0 ? this._focusCenter : this._world.center);
        this._three.controls.update();
        this._three.controls.enabled = true;
      })
      .easing(Easing.Quadratic.InOut)
      .start();
  }

  /**
   * 顶视图
   */
  public top(): void {
    this._computeFocusBounds();
    this._computeCameraFit();
    // 操作方式
    this._three.controls.enabled = false;
    this._three.controls.mouseButtons.LEFT = 2;
    this._three.controls.mouseButtons.RIGHT = 0;
    const pos0 = this._three.camera.position.clone(), pos1 = this._world.top.position.clone();
    const qua0 = this._three.camera.quaternion.clone(), qua1 = this._world.top.quaternion.clone();
    new Tween({ val: 0 })
      .to({ val: 1 }, this._animate(pos0, pos1).duration)
      .onUpdate(proc => {
        this._three.camera.position.copy(pos0.lerp(pos1, proc.val));
        this._three.camera.quaternion.copy(qua0.slerp(qua1, proc.val));
      })
      .onComplete(() => {
        // 载货样式
        this._material.state.loaded.opacity = 1;
        this._viewMode = 'top';
        this._setShadowsForView();
        for (const key in this._device) {
          const material = ((this._device[key].children[0] as Mesh).material as Material[]);
          material[1] = this._material.hidden;
          this._device[key].children[1]?.scale.set(this._device[key].children[1].userData.scaleX, 1, this._device[key].children[1].userData.scaleY);
          this._applyLook(this._device[key]);
        }
        // 切换正交相机
        this._three.changeCamera('orthographic');
        this._computeCameraFit();
        this._three.controls.maxPolarAngle = 0;
        this._three.controls.target.copy(this._focusSpan.x > 0 ? this._focusCenter : this._world.center);
        this._three.controls.update();
        this._three.controls.enabled = true;
      })
      .easing(Easing.Quadratic.InOut)
      .start();
  }

  /**
   * shk - 悬浮编号跟随鼠标，靠近边缘时自动偏移到光标四周
   */
  private updateHoverTooltip(e: MouseEvent): void {
    const deviceHit = this._three.getIntersects(e, Object.values(this._device).filter(i => i.visible), true)
      .find(i => i.object.visible || i.object.userData.collider)?.object.userData.id;
    const text = deviceHit || this._ex.resolveHoverId(e);
    if (text) {
      this.showHoverTooltip(text, e);
    }
    else {
      this.hideHoverTooltip();
    }
  }

  private showHoverTooltip(text: string, e: MouseEvent): void {
    this._hoverTipEl.textContent = text;
    this._hoverTipEl.style.display = 'block';
    this.positionHoverTooltip(e);
  }

  private positionHoverTooltip(e: MouseEvent): void {
    const rect = this._canvasHost.getBoundingClientRect();
    const gap = 14;
    const el = this._hoverTipEl;
    el.style.visibility = 'hidden';
    el.style.display = 'block';
    const tip = el.getBoundingClientRect();
    el.style.visibility = 'visible';
    const localX = e.clientX - rect.left;
    const localY = e.clientY - rect.top;
    let left = localX + gap;
    let top = localY + gap;
    if (left + tip.width > rect.width - 4) {
      left = localX - tip.width - gap;
    }
    if (top + tip.height > rect.height - 4) {
      top = localY - tip.height - gap;
    }
    left = Math.max(4, Math.min(left, rect.width - tip.width - 4));
    top = Math.max(4, Math.min(top, rect.height - tip.height - 4));
    el.style.left = `${left}px`;
    el.style.top = `${top}px`;
  }

  private hideHoverTooltip(): void {
    if (this._hoverTipEl) {
      this._hoverTipEl.style.display = 'none';
    }
  }

  /**
   * 工具提示（搜索定位设备，仍使用场景内标注）
   */
  public tooltip(id: string): boolean {
    this.hideHoverTooltip();
    const device = this._device[id];
    if (device) {
      if (!this._tooltip) {
        const element = document.createElement('div');
        element.className = 'monitor-search-tooltip';
        element.style.margin = '14px';
        element.style.paddingLeft = '8px';
        element.style.paddingRight = '8px';
        element.style.borderRadius = '4px';
        element.style.pointerEvents = 'none';
        this._tooltip = new CSS2DObject(element);
        this._applyTooltipTheme();
        this._three.scene.add(this._tooltip);
      }
      this._tooltip.element.innerHTML = device.userData.id;
      this._tooltip.position.set(device.position.x, device.position.y, device.position.z);
      return true;
    }
    else {
      if (this._tooltip) {
        this._three.scene.remove(this._tooltip);
        this._tooltip = null;
      }
      return false;
    }
  }

  /**
   * 刷新状态
   */
  public refresh(data: { [key: string]: any }, tween: boolean): void {
    this._shadowDirty = true;
    this._three?.markActive(300);
    for (const key in data) {
      if (this._device[key]) {
        this._device[key].userData.data = this._device[key].userData.data ? Object.assign(this._device[key].userData.data, data[key]) : data[key];
        // 状态
        if (data[key].state !== undefined && data[key].state !== null) {
          const material = (this._device[key].children[0] as Mesh).material as Material[];
          material[0] = this._device[key].userData.data.enabled ?
            (this._material.state[data[key].state] || this._material.state.idle) :
            this._material.state.disabled;
          if (material[1] != this._material.hidden) {
            material[1] = material[0];
          }
          this._device[key].userData.stateMaterial = material[0];
          this._applyLook(this._device[key]);
        }
        // 载货
        if (data[key].loaded !== undefined && data[key].loaded !== null && this._device[key].children[1]) {
          this._device[key].children[1].visible = !!data[key].loaded;
        }
        // 特性
        switch (this._device[key].userData.type) {
          case 'stacker': {
            const feature = this._device[key].userData.feature;
            if (feature?.dir && data[key].raw) {
              const pos = feature.k * Math.max(1, data[key].raw.xCoord) + feature.b;
              if (tween) {
                this._tween[key]?.stop();
                this._tween[key] = new Tween({ pos: this._device[key].position[feature.dir] })
                  .to({ pos: pos }, 1000)
                  .easing(Easing.Linear.None)
                  .onUpdate(e => this._device[key].position[feature.dir] = e.pos)
                  .start();
              }
              else {
                this._device[key].position[feature.dir] = pos;
              }
            }
            break;
          }
          case 'elevator': {
            this._applyElevatorLift(key, data[key].raw, tween);
            break;
          }
          //车正反的 Bay变负数
          case 'rgv': {
            this._applyRgvLift(key, data[key].raw?.HighStatus, tween);
            this._applyRgvToward(key, data[key].raw?.TowardX, tween);
            if (this._hasRgvCoordinate(data[key].raw)) {
              const tier = Number(data[key].raw.Tier);
              const bay = Number(data[key].raw.Bay);
              const row = Number(data[key].raw.Row);
              const feature = this._device[key].userData.feature;
              if (!feature?.l) {
                break;
              }
              const height = feature.l[Math.max(0, tier - 1)];
              if (!Number.isFinite(height)) {
                break;
              }
              this._device[key].userData.layer = 1 << (tier - 1);
              this._device[key].position.y = height;
              this._device[key].position.x = feature.k * Math.max(1, bay + 1) + feature.b;
              this._device[key].position.z = feature.k * Math.max(1, row + 1) + feature.b;
              this._syncObjectVisibility(this._device[key]);
            }
            break;
          }
        }
      }
      else if (/^\d{2}-\d{2}-\d{2}$/.test(key)) {
        this._ex.refresh(key, data[key].loaded);
      }
    }
  }

  /**
   * 更换主题
   */
  public theme(theme: MonitorCanvasTheme): void {
    this._theme = theme;
    this._applyLightTheme();
    this._material.font.color.set(theme.font);
    this._material.line.color.set(theme.line);
    this._material.infra.color.set(theme.infra);
    this._material.ground.color.set(theme.ground);
    this._material.edge.color.set(theme.edge);
    this._applyLaserColor(theme.laser);
    for (const key in theme.state) {
      this._material.state[key]?.color.set(theme.state[key]);
    }
    // yzc - 工业漆和状态灯条跟随新的状态色
    this._paintMap.forEach((paint, state) => {
      const color = (state as MeshLambertMaterial).color;
      if (color) {
        paint.color.copy(toPaint(color));
      }
    });
    this._glowMap.forEach((glow, state) => {
      const color = (state as MeshLambertMaterial).color;
      if (color) {
        glow.emissive.copy(color);
      }
    });
    this._applyTooltipTheme();
    this._ex.theme({ axis: theme.axis });
  }

  /**
   * yzc - 生成激光渐变纹理，主题切换时用新纹理替换旧纹理
   */
  private _makeLaserTexture(color: string): CanvasTexture {
    const rgb = new Color(color);
    const canvas = document.createElement('canvas');
    canvas.width = 1;
    canvas.height = 256;
    const context = canvas.getContext('2d');
    const gradient = context.createLinearGradient(0, 0, 0, canvas.height);
    gradient.addColorStop(0, color);
    gradient.addColorStop(1, `rgba(${255 * rgb.r},${255 * rgb.g},${255 * rgb.b},0)`);
    context.fillStyle = gradient;
    context.fillRect(0, 0, 1, canvas.height);
    return new CanvasTexture(canvas);
  }

  /**
   * yzc - 更新激光材质渐变，不影响设备上已引用的材质实例
   */
  private _applyLaserColor(color: string): void {
    const texture = this._makeLaserTexture(color);
    this._material.laser.map?.dispose();
    this._material.laser.map = texture;
    this._material.laser.needsUpdate = true;
  }

  /**
   * yzc - 将 --canvas-tooltip-* 同步到悬停提示和搜索定位提示
   */
  private _applyTooltipTheme(): void {
    if (this._hoverTipEl) {
      this._hoverTipEl.style.color = this._theme.tooltipText;
      this._hoverTipEl.style.background = this._theme.tooltipBg;
    }
    if (this._tooltip?.element) {
      (this._tooltip.element as HTMLElement).style.color = this._theme.tooltipText;
      (this._tooltip.element as HTMLElement).style.background = this._theme.tooltipBg;
    }
  }

  /**
   * yzc - 选点建任务模式开关
   */
  public set pickMode(value: boolean) {
    this._pickMode = value;
  }

  public get pickMode(): boolean {
    return this._pickMode;
  }

  /**
   * yzc - 从射线命中对象解析设备 id
   */
  private resolveDeviceId(object: Object3D): string {
    let id = object.userData?.id;
    if (!id) {
      let parent = object.parent;
      while (parent && !id) {
        id = parent.userData?.id;
        parent = parent.parent;
      }
    }
    return id;
  }

  /**
   * yzc - 选点建任务：解析单击命中的输送线/提升机（提升机优先，避免被同位输送线挡住）
   */
  private resolvePickDevice(e: any): { kind: 'conveyor' | 'elevator', id: string } | null {
    const hits = this._three.getIntersects(e, Object.values(this._device).filter(i => i.visible), true)
      .filter(i => i.object.visible || i.object.userData.collider);
    const kinds: Array<'elevator' | 'conveyor'> = ['elevator', 'conveyor'];
    for (const kind of kinds) {
      for (const hit of hits) {
        const id = this.resolveDeviceId(hit.object);
        if (id && this._device[id]?.userData?.type === kind) {
          return { kind, id };
        }
      }
    }
    return null;
  }

  /**
   * yzc - 单击选点（货格 / 输送线 / 提升机）
   */
  private cellclick(e: any): void {
    if (!this._pickMode) {
      return;
    }
    const device = this.resolvePickDevice(e);
    if (device) {
      this.emit('cellclick', device);
      return;
    }
    const bin = this._ex.focus(e);
    if (bin) {
      this.emit('cellclick', { kind: 'bin', id: bin });
      return;
    }
    const track = this._ex.focusTrack(e);
    if (track) {
      this.emit('cellclick', { kind: 'bin', id: track });
    }
  }

  /**
   * 双击事件处理
   */
  private dblclick(e: any) {
    // yzc - 选点模式下禁用双击货位载货切换
    if (this._pickMode) {
      return;
    }
    let mesh = this._three.getIntersects(e, Object.values(this._device).filter(i => i.visible), true).find(i => i.object.visible || i.object.userData.collider)?.object;
    let device = mesh && this._device[this.resolveDeviceId(mesh)];
    // this.emit('dblclick', device?.userData);
    let data = device?.userData;
    if (!data) {
      const bin = this._ex.focus(e);
      if (bin) {
        data = { logicType: 'bin', data: { id: bin } };
      }
    }
    this.emit('dblclick', data);
  }
}
