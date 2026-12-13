import { ChangeDetectionStrategy, ChangeDetectorRef, Component, DestroyRef, Input, OnInit } from '@angular/core';
import { SelectionModel } from '@angular/cdk/collections';
import { NzModalRef } from 'ng-zorro-antd/modal';
import { HttpService } from '@app/core/services/http.service';
import { I18nService } from '@app/core/services/i18n.service';
import { ToastService } from '@app/core/services/toast.service';

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  standalone: false,
  selector: 'app-basic-role-menu',
  templateUrl: './menu.component.html',
  styleUrls: ['./menu.component.scss']
})
export class RoleMenuComponent implements OnInit {

  @Input()
  public data: number;

  private _loading: boolean = true;
  private _tree: any[] = [];
  private _selection: SelectionModel<number>;

  constructor(
    private _httpService: HttpService,
    private _i18nService: I18nService,
    private _toastService: ToastService,
    private _changeDetectorRef: ChangeDetectorRef,
    private _destroyRef: DestroyRef,
    private _modalRef: NzModalRef
  ) {
    this._selection = new SelectionModel<number>(true);
  }

  ngOnInit(): void {
    this.load();
  }

  private async load(): Promise<void> {
    try {
      const res: any = await this._httpService.get(`roles/${this.data}/menu`);
      const menu = Array.isArray(res?.menu?.children) ? res.menu.children : [];
      const permission: number[] = Array.isArray(res?.permission) ? res.permission : [];
      const permissionSet = new Set(permission);

      const stack = [...menu];
      while (stack.length) {
        const item = stack.pop();
        if (!item?.data) {
          continue;
        }
        item.data.media = typeof item.data.media === 'string'
          ? item.data.media.split(',').reduce((obj: any, media: string) => { return obj[media] = true, obj }, {})
          : {};
        item.key = item.data.id;
        item.title = item.data.name;
        item.expanded = true;
        if (item.children?.length) {
          item.children.forEach((child: any) => {
            child.parent = item;
            child.data.disabled = child.data.type === 'UI' && !permissionSet.has(item.data.id);
            child.key = child.data.id;
            child.title = child.data.name;
            child.expanded = true;
          });
          stack.push(...item.children);
        }
      }
      this._selection.select(...permission);
      this._tree = menu;
    }
    catch {
      this._tree = [];
      this._toastService.show(this._i18nService.translate('shared.notification.fail'));
    }
    finally {
      this._loading = false;
      if (!this._destroyRef.destroyed) {
        this._changeDetectorRef.detectChanges();
      }
    }
  }

  public get loading() {
    return this._loading;
  }

  public get tree() {
    return this._tree;
  }

  public get selection() {
    return this._selection;
  }

  public getDescendants(node: any): any[] {
    const descendants: any[] = [];
    const stack = [...(node.children || [])];
    while (stack.length) {
      const item = stack.pop();
      descendants.push(item);
      if (item.children?.length) {
        stack.push(...item.children);
      }
    }
    return descendants;
  }

  public selected = (node: any, indeterminate: boolean) => {
    if (this._tree) {
      const descendants = this.getDescendants(node).filter(item => item.data.type === 'Menu');
      let result = descendants.some(item => this._selection.isSelected(item.data.id)) || (this._selection.isSelected(node.data.id) && descendants.length === 0);
      if (indeterminate) {
        result &&= !descendants.every(item => this._selection.isSelected(item.data.id));
      }
      return result;
    }
  }

  public toggle = (node: any) => {
    this._selection.toggle(node.data.id);
    const descendants = this.getDescendants(node);
    if (descendants.length) {
      const selected = this._selection.isSelected(node.data.id);
      if (selected) {
        this._selection.select(...descendants.filter(item => item.data.type === 'Menu').map(item => item.data.id));
      }
      else {
        this._selection.deselect(...descendants.map(item => item.data.id));
      }
      descendants.forEach(item => item.data.type === 'UI' && (item.data.disabled = !selected));
    }
    if (node.data.type === 'Menu') {
      let parent = node.parent;
      while (parent) {
        if (this._selection.isSelected(parent.data.id)) {
          if (!this.selected(parent, false)) {
            this._selection.deselect(parent.data.id);
          }
        }
        else {
          if (this.selected(parent, false)) {
            this._selection.select(parent.data.id);
          }
        }
        parent = parent.parent;
      }
    }
  }

  public save = async () => {
    const res = await this._httpService.post(`roles/${this.data}/menu`, this._selection.selected).catch(e => {
      switch (e.status) {
        case 410:
          this._toastService.show(`${this._i18nService.translate(`server.${e.error.errorMessage}`)} (${e.error.errorMessage})`);
          this._modalRef.close({ success: false });
          break;
        case 422:
          this._toastService.show(e.error?.errorMessage ?
            `${this._i18nService.translate(`server.${e.error.errorMessage}`)} (${e.error.errorMessage})` :
            this._i18nService.translate('shared.notification.fail'));
          this._modalRef.close({ success: false });
          break;
        default:
          this._modalRef.close({ success: false });
          break;
      }
    }) !== undefined;
    if (res) {
      this._toastService.show(this._i18nService.translate('shared.notification.success'));
      this._modalRef.close({ success: true });
    }
  }

  public close(): void {
    this._modalRef.close();
  }
}
