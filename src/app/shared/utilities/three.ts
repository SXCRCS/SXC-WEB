import { EventEmitter, isDevMode } from '@angular/core';
import { PerspectiveCamera, Raycaster, Scene, Vector2, WebGLRenderer } from 'three';
import { CSS2DRenderer } from 'three/examples/jsm/renderers/CSS2DRenderer.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

/** three.js 场景、相机、渲染器、标签层和镜头控制的封装，按需控制帧率与分辨率 */
export class Three {
  public readonly scene = new Scene();
  public readonly camera: PerspectiveCamera;
  public readonly renderer: WebGLRenderer;
  public readonly css2dRenderer = new CSS2DRenderer();
  public readonly controls: OrbitControls;
  public readonly raycaster = new Raycaster();
  public readonly onrender = new EventEmitter<any>();
  /** 每帧绘制前触发，用来更新镜头，当帧就能看到 */
  public readonly beforerender = new EventEmitter<void>();

  /** 空闲帧率；有数据刷新或 isBusy 返回 true 时按 60 帧渲染，操作镜头时跟随屏幕刷新率 */
  public idleFps = 10;
  public isBusy: () => boolean;
  /** 像素预算：画布越小超采样倍率越高，画布大/全屏时自动回到原生分辨率，最高 maxPixelRatio */
  public pixelBudget = 0;
  public maxPixelRatio = 2;

  private _frame: number;
  private _activeUntil = 0;
  private _smoothUntil = 0;
  private _lastFrame = 0;

  constructor(private _element: HTMLElement, fov: number) {
    const width = this._element.clientWidth, height = this._element.clientHeight;
    this.camera = new PerspectiveCamera(fov, width / Math.max(1, height), .1, 10000);
    this.renderer = new WebGLRenderer({ alpha: true, antialias: true });
    // 查着色器日志会同步等待显卡编译，只在开发时查
    this.renderer.debug.checkShaderErrors = isDevMode();
    this.renderer.setSize(width, height);
    this.renderer.setClearColor(0xffffff, 0);
    this._element.appendChild(this.renderer.domElement);

    this.css2dRenderer.setSize(width, height);
    this.css2dRenderer.domElement.style.position = 'absolute';
    this.css2dRenderer.domElement.style.top = '0';
    this._element.appendChild(this.css2dRenderer.domElement);

    this.controls = new OrbitControls(this.camera, this.surface);
    this.controls.keys.LEFT = 'ArrowRight';
    this.controls.keys.UP = 'ArrowDown';
    this.controls.keys.RIGHT = 'ArrowLeft';
    this.controls.keys.BOTTOM = 'ArrowUp';
    this.controls.listenToKeyEvents(document.documentElement);
    // 停下后自动回到空闲帧率
    this.controls.addEventListener('start', () => this.markActive(1000));
    this.controls.addEventListener('change', () => this.markActive(400));
    ['pointerdown', 'wheel'].forEach(type => this.surface.addEventListener(type, () => this.markActive(600, true), { passive: true }));
    this.surface.addEventListener('pointermove', e => this.markActive(600, e.buttons > 0), { passive: true });
  }

  /** 最上层的交互面 */
  public get surface(): HTMLElement {
    return this.css2dRenderer.domElement;
  }

  public render(): void {
    this._frame = requestAnimationFrame(() => this.render());
    const now = performance.now();
    const busy = now < this._activeUntil || !!this.isBusy?.();
    if (now >= this._smoothUntil && now - this._lastFrame < 1000 / (busy ? 60 : this.idleFps) - 2) {
      return;
    }
    this._lastFrame = now;
    this.beforerender.emit();
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
    this.css2dRenderer.render(this.scene, this.camera);
    this.onrender.emit();
  }

  /** 停止渲染和镜头控制（含全局方向键），场景与显存保留 */
  public pause(): void {
    cancelAnimationFrame(this._frame);
    this.controls.enabled = false;
  }

  /** 立即补画一帧再恢复循环：画布离开文档后内容可能已被浏览器丢弃 */
  public resume(): void {
    this.controls.enabled = true;
    this._lastFrame = 0;
    this.render();
  }

  /** 接下来 ms 毫秒内按 60 帧渲染；smooth 为 true 时跟随屏幕刷新率（镜头在动） */
  public markActive(ms = 600, smooth = false): void {
    const until = performance.now() + ms;
    this._activeUntil = Math.max(this._activeUntil, until);
    if (smooth) this._smoothUntil = Math.max(this._smoothUntil, until);
  }

  public applyPixelBudget(width = this._element.clientWidth, height = this._element.clientHeight): void {
    if (!this.pixelBudget) {
      return;
    }
    const dpr = window.devicePixelRatio || 1;
    const ratio = Math.min(Math.max(dpr, this.maxPixelRatio), Math.max(dpr, Math.sqrt(this.pixelBudget / Math.max(1, width * height))));
    if (Math.abs(ratio - this.renderer.getPixelRatio()) > .01) {
      this.renderer.setPixelRatio(ratio);
    }
  }

  public resize(width: number, height: number): void {
    this.applyPixelBudget(width, height);
    this.renderer.setSize(width, height);
    this.css2dRenderer.setSize(width, height);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.markActive();
  }

  /** 让射线指向鼠标或触点所在位置 */
  public aim(event: MouseEvent | TouchEvent): void {
    this.raycaster.setFromCamera(this.ndc(event), this.camera);
  }

  /** 鼠标或触点在画布上的位置，换算到 -1 ~ 1 */
  public ndc(event: MouseEvent | TouchEvent): Vector2 {
    const rect = this.surface.getBoundingClientRect();
    const { clientX, clientY } = event instanceof MouseEvent ? event : event.touches[0];
    return new Vector2(
      (clientX - rect.left) / rect.width * 2 - 1,
      1 - (clientY - rect.top) / rect.height * 2
    );
  }

  public dispose(): void {
    cancelAnimationFrame(this._frame);
    this.controls.dispose();
    this.scene.traverse((object: any) => {
      [object.material ?? []].flat().forEach((item: any) => item.dispose());
      object.geometry?.dispose();
    });
    this.renderer.forceContextLoss();
    this.renderer.dispose();
    this.scene.clear();
  }
}
