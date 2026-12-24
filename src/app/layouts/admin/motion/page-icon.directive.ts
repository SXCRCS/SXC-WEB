import { Directive, ElementRef, Injector, Input, OnChanges, SimpleChanges, afterNextRender, inject } from '@angular/core';
import { MotionService } from '@app/core/services/motion.service';
import { NavOriginService } from './nav-origin.service';

/** 顶栏页面图标：换页时从刚点的菜单图标飞过来；不是从菜单进来的只轻轻弹出 */
@Directive({
  standalone: true,
  selector: '[appPageIcon]'
})
export class PageIconDirective implements OnChanges {

  @Input({ alias: 'appPageIcon' }) url: string;

  private _element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private _injector = inject(Injector);
  private _motion = inject(MotionService);
  private _origin = inject(NavOriginService);

  ngOnChanges(changes: SimpleChanges): void {
    const first = changes['url'].firstChange;
    afterNextRender(() => this.arrive(first), { injector: this._injector });
  }

  private arrive(first: boolean): void {
    const from = this._origin.takeIcon();
    if (!from) {
      if (first) {
        return;
      }
      this._motion.spring(this._element, { scale: 1, opacity: 1 }, { from: { scale: .6, opacity: 0 } });
      return;
    }
    // 上一次飞行可能还没停，先停下再量落点
    this._motion.stop(this._element);
    const to = this._element.getBoundingClientRect();
    this._motion.spring(this._element, { x: 0, y: 0, scale: 1 }, {
      from: {
        x: from.x + from.width / 2 - to.x - to.width / 2,
        y: from.y + from.height / 2 - to.y - to.height / 2,
        scale: from.width / to.width
      },
      stiffness: 210,
      damping: 25
    });
  }
}
