import { ActivatedRouteSnapshot, DetachedRouteHandle, Route, RouteReuseStrategy, destroyDetachedRouteHandle } from '@angular/router';

/**
 * 路由 data 里写 keepAlive: true 的页面离开后不销毁，回来时原样挂回；其余页面离开即销毁。
 * 每个路由只留一份，带参数的路由不要开启。页面用 onPageParked 在离开期间停掉渲染和轮询。
 */
export class DynamicReuseStrategy implements RouteReuseStrategy {

  private _parked = new Map<Route, { route: ActivatedRouteSnapshot, handle: DetachedRouteHandle }>();

  /** 所有页面都先交给 store：上级页面（登出时的主框架）离开时，才有机会清掉留在它下面的页面 */
  shouldDetach(route: ActivatedRouteSnapshot): boolean {
    return !!route.component;
  }

  /** 路由器取回页面后会以 null 再调用一次，表示不再由这里保管 */
  store(route: ActivatedRouteSnapshot, handle: DetachedRouteHandle | null): void {
    if (!handle) {
      this._parked.delete(route.routeConfig);
    }
    else if (route.data['keepAlive']) {
      this._parked.set(route.routeConfig, { route, handle });
    }
    else {
      this.discardBelow(route.routeConfig);
      destroyDetachedRouteHandle(handle);
    }
  }

  shouldAttach(route: ActivatedRouteSnapshot): boolean {
    return this._parked.has(route.routeConfig);
  }

  retrieve(route: ActivatedRouteSnapshot): DetachedRouteHandle | null {
    return this._parked.get(route.routeConfig)?.handle ?? null;
  }

  shouldReuseRoute(future: ActivatedRouteSnapshot, curr: ActivatedRouteSnapshot): boolean {
    return future.routeConfig === curr.routeConfig;
  }

  private discardBelow(parent: Route): void {
    this._parked.forEach(({ route, handle }, config) => {
      if (route.pathFromRoot.some(item => item.routeConfig === parent)) {
        this._parked.delete(config);
        destroyDetachedRouteHandle(handle);
      }
    });
  }
}
