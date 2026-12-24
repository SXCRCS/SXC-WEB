import { Injectable } from '@angular/core';

/** 一次菜单点击的来处：图标在屏幕上的位置，以及目标在当前项的上方还是下方 */
@Injectable({
  providedIn: 'root'
})
export class NavOriginService {

  private _icon: DOMRect;
  private _direction: 1 | -1 = 1;

  public depart(icon: DOMRect | undefined, direction: 1 | -1): void {
    this._icon = icon;
    this._direction = direction;
  }

  public get direction(): 1 | -1 {
    return this._direction;
  }

  /** 取走图标起点；不是从菜单进来的（链接、后退）没有起点 */
  public takeIcon(): DOMRect | undefined {
    const icon = this._icon;
    this._icon = undefined;
    return icon;
  }

  /** 导航结束后复位，避免后退或页内链接沿用上一次点击的方向 */
  public reset(): void {
    this._icon = undefined;
    this._direction = 1;
  }
}
