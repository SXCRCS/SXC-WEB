import { Quaternion, Raycaster, Vector2, Vector3 } from 'three';
import { Three } from '../../../shared/utilities/three';

/** Two-point architectural perspective. Vertical vanishing point is at infinity.
 * Do not rotate devices to fake a straight mast. Instead use depth -z+k*y in camera
 * space. For world up (0,cos(a),sin(a)) the depth derivative is exactly zero.
 * Fade to native perspective when orbiting overhead, well before tan(a) diverges. */
export function verticalShift(sinPitch: number): number {
  const s = Math.abs(sinPitch);
  if (s >= .90) return 0;
  const t = Math.max(0, (s - .60) / .30);
  return sinPitch / Math.sqrt(1 - s * s) * (1 - t * t * (3 - 2 * t));
}

const UP = new Vector3(0, 1, 0);
/** 拖动一个画布高度转过的弧度 */
const ROTATE_SPEED = 1.6 * Math.PI;
/** 开始旋转后，竖线校正退到普通透视的时长 ms */
const SETTLE = 200;

/**
 * 透视图的鼠标拖动：左键平移、右键（或 Ctrl/Shift+左键）旋转。
 * 按下时鼠标所指的点是锚点：平移时它始终在光标下，旋转时它在屏幕上不动。
 * 滚轮、触屏、方向键仍由 OrbitControls 处理。
 */
export class CameraDrag {
  /** 竖线校正强度。校正量随俯仰变化会让画面变形，所以旋转后退到 0，回默认镜头时恢复为 1 */
  public upright = 1;

  private _mode: 'pan' | 'rotate' | null = null;
  private _anchor: Vector3 | null = null;
  /** 锚点应在的屏幕位置（NDC） */
  private _at = new Vector2();
  private _pointer = new Vector2();
  private _turn = new Vector2();
  private _dirty = false;
  private _settling = false;
  private _lastFrame = 0;

  constructor(private _three: Three, private _pointAt: (raycaster: Raycaster) => Vector3 | null) {
    const surface = _three.surface;
    surface.addEventListener('pointerdown', e => this._start(e));
    surface.addEventListener('pointermove', e => this._move(e));
    ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(type => surface.addEventListener(type, () => this._end()));
    _three.beforerender.subscribe(() => this._apply());
  }

  /** 当前镜头的竖线校正量，渲染投影与拖动计算共用 */
  public get shift(): number {
    return verticalShift(this._three.camera.matrixWorld.elements[9]) * this.upright;
  }

  /** 镜头改由动画或复位接管 */
  public cancel(): void {
    this._end();
    this._anchor = null;
    this._dirty = this._settling = false;
  }

  private _start(e: PointerEvent): void {
    if (e.pointerType === 'touch' || (e.button !== 0 && e.button !== 2)) return;
    const { camera, controls, raycaster, surface } = this._three;
    this._three.aim(e);
    const distance = camera.position.distanceTo(controls.target);
    this._anchor = this._pointAt(raycaster) ?? raycaster.ray.at(distance, new Vector3());
    // 控制器的目标点沿视线移到锚点的深度，缩放范围便以正在看的区域为准
    const forward = camera.getWorldDirection(new Vector3());
    const depth = this._anchor.clone().sub(camera.position).dot(forward);
    controls.target.copy(camera.position)
      .addScaledVector(forward, Math.min(controls.maxDistance, Math.max(controls.minDistance, depth)));
    this._mode = e.button === 2 || e.ctrlKey || e.metaKey || e.shiftKey ? 'rotate' : 'pan';
    this._pointer.set(e.clientX, e.clientY);
    this._turn.set(0, 0);
    this._at.copy(this._three.ndc(e));
    surface.style.cursor = this._mode === 'pan' ? 'grabbing' : 'move';
  }

  /** 只记录位移，由下一帧统一应用 */
  private _move(e: PointerEvent): void {
    if (!this._mode) return;
    if (this._mode === 'pan') {
      this._at.copy(this._three.ndc(e));
    } else {
      this._turn.x += e.clientX - this._pointer.x;
      this._turn.y += e.clientY - this._pointer.y;
      this._pointer.set(e.clientX, e.clientY);
      this._settling = this.upright > 0;
    }
    this._dirty = true;
  }

  private _end(): void {
    this._mode = null;
    this._three.surface.style.cursor = '';
  }

  private _apply(): void {
    const now = performance.now(), elapsed = Math.min(50, now - this._lastFrame);
    this._lastFrame = now;
    if (!this._anchor || (!this._dirty && !this._settling)) return;
    this._dirty = false;
    if (this._turn.x || this._turn.y) this._rotate();
    if (this._settling) {
      this.upright = Math.max(0, this.upright - elapsed / SETTLE);
      this._settling = this.upright > 0;
    }
    this._place();
  }

  /** 相机与目标点绕锚点整体转动 */
  private _rotate(): void {
    const { camera, controls, surface } = this._three, scale = ROTATE_SPEED / surface.clientHeight;
    const right = new Vector3().setFromMatrixColumn(camera.matrixWorld, 0);
    const polar = Math.acos(camera.matrixWorld.elements[9]);
    const next = Math.min(controls.maxPolarAngle, Math.max(.02, polar - this._turn.y * scale));
    const turn = new Quaternion().setFromAxisAngle(UP, -this._turn.x * scale)
      .multiply(new Quaternion().setFromAxisAngle(right, next - polar));
    for (const point of [camera.position, controls.target]) {
      point.sub(this._anchor).applyQuaternion(turn).add(this._anchor);
    }
    camera.lookAt(controls.target);
    this._turn.set(0, 0);
  }

  /** 平移镜头，使锚点落在 _at。沿 (0,1,k) 移动时锚点深度不变，画面不缩放 */
  private _place(): void {
    const { camera, controls } = this._three;
    camera.updateMatrixWorld();
    const k = this.shift, projection = camera.projectionMatrix.elements;
    const view = this._anchor.clone().applyMatrix4(camera.matrixWorldInverse);
    const depth = k * view.y - view.z;
    const dx = this._at.x * depth / projection[0] - view.x, dy = this._at.y * depth / projection[5] - view.y;
    const move = new Vector3(-dx, -dy, -k * dy).transformDirection(camera.matrixWorld).multiplyScalar(Math.hypot(dx, dy, k * dy));
    camera.position.add(move);
    controls.target.add(move);
  }
}
