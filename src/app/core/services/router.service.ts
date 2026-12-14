import { Injectable, inject } from '@angular/core';
import { Router, NavigationEnd, UrlHandlingStrategy, UrlTree } from '@angular/router';
import { DynamicReuseStrategy } from '@app/core/strategies/dynamic.strategy';

export interface RouterItem {
  id: number;
  parent: number;
  header: string;
  icon?: string;
  url?: string;
  media?: { [key: string]: boolean };
  children?: RouterItem[];
  level?: number;
  focus?: boolean;
  active?: boolean;
  height?: number;
}

@Injectable({
  providedIn: 'root'
})
export class RouterService {

  private _root: RouterItem[] = [];
  private _items: { [key: number]: RouterItem; } = {};
  private _path: { [key: string]: number[]; } = {};
  private _active: number[] = [];
  private _permission: { [key: string]: boolean; };
  private _urlHandlingStrategy = inject(UrlHandlingStrategy);

  constructor(
    private _router: Router
  ) {
    _router.events.subscribe(result => {
      if (result instanceof NavigationEnd) {
        this._active.forEach(i => this._items[i].active = false);
        this._active.length = 0;
        this._path[result.url]?.forEach(i => {
          this._items[i].active = true;
          this._active.push(i);
        });
      }
    });
  }

  public get current() {
    return {
      navigation: this._router.getCurrentNavigation(),
      permission: this._permission
    }
  }

  public init(items: RouterItem[]): RouterItem[] {
    items.forEach(item => {
      this._items[item.id] = item;
      if (!item.parent) {
        this._root.push(item);
      }
    });
    const tree = [];
    const path = (url: string, item: RouterItem) => {
      this._path[url].unshift(item.id);
      if (this._items[item.parent]) {
        path(url, this._items[item.parent]);
      }
    };
    items.forEach(item => {
      if (item.parent == 0) {
        tree.push(item);
      }
      else {
        const parent = this._items[item.parent];
        if (parent) {
          if (!parent.children) {
            parent.children = [];
          }
          parent.children.push(item);
        }
      }
      if (item.url) {
        this._path[item.url] = [];
        path(item.url, item);
      }
    });
    const level = (items: RouterItem[], value: number) => {
      items?.forEach(item => {
        item.level = value;
        if (item.children) {
          level(item.children, value + 1);
        }
      });
    };
    level(tree, 0);
    const height = (ancestor: RouterItem, descendant: RouterItem) => {
      descendant.children?.forEach(child => {
        ancestor.height += 48;
        height(ancestor, child);
      });
    };
    items.forEach(item => {
      item.height = 0;
      height(item, item);
    });
    this._path[this._router.url]?.forEach(i => {
      this._items[i].active = true;
      this._active.push(i);
    });
    return tree;
  }

  public focus(item: RouterItem): void {
    if (item.focus) {
      item.focus = false;
      item.children.forEach(child => child.focus = false);
    }
    else {
      const children = (item: RouterItem[]) => {
        item.forEach(child => {
          child.focus = false;
          if (child.children) {
            children(child.children);
          }
        });
      };
      children(this._items[item.parent] ? this._items[item.parent].children : this._root);
      item.focus = true;
    }
  }

  // 仅用于按需显示与预读本人已有菜单；实际访问仍经过原路由守卫和后端 ACL。
  public hasMenu(url: string): boolean {
    return !!this._path[url]?.length;
  }

  public permit(...items: string[]): void {
    this._permission = items.reduce((obj: any, item: any) => { return obj[item] = true, obj }, {});
  }

  public navigate(url: string | any[], params?: { [key: string]: any }): Promise<boolean> {
    return this._router.navigate(
      typeof url == 'string' ? [url] : url,
      params ? { queryParams: params } : undefined
    );
  }

  public reuse(url: string | any[], value: boolean): Promise<void> {
    if (this._router.getCurrentNavigation()) {
      return new Promise(resolve => setTimeout(() => this.reuse(url, value).then(resolve)));
    }
    else {
      let urlTree = this._router.createUrlTree(typeof url == 'string' ? [url] : url);
      // 与 Router.navigateByUrl() 内部一致：urlHandlingStrategy.merge(urlTree, rawUrlTree)。
      // UrlHandlingStrategy 为公开的根级单例，注入得到的就是 Router 内部使用的同一实例。
      // Router 没有公开 rawUrlTree 的 API：Angular 22 中它是 Router 上的 private getter
      // （转发 StateManager.getRawUrlTree()），运行时仍存在，这里继续读取；万一缺失则退回当前 url。
      const rawUrlTree: UrlTree = (this._router as unknown as { rawUrlTree?: UrlTree }).rawUrlTree
        ?? this._router.parseUrl(this._router.url);
      urlTree = this._urlHandlingStrategy.merge(urlTree, rawUrlTree);
      const strategy = this._router.routeReuseStrategy as DynamicReuseStrategy;
      if (value) {
        strategy.addUrl(urlTree.toString());
      }
      else {
        strategy.removeUrl(urlTree.toString());
      }
      return Promise.resolve();
    }
  }
}
