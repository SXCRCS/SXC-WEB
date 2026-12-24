import { ChangeDetectionStrategy, ChangeDetectorRef, Component, DestroyRef, inject, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslatePipe } from '@ngx-translate/core';
import { NzButtonModule } from 'ng-zorro-antd/button';
import { NzCheckboxModule } from 'ng-zorro-antd/checkbox';
import { NzIconModule } from 'ng-zorro-antd/icon';
import { NzInputModule } from 'ng-zorro-antd/input';
import { NzModalModule } from 'ng-zorro-antd/modal';
import { NzPaginationModule } from 'ng-zorro-antd/pagination';
import { NzSelectModule } from 'ng-zorro-antd/select';
import { NzTooltipModule } from 'ng-zorro-antd/tooltip';
import { ActionButtonComponent, ActionResult } from '@app/shared/components/action-button/action-button.component';
import { RollNumberComponent } from '@app/shared/components/roll-number/roll-number.component';
import { SegmentComponent, SegmentItemDirective } from '@app/shared/components/segment/segment.component';
import { DialogService } from '@app/core/services/dialog.service';
import { ExportService } from '@app/core/services/export.service';
import { HttpService } from '@app/core/services/http.service';
import { I18nService } from '@app/core/services/i18n.service';
import { ToastService } from '@app/core/services/toast.service';
import {
  buildQueryString,
  extractServerError,
  RoleItem,
  roleToneById,
  textInitial,
  UserItem
} from '../basic-ui.util';

interface FilterChip {
  id: 'name' | 'account' | 'role';
  label: string;
}

@Component({
  selector: 'app-basic-user',
  standalone: true,
  imports: [
    CommonModule, FormsModule, TranslatePipe, NzButtonModule, NzCheckboxModule, NzIconModule, NzInputModule, NzModalModule, NzPaginationModule,
    NzSelectModule, NzTooltipModule, ActionButtonComponent, RollNumberComponent, SegmentComponent, SegmentItemDirective
  ],
  templateUrl: './user.component.html',
  styleUrls: ['./user.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class UserComponent implements OnInit {
  private readonly http = inject(HttpService);
  private readonly dialog = inject(DialogService);
  private readonly toast = inject(ToastService);
  private readonly i18n = inject(I18nService);
  private readonly exporter = inject(ExportService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly destroyRef = inject(DestroyRef);

  readonly key = 'routes.basic.user.';
  readonly pageSizes = [10, 20, 30, 50, 100];
  private readonly exportLimit = 5000;

  roles: RoleItem[] = [];
  rows: UserItem[] = [];
  total = 0;

  filterName = '';
  filterAccount = '';
  filterRoleId = '';

  sortField: 'name' | 'account' | '' = '';
  sortDir: 'asc' | 'desc' = 'asc';

  pageSize = 30;
  page = 1;
  loading = false;
  exporting = false;
  error = '';

  selectedIds = new Set<number>();

  modalOpen = false;
  editingUser: UserItem | null = null;
  formName = '';
  formAccount = '';
  formRoleIds = new Set<number>();
  formError = '';
  formSaving = false;

  private reqSeq = 0;

  ngOnInit(): void {
    void this.loadRoles();
    this.route.queryParamMap
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(params => {
        const roleParam = params.get('role') ?? '';
        if (roleParam !== this.filterRoleId) {
          this.filterRoleId = roleParam;
          this.page = 1;
        }
        void this.loadUsers(this.page);
      });
  }

  get pages(): number {
    return Math.max(1, Math.ceil(this.total / this.pageSize));
  }

  get assignedOnPage(): number {
    return this.rows.filter(u => (u.role?.length ?? 0) > 0).length;
  }

  get allSelected(): boolean {
    return this.rows.length > 0 && this.rows.every(u => this.selectedIds.has(u.id));
  }

  get someSelected(): boolean {
    return this.rows.some(u => this.selectedIds.has(u.id)) && !this.allSelected;
  }

  get activeChips(): FilterChip[] {
    const t = (k: string) => this.i18n.translate(this.key + k);
    const chips: FilterChip[] = [];
    if (this.filterName.trim()) chips.push({ id: 'name', label: `${t('name')}: ${this.filterName.trim()}` });
    if (this.filterAccount.trim()) chips.push({ id: 'account', label: `${t('account')}: ${this.filterAccount.trim()}` });
    if (this.filterRoleId) {
      const r = this.roles.find(x => String(x.id) === this.filterRoleId);
      chips.push({ id: 'role', label: `${t('role')}: ${r ? r.name : this.filterRoleId}` });
    }
    return chips;
  }

  private async loadRoles(): Promise<void> {
    try {
      const res: any = await this.http.get('roles');
      this.roles = Array.isArray(res?.items) ? res.items : [];
    } catch {
      this.roles = [];
    } finally {
      this.mark();
    }
  }

  private buildListQuery(offset: number, limit: number): string {
    const sort = this.sortField ? (this.sortDir === 'desc' ? `~${this.sortField}` : this.sortField) : '';
    const qs = buildQueryString({
      name: this.filterName.trim() || undefined,
      account: this.filterAccount.trim() || undefined,
      role: this.filterRoleId || undefined,
      sort,
      offset,
      limit
    });
    return qs ? `users?${qs}` : `users?sort=&offset=${offset}&limit=${limit}`;
  }

  async loadAll(): Promise<ActionResult> {
    const [, result] = await Promise.all([this.loadRoles(), this.loadUsers(this.page)]);
    return result;
  }

  async loadUsers(targetPage = 1): Promise<ActionResult> {
    const seq = ++this.reqSeq;
    this.page = Math.max(1, targetPage);
    this.loading = true;
    this.error = '';
    this.mark();
    try {
      const offset = (this.page - 1) * this.pageSize;
      const res: any = await this.http.get(this.buildListQuery(offset, this.pageSize));
      if (seq !== this.reqSeq) return 'cancelled';
      this.rows = Array.isArray(res?.items) ? res.items : [];
      this.total = Number.isFinite(res?.total) ? res.total : this.rows.length;
      const lastPage = Math.max(1, Math.ceil(this.total / this.pageSize));
      if (this.page > lastPage && this.total > 0) {
        this.loading = false;
        return this.loadUsers(lastPage);
      }
      this.selectedIds.clear();
      return 'done';
    } catch {
      if (seq !== this.reqSeq) return 'cancelled';
      this.error = 'shared.notification.listReadFailed';
      return 'failed';
    } finally {
      if (seq === this.reqSeq) {
        this.loading = false;
        this.mark();
      }
    }
  }

  search(): void {
    void this.loadUsers(1);
  }

  pickRole(roleId: string | number): void {
    const next = roleId === '' ? '' : String(roleId);
    this.filterRoleId = this.filterRoleId === next && next !== '' ? '' : next;
    void this.loadUsers(1);
  }

  clearChip(id: FilterChip['id']): void {
    if (id === 'name') this.filterName = '';
    else if (id === 'account') this.filterAccount = '';
    else if (id === 'role') this.filterRoleId = '';
    void this.loadUsers(1);
  }

  resetFilters(): void {
    this.filterName = '';
    this.filterAccount = '';
    this.filterRoleId = '';
    this.sortField = '';
    this.sortDir = 'asc';
    void this.loadUsers(1);
  }

  toggleSort(field: 'name' | 'account'): void {
    if (this.sortField === field) {
      if (this.sortDir === 'asc') this.sortDir = 'desc';
      else {
        this.sortField = '';
        this.sortDir = 'asc';
      }
    } else {
      this.sortField = field;
      this.sortDir = 'asc';
    }
    void this.loadUsers(1);
  }

  sortArrow(field: 'name' | 'account'): string {
    if (this.sortField !== field) return '↕';
    return this.sortDir === 'asc' ? '↑' : '↓';
  }

  onPageSizeChange(size: number): void {
    this.pageSize = size;
    void this.loadUsers(1);
  }

  toggleRow(id: number): void {
    if (this.selectedIds.has(id)) this.selectedIds.delete(id);
    else this.selectedIds.add(id);
  }

  toggleAll(): void {
    if (this.allSelected) {
      for (const u of this.rows) this.selectedIds.delete(u.id);
    } else {
      for (const u of this.rows) this.selectedIds.add(u.id);
    }
  }

  clearSelection(): void {
    this.selectedIds.clear();
  }

  openCreate(): void {
    this.editingUser = null;
    this.formName = '';
    this.formAccount = '';
    this.formRoleIds = new Set(this.filterRoleId ? [Number(this.filterRoleId)].filter(Number.isFinite) : []);
    this.formError = '';
    this.modalOpen = true;
  }

  openEdit(user: UserItem): void {
    this.editingUser = user;
    this.formName = user.name;
    this.formAccount = user.account;
    this.formRoleIds = new Set((user.role ?? []).map(r => r.id));
    this.formError = '';
    this.modalOpen = true;
  }

  closeModal(): void {
    this.modalOpen = false;
    this.editingUser = null;
    this.formError = '';
  }

  toggleFormRole(roleId: number): void {
    if (this.formRoleIds.has(roleId)) this.formRoleIds.delete(roleId);
    else this.formRoleIds.add(roleId);
  }

  async submitUser(): Promise<ActionResult> {
    const name = this.formName.trim();
    const account = this.formAccount.trim();
    if (!name) {
      this.formError = this.i18n.translate(this.key + 'nameRequired');
      return 'cancelled';
    }
    if (!account) {
      this.formError = this.i18n.translate(this.key + 'accountRequired');
      return 'cancelled';
    }
    this.formSaving = true;
    this.formError = '';
    this.mark();
    try {
      const roleIds = [...this.formRoleIds];
      if (this.editingUser) {
        await this.http.put(`users/${this.editingUser.id}`, {
          ...this.editingUser,
          name,
          account,
          role: roleIds
        });
      } else {
        await this.http.post('users', {
          name,
          account,
          role: roleIds
        });
      }
      this.toast.success(this.i18n.translate('shared.notification.success'));
      this.closeModal();
      await this.loadUsers(this.page);
      return 'done';
    } catch (e: any) {
      const info = extractServerError(e, k => this.i18n.translate(k));
      this.toast.fail(info.message);
      if (info.keepOpen) {
        this.formError = info.message;
      } else {
        this.closeModal();
        await this.loadUsers(this.page);
      }
      return 'failed';
    } finally {
      this.formSaving = false;
      this.mark();
    }
  }

  async resetPassword(user: UserItem): Promise<ActionResult> {
    const title = this.i18n.translate(this.key + 'password');
    const target = `${this.i18n.translate(this.key + 'account')}: ${user.account}（${user.name}）`;
    const ok = await this.dialog.confirm(`${title} — ${target}`, { title, okText: title, danger: true });
    if (!ok) return 'cancelled';
    try {
      await this.http.delete(`users/${user.id}/password`);
      this.toast.success(this.i18n.translate('shared.notification.success'));
      return 'done';
    } catch (e: any) {
      const info = extractServerError(e, k => this.i18n.translate(k));
      this.toast.fail(info.message);
      if (info.status === 410) {
        await this.loadUsers(this.page);
      }
      return 'failed';
    }
  }

  deleteSelected(): Promise<ActionResult> {
    return this.deleteUsers([...this.selectedIds]);
  }

  async deleteUsers(ids: number[]): Promise<ActionResult> {
    if (!ids.length) return 'cancelled';
    try {
      await this.http.post('users/batch', { method: 'delete', data: ids });
      this.toast.success(this.i18n.translate('shared.notification.success'));
      this.selectedIds.clear();
      await this.loadUsers(this.page);
      return 'done';
    } catch (e: any) {
      const info = extractServerError(e, k => this.i18n.translate(k));
      this.toast.fail(info.message);
      return 'failed';
    }
  }

  async exportUsers(): Promise<ActionResult> {
    // 页头和工具栏各有一个导出按钮，避免同时导出两份
    if (!this.total || this.exporting) return 'cancelled';
    this.exporting = true;
    try {
      const res: any = await this.http.get(this.buildListQuery(0, this.exportLimit));
      const items: UserItem[] = Array.isArray(res?.items) ? res.items : [];
      const total = Number.isFinite(res?.total) ? res.total : items.length;
      const headers = [
        this.i18n.translate(this.key + 'name'),
        this.i18n.translate(this.key + 'account'),
        this.i18n.translate(this.key + 'role')
      ];
      const dataRows = items.map(u => [
        u.name,
        u.account,
        (u.role ?? []).map(r => r.name).join('，')
      ]);
      return await this.exporter.saveReport(this.i18n.translate(this.key + 'title'), headers, dataRows, total > items.length);
    } catch (e: any) {
      return this.exporter.fail(e);
    } finally {
      this.exporting = false;
    }
  }

  goToRoles(): void {
    void this.router.navigate(['/basic/role']);
  }

  toneClass(roleId: number): string {
    return `app-tag tone-${roleToneById(roleId)}`;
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
