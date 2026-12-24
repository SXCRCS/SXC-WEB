import { ChangeDetectionStrategy, ChangeDetectorRef, Component, DestroyRef, inject, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { NzButtonModule } from 'ng-zorro-antd/button';
import { NzCheckboxModule } from 'ng-zorro-antd/checkbox';
import { NzIconModule } from 'ng-zorro-antd/icon';
import { NzInputModule } from 'ng-zorro-antd/input';
import { NzModalModule } from 'ng-zorro-antd/modal';
import { NzTooltipModule } from 'ng-zorro-antd/tooltip';
import { ActionButtonComponent, ActionResult } from '@app/shared/components/action-button/action-button.component';
import { RollNumberComponent } from '@app/shared/components/roll-number/roll-number.component';
import { DialogService } from '@app/core/services/dialog.service';
import { HttpService } from '@app/core/services/http.service';
import { I18nService } from '@app/core/services/i18n.service';
import { ToastService } from '@app/core/services/toast.service';
import {
  buildPermTree,
  extractServerError,
  isNodeChecked,
  isNodeIndeterminate,
  PermTreeNode,
  RawMenuNode,
  RoleItem,
  setsEqual,
  syncUiDisabledStates,
  textInitial,
  togglePermNode,
  UserItem
} from '../basic-ui.util';

interface FlatTreeRow {
  node: PermTreeNode;
  checked: boolean;
  indeterminate: boolean;
}

@Component({
  selector: 'app-basic-role',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslatePipe, NzButtonModule, NzCheckboxModule, NzIconModule, NzInputModule, NzModalModule, NzTooltipModule, ActionButtonComponent, RollNumberComponent],
  templateUrl: './role.component.html',
  styleUrls: ['./role.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class RoleComponent implements OnInit {
  private readonly http = inject(HttpService);
  private readonly dialog = inject(DialogService);
  private readonly toast = inject(ToastService);
  private readonly i18n = inject(I18nService);
  private readonly router = inject(Router);
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly destroyRef = inject(DestroyRef);

  readonly key = 'routes.basic.role.';

  roles: RoleItem[] = [];
  filteredRoles: RoleItem[] = [];
  roleKeyword = '';
  loadingRoles = false;
  rolesError = '';

  allUsers: UserItem[] = [];
  usersLoaded = false;
  usersByRole = new Map<number, UserItem[]>();

  selectedRoleIds = new Set<number>();
  activeRole: RoleItem | null = null;

  permRoots: PermTreeNode[] = [];
  permNodeMap = new Map<number, PermTreeNode>();
  allPermIds: number[] = [];
  selectedPermIds = new Set<number>();
  initialPermIds = new Set<number>();
  permKeyword = '';
  permLoading = false;
  permError = '';
  permSaving = false;
  flatPermRows: FlatTreeRow[] = [];

  modalOpen = false;
  editingRole: RoleItem | null = null;
  formName = '';
  formRemark = '';
  formError = '';
  formSaving = false;

  private permReqSeq = 0;

  ngOnInit(): void {
    void this.loadAll();
  }

  get dirty(): boolean {
    return !setsEqual(this.selectedPermIds, this.initialPermIds);
  }

  get activeMembers(): UserItem[] {
    if (!this.activeRole) return [];
    return this.usersByRole.get(this.activeRole.id) ?? [];
  }

  get activeMembersPreview(): UserItem[] {
    return this.activeMembers.slice(0, 8);
  }

  get allRolesSelected(): boolean {
    return this.filteredRoles.length > 0 && this.filteredRoles.every(r => this.selectedRoleIds.has(r.id));
  }

  get someRolesSelected(): boolean {
    return this.filteredRoles.some(r => this.selectedRoleIds.has(r.id)) && !this.allRolesSelected;
  }

  async loadAll(): Promise<ActionResult> {
    const [result] = await Promise.all([this.loadRoles(), this.loadUsers()]);
    return result;
  }

  async loadRoles(preferredRoleId?: number): Promise<ActionResult> {
    this.loadingRoles = true;
    this.rolesError = '';
    this.mark();
    try {
      const res: any = await this.http.get('roles?sort=&offset=0&limit=500');
      const items: RoleItem[] = Array.isArray(res?.items) ? res.items : [];
      this.roles = items;
      const validIds = new Set(items.map(r => r.id));
      for (const id of [...this.selectedRoleIds]) {
        if (!validIds.has(id)) this.selectedRoleIds.delete(id);
      }
      this.applyRoleFilter();

      const targetId = preferredRoleId ?? this.activeRole?.id;
      const nextActive = (targetId ? items.find(r => r.id === targetId) : undefined) ?? items[0] ?? null;
      const changed = nextActive?.id !== this.activeRole?.id;
      this.activeRole = nextActive;
      if (nextActive && (changed || !this.permRoots.length)) {
        void this.loadPermissions(nextActive.id);
      } else if (!nextActive) {
        this.clearPermState();
      }
      return 'done';
    } catch {
      this.rolesError = 'shared.notification.listReadFailed';
      return 'failed';
    } finally {
      this.loadingRoles = false;
      this.mark();
    }
  }

  private async loadUsers(): Promise<void> {
    try {
      const res: any = await this.http.get('users?sort=&offset=0&limit=1000');
      const items: UserItem[] = Array.isArray(res?.items) ? res.items : [];
      this.allUsers = items;
      this.usersLoaded = true;
      const map = new Map<number, UserItem[]>();
      for (const u of items) {
        for (const r of u.role ?? []) {
          let list = map.get(r.id);
          if (!list) {
            list = [];
            map.set(r.id, list);
          }
          list.push(u);
        }
      }
      this.usersByRole = map;
    } catch {
      // 用户统计作为增强信息，失败不阻塞角色管理主流程
      this.usersLoaded = false;
    } finally {
      this.mark();
    }
  }

  applyRoleFilter(): void {
    const kw = this.roleKeyword.trim().toLowerCase();
    this.filteredRoles = kw
      ? this.roles.filter(r =>
          r.name.toLowerCase().includes(kw) || (r.remark ?? '').toLowerCase().includes(kw)
        )
      : [...this.roles];
  }

  memberCount(roleId: number): number {
    return this.usersByRole.get(roleId)?.length ?? 0;
  }

  toggleRoleCheck(roleId: number): void {
    if (this.selectedRoleIds.has(roleId)) this.selectedRoleIds.delete(roleId);
    else this.selectedRoleIds.add(roleId);
  }

  toggleAllRoleChecks(): void {
    if (this.allRolesSelected) {
      for (const r of this.filteredRoles) this.selectedRoleIds.delete(r.id);
    } else {
      for (const r of this.filteredRoles) this.selectedRoleIds.add(r.id);
    }
  }

  async selectRole(role: RoleItem): Promise<void> {
    if (this.activeRole?.id === role.id) return;
    if (this.dirty) {
      const ok = await this.dialog.confirm(this.i18n.translate(this.key + 'unsavedConfirm'));
      if (!ok) return;
    }
    this.activeRole = role;
    void this.loadPermissions(role.id);
  }

  async loadPermissions(roleId: number): Promise<void> {
    const seq = ++this.permReqSeq;
    this.permLoading = true;
    this.permError = '';
    this.mark();
    try {
      const res: any = await this.http.get(`roles/${roleId}/menu`);
      if (seq !== this.permReqSeq) return;
      const rawChildren: RawMenuNode[] = Array.isArray(res?.menu?.children) ? res.menu.children : [];
      const permIds: number[] = Array.isArray(res?.permission) ? res.permission : [];
      this.selectedPermIds = new Set(permIds);
      this.initialPermIds = new Set(permIds);
      const built = buildPermTree(rawChildren, this.selectedPermIds);
      this.permRoots = built.roots;
      this.permNodeMap = built.nodeMap;
      this.allPermIds = built.allIds;
      this.rebuildFlatPermRows();
    } catch {
      if (seq !== this.permReqSeq) return;
      this.clearPermState();
      this.permError = 'shared.notification.fail';
    } finally {
      if (seq === this.permReqSeq) {
        this.permLoading = false;
        this.mark();
      }
    }
  }

  private clearPermState(): void {
    this.permRoots = [];
    this.permNodeMap = new Map();
    this.allPermIds = [];
    this.selectedPermIds = new Set();
    this.initialPermIds = new Set();
    this.flatPermRows = [];
  }

  rebuildFlatPermRows(): void {
    const kw = this.permKeyword.trim().toLowerCase();
    const out: FlatTreeRow[] = [];

    const matchesSelf = (n: PermTreeNode): boolean => {
      if (!kw) return true;
      const label = this.i18n.translate(n.name).toLowerCase();
      return label.includes(kw) || n.name.toLowerCase().includes(kw);
    };

    const hasMatchingDescendant = (n: PermTreeNode): boolean => {
      if (matchesSelf(n)) return true;
      return n.children.some(hasMatchingDescendant);
    };

    const walk = (node: PermTreeNode) => {
      if (node.type === 'UI') return;
      if (kw && !hasMatchingDescendant(node)) return;
      out.push({
        node,
        checked: isNodeChecked(node, this.selectedPermIds),
        indeterminate: isNodeIndeterminate(node, this.selectedPermIds)
      });
      if (node.expanded || kw) {
        for (const child of node.menuChildren) {
          walk(child);
        }
      }
    };

    for (const root of this.permRoots) walk(root);
    this.flatPermRows = out;
  }

  toggleExpandNode(node: PermTreeNode): void {
    node.expanded = !node.expanded;
    this.rebuildFlatPermRows();
  }

  setAllExpanded(expanded: boolean): void {
    for (const node of this.permNodeMap.values()) {
      if (node.type === 'Menu') node.expanded = expanded;
    }
    this.rebuildFlatPermRows();
  }

  toggleNode(node: PermTreeNode): void {
    togglePermNode(node, this.selectedPermIds, this.permNodeMap);
    this.rebuildFlatPermRows();
  }

  selectAllMenus(): void {
    for (const node of this.permNodeMap.values()) {
      if (node.type === 'Menu') this.selectedPermIds.add(node.id);
    }
    syncUiDisabledStates(this.permRoots, this.selectedPermIds);
    this.rebuildFlatPermRows();
  }

  clearAllPerms(): void {
    this.selectedPermIds.clear();
    syncUiDisabledStates(this.permRoots, this.selectedPermIds);
    this.rebuildFlatPermRows();
  }

  revertPerms(): void {
    this.selectedPermIds = new Set(this.initialPermIds);
    syncUiDisabledStates(this.permRoots, this.selectedPermIds);
    this.rebuildFlatPermRows();
  }

  async savePermissions(): Promise<ActionResult> {
    if (!this.activeRole || this.permSaving) return 'cancelled';
    // 保存期间还能继续勾选或切换角色，只把提交出去的这一份记为已保存
    const roleId = this.activeRole.id;
    const saved = new Set(this.selectedPermIds);
    this.permSaving = true;
    this.mark();
    try {
      await this.http.post(`roles/${roleId}/menu`, [...saved] as any);
      if (this.activeRole?.id === roleId) this.initialPermIds = saved;
      this.toast.success(this.i18n.translate('shared.notification.success'));
      return 'done';
    } catch (e: any) {
      const info = extractServerError(e, k => this.i18n.translate(k));
      this.toast.fail(info.message);
      await this.loadRoles();
      return 'failed';
    } finally {
      this.permSaving = false;
      this.mark();
    }
  }

  openCreate(): void {
    this.editingRole = null;
    this.formName = '';
    this.formRemark = '';
    this.formError = '';
    this.modalOpen = true;
  }

  openEdit(role: RoleItem, event?: Event): void {
    event?.stopPropagation();
    this.editingRole = role;
    this.formName = role.name;
    this.formRemark = role.remark ?? '';
    this.formError = '';
    this.modalOpen = true;
  }

  closeModal(): void {
    this.modalOpen = false;
    this.editingRole = null;
    this.formError = '';
  }

  async submitRole(): Promise<ActionResult> {
    // 回车和按钮走同一入口
    if (this.formSaving) return 'cancelled';
    const name = this.formName.trim();
    if (!name) {
      this.formError = this.i18n.translate(this.key + 'nameRequired');
      return 'cancelled';
    }
    this.formSaving = true;
    this.formError = '';
    this.mark();
    try {
      if (this.editingRole) {
        await this.http.put(`roles/${this.editingRole.id}`, {
          ...this.editingRole,
          name,
          remark: this.formRemark.trim()
        });
        this.toast.success(this.i18n.translate('shared.notification.success'));
        const editedId = this.editingRole.id;
        this.closeModal();
        await this.loadRoles(editedId);
      } else {
        const created: any = await this.http.post('roles', {
          name,
          remark: this.formRemark.trim()
        });
        this.toast.success(this.i18n.translate('shared.notification.success'));
        this.closeModal();
        await this.loadRoles(created?.id);
      }
      return 'done';
    } catch (e: any) {
      const info = extractServerError(e, k => this.i18n.translate(k));
      this.toast.fail(info.message);
      if (info.keepOpen) {
        this.formError = info.message;
      } else {
        this.closeModal();
        await this.loadRoles();
      }
      return 'failed';
    } finally {
      this.formSaving = false;
      this.mark();
    }
  }

  deleteSelectedRoles(): Promise<ActionResult> {
    return this.deleteRoles([...this.selectedRoleIds]);
  }

  async deleteRoles(ids: number[]): Promise<ActionResult> {
    if (!ids.length) return 'cancelled';
    try {
      await this.http.post('roles/batch', { method: 'delete', data: ids });
      this.toast.success(this.i18n.translate('shared.notification.success'));
      for (const id of ids) this.selectedRoleIds.delete(id);
      await this.loadAll();
      return 'done';
    } catch (e: any) {
      const info = extractServerError(e, k => this.i18n.translate(k));
      this.toast.fail(info.message);
      return 'failed';
    }
  }

  goToUsers(roleId?: number): void {
    void this.router.navigate(['/basic/user'], {
      queryParams: roleId ? { role: roleId } : undefined
    });
  }

  initial(name: string): string {
    return textInitial(name);
  }

  private mark(): void {
    if (!this.destroyRef.destroyed) {
      this.cdr.markForCheck();
    }
  }
}
