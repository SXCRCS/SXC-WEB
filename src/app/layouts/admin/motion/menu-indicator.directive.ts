import { AfterViewInit, Directive, ElementRef, NgZone, OnDestroy, inject } from '@angular/core';
import { NavigationCancel, NavigationEnd, NavigationError, NavigationSkipped, Router } from '@angular/router';
import { Subscription } from 'rxjs';
import { MotionService } from '@app/core/services/motion.service';
import { NavOriginService } from './nav-origin.service';

const LEAD = { stiffness: 480, damping: 38 };
const TRAIL = { stiffness: 260, damping: 29 };
/** 拉长的上限（以菜单项高度计），跨得再远也不会糊成一大块 */
const MAX_STRETCH = 1.9;

/**
 * 菜单选中滑块：点下立刻滑向目标，前沿快、后沿慢，移动时被拉长。
 * 选中项以菜单自身的 class 为准，这里只负责跟过去。
 */
@Directive({
  standalone: true,
  selector: '[appMenuIndicator]'
})
export class MenuIndicatorDirective implements AfterViewInit, OnDestroy {

  private _host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private _zone = inject(NgZone);
  private _motion = inject(MotionService);
  private _origin = inject(NavOriginService);
  private _router = inject(Router);

  private _indicator: HTMLElement;
  private _observer: MutationObserver;
  private _navigation: Subscription;
  /** 已点下、导航尚未结束的菜单项 */
  private _pending: HTMLElement;
  private _current: HTMLElement;
  private _top: number;

  ngAfterViewInit(): void {
    this._indicator = document.createElement('span');
    this._indicator.className = 'menu-indicator';
    this._host.append(this._indicator);
    this._zone.runOutsideAngular(() => {
      this._host.addEventListener('click', this.click, true);
      this._observer = new MutationObserver(() => this.follow());
      this._observer.observe(this._host, { subtree: true, childList: true, attributeFilter: ['class'] });
    });
    this._navigation = this._router.events.subscribe(event => {
      if (event instanceof NavigationEnd || event instanceof NavigationCancel
        || event instanceof NavigationError || event instanceof NavigationSkipped) {
        this._pending = undefined;
      }
    });
    this.follow();
  }

  ngOnDestroy(): void {
    this._host.removeEventListener('click', this.click, true);
    this._observer.disconnect();
    this._navigation.unsubscribe();
  }

  private click = (event: MouseEvent): void => {
    const item = (event.target as Element).closest<HTMLElement>('.ant-menu-item');
    if (!item || item === this._current) {
      return;
    }
    const direction = this._current && this.topOf(item) < this.topOf(this._current) ? -1 : 1;
    this._origin.depart(item.querySelector('.menu-ico-badge')?.getBoundingClientRect(), direction);
    this._pending = item;
    this.follow();
  };

  private follow(): void {
    const item = this._pending ?? this._host.querySelector<HTMLElement>('.ant-menu-item-selected');
    this._indicator.hidden = !item;
    if (!item) {
      this._current = undefined;
      return;
    }
    const top = this.topOf(item);
    if (item === this._current && top === this._top) {
      return;
    }
    // 同一项位置变了（侧栏折叠、子菜单展开）或首次出现时直接就位，只有换项才滑动
    const jump = !this._current || item === this._current;
    const height = item.offsetHeight;
    const previous = this._top;
    this._current = item;
    this._top = top;
    this._indicator.style.height = `${height}px`;
    this._indicator.style.transform = `translateY(${top}px)`;
    if (jump) {
      this._motion.stop(this._indicator);
      return;
    }
    this._motion.slide(this._indicator, { start: previous, size: height }, { start: top, size: height },
      { axis: 'y', lead: LEAD, trail: TRAIL, maxStretch: MAX_STRETCH });
  }

  private topOf(item: HTMLElement): number {
    return Math.round(item.getBoundingClientRect().top - this._host.getBoundingClientRect().top + this._host.scrollTop);
  }
}
