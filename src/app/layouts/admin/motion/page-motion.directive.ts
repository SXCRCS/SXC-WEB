import { AfterContentInit, ContentChild, Directive, ElementRef, Injector, OnDestroy, afterNextRender, inject } from '@angular/core';
import { NavigationEnd, Router, RouterOutlet } from '@angular/router';
import { Subscription } from 'rxjs';
import { MotionService } from '@app/core/services/motion.service';
import { NavOriginService } from './nav-origin.service';

const MAX_LAYERS = 6;
const MAX_DEPTH = 4;
const STILL = '[data-page-motion="off"]';

/**
 * 切页过渡：新页内容按区块分层进入，方向与菜单上下一致。只在页面显示后附加，不参与也不延后导航；
 * 不用路由的 View Transitions，它要等浏览器截完旧页才放行，画面忙时会拖慢切页。
 * 路由 data 里写 pageMotion: false 的页面（2D/3D 监控）直接切换；
 * 页面里含 data-page-motion="off" 的区块（大图）直接显示，其余区块照常。
 */
@Directive({
  standalone: true,
  selector: '[appPageMotion]'
})
export class PageMotionDirective implements AfterContentInit, OnDestroy {

  @ContentChild(RouterOutlet) outlet: RouterOutlet;

  private _host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private _injector = inject(Injector);
  private _motion = inject(MotionService);
  private _origin = inject(NavOriginService);
  private _router = inject(Router);
  private _subscriptions = new Subscription();

  ngAfterContentInit(): void {
    this._subscriptions.add(this._router.events.subscribe(event => {
      if (event instanceof NavigationEnd) {
        afterNextRender(() => this._origin.reset(), { injector: this._injector });
      }
    }));
    this._subscriptions.add(this.outlet.activateEvents.subscribe(() => {
      if (this.outlet.activatedRouteData['pageMotion'] !== false) {
        const direction = this._origin.direction;
        afterNextRender(() => this.enter(direction), { injector: this._injector });
      }
    }));
  }

  ngOnDestroy(): void {
    this._subscriptions.unsubscribe();
  }

  private enter(direction: 1 | -1): void {
    const page = this._host.querySelector('router-outlet')?.nextElementSibling;
    if (!page) {
      return;
    }
    layersOf(page).filter(layer => !layer.matches(STILL) && !layer.querySelector(STILL)).forEach((layer, index) => this._motion.spring(layer, { y: 0, opacity: 1 }, {
      from: { y: direction * (18 + index * 10), opacity: 0 },
      delay: index * 24,
      per: { opacity: { stiffness: 620, damping: 46 } }
    }));
  }
}

/** 从页面根往里找第一个分成多块的容器，把这些块当作进入动画的层 */
function layersOf(page: Element): HTMLElement[] {
  let current = page;
  for (let depth = 0; depth < MAX_DEPTH; depth++) {
    const blocks = (Array.from(current.children) as HTMLElement[]).filter(child => child.offsetHeight > 0);
    if (blocks.length > 1) {
      return blocks.slice(0, MAX_LAYERS);
    }
    if (!blocks.length) {
      break;
    }
    current = blocks[0];
  }
  return [current as HTMLElement];
}
