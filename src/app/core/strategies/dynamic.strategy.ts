import { ActivatedRouteSnapshot, DetachedRouteHandle, RouteReuseStrategy, createUrlTreeFromSnapshot, destroyDetachedRouteHandle } from '@angular/router';

export class DynamicReuseStrategy implements RouteReuseStrategy {

  private _url: { [key: string]: boolean };
  private _cache: { [key: string]: DetachedRouteHandle };

  constructor() {
    this._url = {};
    this._cache = {};
  }

  addUrl(url: string): void {
    this._url[url] = true;
  }

  removeUrl(url: string): void {
    delete this._url[url];
  }

  key(route: ActivatedRouteSnapshot): { url: string, type: string } {
    return {
      url: this.url(route),
      type: (route.routeConfig.loadChildren || route.routeConfig.component)['name']
    };
  }

  /**
   * 取 route 所在 RouterStateSnapshot 的完整 url（原写法为私有字段 route['_routerState'].url）。
   * Angular 22 的 Recognizer.recognize() 正是这样生成 RouterStateSnapshot.url 的：
   *   tree = createUrlTreeFromSnapshot(rootSnapshot, [], urlTree.queryParams, urlTree.fragment);
   *   tree.queryParams = urlTree.queryParams;
   *   routeState.url = urlSerializer.serialize(tree);
   * 这里用公开 API 以同样方式重建，结果与 _routerState.url 一致（应用未自定义 UrlSerializer，
   * UrlTree.toString() 即 DefaultUrlSerializer.serialize()）。
   */
  private url(route: ActivatedRouteSnapshot): string {
    const root = route.root;
    const tree = createUrlTreeFromSnapshot(root, [], root.queryParams, root.fragment);
    tree.queryParams = root.queryParams;
    return tree.toString();
  }

  shouldDetach(route: ActivatedRouteSnapshot): boolean {
    return !!route.component;
  }

  store(route: ActivatedRouteSnapshot, handle: DetachedRouteHandle): void {
    // 路由器传入的 handle 要么为 null（retrieve 之后的清理调用），要么一定带有 componentRef，
    // 因此用 handle 是否存在代替原来对内部字段 handle['componentRef'] 的判断。
    if (handle) {
      const key = this.key(route);
      delete this._cache[`${key.url}&${key.type}`];
      if (this._url[key.url]) {
        this._cache[`${key.url}&${key.type}`] = handle;
      }
      else {
        // 公开 API（@publicApi 22.2）：销毁 handle 内的 componentRef，并一并销毁该路由的局部注入器
        destroyDetachedRouteHandle(handle);
      }
    }
  }

  shouldAttach(route: ActivatedRouteSnapshot): boolean {
    const key = this.key(route);
    return !!this._cache[`${key.url}&${key.type}`];
  }

  retrieve(route: ActivatedRouteSnapshot): DetachedRouteHandle {
    const key = this.key(route);
    if (!this._url[key.url]) {
      delete this._cache[`${key.url}&${key.type}`];
    }
    return this._cache[`${key.url}&${key.type}`];
  }

  shouldReuseRoute(future: ActivatedRouteSnapshot, curr: ActivatedRouteSnapshot): boolean {
    return future.routeConfig === curr.routeConfig;
  }
}
