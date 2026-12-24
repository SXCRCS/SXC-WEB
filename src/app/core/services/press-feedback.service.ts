import { DOCUMENT, Injectable, NgZone, inject } from '@angular/core';
import { MotionService } from './motion.service';

const PRESSABLE = 'button, a.ant-btn, .ant-menu-item, .ant-menu-submenu-title, .ant-radio-button-wrapper, .ant-segmented-item';
/** 按下时宽度约缩 5px：小按钮看得出，整行宽的按钮也不会缩得夸张 */
const SHRINK_PX = 5;
const RELEASE_EASING = 'linear(0, .32 12%, .78 26%, 1.04 40%, 1.09 50%, 1.05 62%, .99 78%, 1)';

/**
 * 全站统一的按压回弹。挂在 document 上，弹窗和下拉里的按钮同样生效，页面不用各自写 :active 缩放。
 * 用独立的 scale 属性，不覆盖按钮自己的 transform；用 WAAPI，不受按钮自身 transition 影响。
 */
@Injectable({
  providedIn: 'root'
})
export class PressFeedbackService {

  private _document = inject(DOCUMENT);
  private _motion = inject(MotionService);
  private _pressed: { element: HTMLElement, animation: Animation };

  constructor() {
    inject(NgZone).runOutsideAngular(() => {
      this._document.addEventListener('pointerdown', this.press, { capture: true, passive: true });
      ['pointerup', 'pointercancel', 'dragstart'].forEach(name =>
        this._document.addEventListener(name, this.release, { capture: true, passive: true }));
    });
  }

  private press = (event: PointerEvent): void => {
    const element = (event.target as Element).closest?.<HTMLElement>(PRESSABLE);
    if (event.button !== 0 || !element || element.matches(':disabled, .ant-menu-item-disabled') || this._motion.reduced) {
      return;
    }
    this.release();
    const scale = 1 - Math.min(.08, SHRINK_PX / element.offsetWidth);
    const animation = element.animate([{ scale: getComputedStyle(element).scale }, { scale }],
      { duration: 90, easing: 'ease-out', fill: 'forwards' });
    this._pressed = { element, animation };
  };

  private release = (): void => {
    if (!this._pressed) {
      return;
    }
    const { element, animation } = this._pressed;
    this._pressed = null;
    // 点得很快时按下还没走完，从当前大小弹回，不会跳一下
    const scale = getComputedStyle(element).scale;
    animation.cancel();
    element.animate([{ scale }, { scale: 1 }], { duration: 340, easing: RELEASE_EASING });
  };
}
