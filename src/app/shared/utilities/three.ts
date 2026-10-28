import { EventEmitter } from '@angular/core';
import { Scene, Camera, OrthographicCamera, PerspectiveCamera, WebGLRenderer, AmbientLight, PointLight, Raycaster, Intersection, Vector3, Object3D, Box3, MathUtils } from 'three';
import { CSS2DRenderer } from 'three/examples/jsm/renderers/CSS2DRenderer.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import Stats from 'stats.js';

export class Three {

  private _element: HTMLElement;
  private _render: FrameRequestCallback;
  private _frame: number;
  private _camera: { orthographic: OrthographicCamera, perspective: PerspectiveCamera };

  constructor(element: HTMLElement) {
    this._element = element;
    this.onrender = new EventEmitter<any>();
    this._render = () => {
      this._frame = requestAnimationFrame(this._render);
      this.renderer.render(this.scene, this.camera);
      this.css2dRenderer?.render(this.scene, this.camera);
      this.controls?.update();
      this.stats?.update();
      this.onrender.emit();
    };
  }

  public scene: Scene;
  public camera: Camera;
  public renderer: WebGLRenderer;
  public css2dRenderer: CSS2DRenderer;
  public ambientLight: AmbientLight;
  public pointLight: PointLight;
  public controls: OrbitControls;
  public stats: Stats;
  public raycaster: Raycaster;
  public onrender: EventEmitter<any>;

  public render(): void {
    this._render(0);
  }

  public initScene(): void {
    this.scene = new Scene();
  }
  public initCamera(type?: 'orthographic' | 'perspective'): void {
    this._camera = { orthographic: null, perspective: null };
    const aspect = this._element.clientWidth / this._element.clientHeight;
    if (type === 'orthographic') {
      this.camera = this._camera.orthographic = new OrthographicCamera(-167 * aspect / 2, 167 * aspect / 2, 167 / 2, -167 / 2, 0.1, 10000);
    }
    else {
      this.camera = this._camera.perspective = new PerspectiveCamera(60, aspect, 0.1, 10000);
    }
    this.camera.position.set(-100, 100, 100);
    this.camera.lookAt(new Vector3(0, 0, 0));
  }

  public initRenderer(): void {
    this.renderer = new WebGLRenderer({
      alpha: true,
      antialias: true
    });
    this.renderer.setSize(this._element.clientWidth, this._element.clientHeight);
    this.renderer.setClearColor(0xffffff, 0);
    this._element.appendChild(this.renderer.domElement);
  }

  /**
   * yzc - 容器尺寸变化时同步渲染器尺寸与两个相机的 aspect
   */
  public resize(width: number, height: number): void {
    if (!this.renderer || !this.css2dRenderer) {
      return;
    }
    const w = Math.max(1, width);
    const h = Math.max(1, height);
    this.renderer.setSize(w, h);
    this.css2dRenderer.setSize(w, h);
    const aspect = w / h;
    if (this._camera?.perspective) {
      this._camera.perspective.aspect = aspect;
      this._camera.perspective.updateProjectionMatrix();
    }
  }

  public initCSS2DRenderer(): void {
    this.css2dRenderer = new CSS2DRenderer();
    this.css2dRenderer.setSize(this._element.clientWidth, this._element.clientHeight);
    this.css2dRenderer.domElement.style.position = 'absolute';
    this.css2dRenderer.domElement.style.top = '0';
    this._element.appendChild(this.css2dRenderer.domElement);
  }

  public initAmbientLight(): void {
    this.ambientLight = new AmbientLight(0xffffff);
    this.scene.add(this.ambientLight);
  }

  public initPointLight(): void {
    this.pointLight = new PointLight(0xffffff);
    this.pointLight.position.set(-100, 100, -100);
    this.scene.add(this.pointLight);
  }

  public initControls(): void {
    this.controls = new OrbitControls(this.camera, this.css2dRenderer?.domElement || this.renderer.domElement);
    this.controls.keys.LEFT = 'ArrowRight';
    this.controls.keys.UP = 'ArrowDown';
    this.controls.keys.RIGHT = 'ArrowLeft';
    this.controls.keys.BOTTOM = 'ArrowUp';
    this.controls.listenToKeyEvents(document.documentElement);
  }

  public initStats(): void {
    this.stats = new Stats();
    this.stats.dom.style.position = 'absolute';
    this.stats.dom.style.left = '16px';
    this.stats.dom.style.top = '16px';
    this._element.appendChild(this.stats.dom);
  }

  public initRaycaster(): void {
    this.raycaster = new Raycaster();
    // yzc - 图层 1 放“只拾取、不渲染”的网格（如货位点选网格），相机只渲染图层 0
    this.raycaster.layers.enable(1);
  }

  public getIntersects(event: MouseEvent | TouchEvent, objects?: Object3D[], recursive = false): Intersection[] {
    event.preventDefault();
    const domElement = this.css2dRenderer?.domElement || this.renderer.domElement;
    let mouse: { x: number, y: number };
    if (event instanceof MouseEvent) {
      mouse = {
        x: event.offsetX,
        y: event.offsetY
      };
    }
    else {
      const rect = domElement.getBoundingClientRect();
      mouse = {
        x: event.touches[0].clientX - rect.x,
        y: event.touches[0].clientY - rect.y
      };
    }
    this.raycaster.setFromCamera({
      x: (mouse.x / domElement.offsetWidth) * 2 - 1,
      y: -(mouse.y / domElement.offsetHeight) * 2 + 1
    }, this.camera);
    return this.raycaster.intersectObjects(objects || this.scene.children, recursive);
  }

  public changeCamera(type: 'orthographic' | 'perspective'): void {
    if (type == 'orthographic') {
      if (this.camera == this._camera.perspective) {
        const distince = this.controls ?
          this.controls.getDistance() :
          this._camera.perspective.position.distanceTo(new Box3().setFromObject(this.scene).getCenter(new Vector3()));
        const height = 2 * distince * Math.tan(MathUtils.degToRad(this._camera.perspective.fov / 2));
        const width = height * this._camera.perspective.aspect;
        if (this._camera.orthographic) {
          this._camera.orthographic.zoom = 1;
          this._camera.orthographic.left = -width / 2;
          this._camera.orthographic.right = width / 2;
          this._camera.orthographic.top = height / 2;
          this._camera.orthographic.bottom = -height / 2;
          this._camera.orthographic.updateProjectionMatrix();
        }
        else {
          this._camera.orthographic = new OrthographicCamera(
            width / -2,
            width / 2,
            height / 2,
            height / -2,
            this._camera.perspective.near,
            this._camera.perspective.far);
        }
        this._camera.orthographic.position.copy(this._camera.perspective.position);
        this._camera.orthographic.quaternion.copy(this._camera.perspective.quaternion);
        this.camera = this._camera.orthographic;
        this.controls && (this.controls.object = this.camera);
      }
    }
    else {
      if (this.camera == this._camera.orthographic) {
        this._camera.perspective ??= new PerspectiveCamera(60, this._element.clientWidth / this._element.clientHeight, this._camera.orthographic.near, this._camera.orthographic.far);
        const center = this.controls ? this.controls.target.clone() : new Box3().setFromObject(this.scene).getCenter(new Vector3());
        const distince = (this._camera.orthographic.top - this._camera.orthographic.bottom) / 2 / this._camera.orthographic.zoom / Math.tan(MathUtils.degToRad(this._camera.perspective.fov / 2));
        this._camera.perspective.position.copy(center.add(this._camera.orthographic.position.clone().sub(center).normalize().multiplyScalar(distince)))
        this._camera.perspective.quaternion.copy(this._camera.orthographic.quaternion);
        this.camera = this._camera.perspective;
        this.controls && (this.controls.object = this.camera);
      }
    }
  }

  public dispose(): void {
    cancelAnimationFrame(this._frame);
    this.scene.traverse((object: any) => {
      object.material && (Array.isArray(object.material) ? object.material.forEach(item => item.dispose()) : object.material.dispose());
      object.geometry?.dispose();
      object = null;
    });
    this.renderer.forceContextLoss();
    this.renderer.dispose();
    this.scene.clear();
  }
}
