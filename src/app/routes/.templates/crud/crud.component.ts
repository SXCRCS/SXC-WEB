import { Component, ElementRef, EventEmitter, Input, OnDestroy, Output, TemplateRef, ViewChild, ChangeDetectionStrategy } from '@angular/core';
import { ValidatorFn } from '@angular/forms';
import { SelectionModel } from '@angular/cdk/collections';
import { DialogService } from '@app/core/services/dialog.service';
import { HttpService } from '@app/core/services/http.service';
import { I18nService } from '@app/core/services/i18n.service';
import { ToastService } from '@app/core/services/toast.service';
import { TableColumnDefinition } from '@app/shared/components/table-column-pattern/table-column-pattern.component';
import { CrudEditComponent } from './edit/edit.component';
import { CrudFilterComponent } from './filter/filter.component';

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  standalone: false,
  selector: 'crud-template',
  templateUrl: './crud.component.html',
  styleUrls: ['./crud.component.scss'],
  host: {
    'class': 'crud-template'
  },
  queries: {
    _filter: new ViewChild('$filter')
  }
})
export class CrudComponent implements OnDestroy {

  private _filter: CrudFilterComponent;
  private _pk: string = 'id';
  private _api: string;
  private _columns: TableColumnDefinition<any>;
  private _fixed: boolean = false;
  private _pageable: boolean = true;
  private _selectable: 'single' | 'multiple' | false = 'multiple';
  private _editable: boolean = true;
  private _addable: boolean = true;
  private _deletable: boolean = true;
  private _rowClass: (row: any) => string;
  private _toolbarTemplate: TemplateRef<any>;
  private _toolbarButtonsTemplate: TemplateRef<any>;
  private _toolbarIconsTemplate: TemplateRef<any>;
  private _toolbarSelectionTemplate: TemplateRef<any>;
  private _rowOperationTemplate: TemplateRef<any>;
  private _rowExpandingTemplate: TemplateRef<any>;
  private _convertor: (e: any) => Promise<{ items: any[], total?: number }>;
  private _error: (e: any) => boolean;
  private _filters: { id: string, type: string, label: string, order?: number, template?: TemplateRef<any>, range?: any[], convertor?: (val: any) => string, default?: any }[];
  private _editors: { id: string, type: string, label: string, order?: number, template?: TemplateRef<any>, range?: any[], convertor?: (val: any, io: 'r' | 'w') => any, validator: ValidatorFn[], required?: boolean, default?: any }[];
  private _loading: boolean = true;
  private _readSeq = 0;
  private _listFailed = false;
  private _query: { static: string, dynamic: string } = { static: '', dynamic: '' };
  private _pageIndex: number = 0;
  private _pageSize: number = 30;
  private _sort: string = '';
  private _rows: any[] = [];
  private _total: number = 0;
  private _selection = new SelectionModel<any>(true, []);
  private _resizeObserver: ResizeObserver;
  private _rect: DOMRectReadOnly;

  constructor(
    private _elementRef: ElementRef,
    private _dialogService: DialogService,
    private _httpService: HttpService,
    private _i18nService: I18nService,
    private _toastService: ToastService
  ) {
    this._resizeObserver = new ResizeObserver((e: ResizeObserverEntry[]) => this._rect = e[0].contentRect);
    this._resizeObserver.observe(this._elementRef.nativeElement);
  }

  ngOnDestroy(): void {
    ++this._readSeq;
    this._resizeObserver.unobserve(this._elementRef.nativeElement);
  }

  public get api() {
    return this._api;
  }

  public get filter() {
    return this._filter;
  }

  public get columns() {
    return this._columns;
  }

  public get fixed() {
    return this._fixed;
  }

  public get pageable() {
    return this._pageable;
  }

  public get selectable() {
    return this._selectable;
  }

  public get editable() {
    return this._editable;
  }

  public get addable() {
    return this._addable;
  }

  public get deletable() {
    return this._deletable;
  }

  public get rowClass() {
    return this._rowClass;
  }

  public get toolbarTemplate() {
    return this._toolbarTemplate;
  }

  public get toolbarButtonsTemplate() {
    return this._toolbarButtonsTemplate;
  }

  public get toolbarIconsTemplate() {
    return this._toolbarIconsTemplate;
  }

  public get toolbarSelectionTemplate() {
    return this._toolbarSelectionTemplate;
  }

  public get rowOperationTemplate() {
    return this._rowOperationTemplate;
  }

  public get rowExpandingTemplate() {
    return this._rowExpandingTemplate;
  }

  public get filters() {
    return this._filters;
  }

  public get loading() {
    return this._loading;
  }

  public get query() {
    return this._query.static ? `${this._query.static}&${this._query.dynamic}` : this._query.dynamic;
  }

  public get pageIndex() {
    return this._pageIndex;
  }

  public get pageSize() {
    return this._pageSize;
  }

  public get rows() {
    return this._rows;
  }

  // A route can open before the first filter is rendered, or return to a cached list.
  // Seed the form and first query together; a normal reset must clear the reference.
  public referenceFilter?: Record<string, string>;
  public focusReference(field: 'controlID' | 'task' | 'relativeTaskNo', id: string) {
    this.referenceFilter = { [field]: id };
    const query = CrudFilterComponent.queryString({ id: field }, id);
    if (this._api) void this.refresh({ action: 'search', query });
    else this._query.dynamic = query;
  }

  public get matchedCount(): number | string {
    return this.loading ? '…' : this._listFailed ? '—' : this.total;
  }

  public get total() {
    return this._total;
  }

  public get selection() {
    return this._selection;
  }

  public get rect() {
    return this._rect;
  }

  @Output('refresh')
  public refreshEvent: EventEmitter<string> = new EventEmitter();

  @Input()
  public set pk(value: string) {
    this._pk = value;
  }

  @Input()
  public set api(value: string) {
    if (this._api = value) {
      this.refresh({ action: 'init' });
    }
  }

  @Input('default-sort')
  public set defaultSort(value: string) {
    this._sort = value || '';
  }

  @Input()
  public set defination(value: {
    id: string,
    header?: string,
    template?: TemplateRef<any>,
    style?: any,
    sortable?: boolean,
    sticky?: 'start' | 'end',
    display?: boolean,
    tag?: { [value: string]: string },
    filter?: {
      field: 'text' | 'number' | 'select' | 'multi-select' | 'date' | 'date-range' | 'datetime' | 'datetime-range',
      order?: number,
      template?: TemplateRef<any>,
      range?: any[],
      convertor?: (val: any) => string,
      default?: any
    },
    editor?: {
      field: 'text' | 'number' | 'select' | 'multi-select' | 'date' | 'datetime',
      order?: number,
      template?: TemplateRef<any>,
      range?: any[],
      convertor?: (val: any, io: 'r' | 'w') => any,
      validator?: ValidatorFn[],
      required?: boolean,
      default?: any
    }
  }[]) {
    const columns = value ? value.filter((item: any) => item.display !== null)
      .map((item: any) => {
        return {
          id: item.id,
          header: item.header,
          template: item.template,
          style: item.style,
          sortable: item.sortable,
          sticky: item.sticky,
          display: item.display,
          tag: item.tag
        };
      }) : [];
    if (this._selectable) {
      columns.unshift({
        id: '@selection',
        header: null,
        template: null,
        style: null,
        sortable: false,
        sticky: 'start',
        display: true,
        tag: null
      });
    }
    if (this._editable || this.rowOperationTemplate) {
      columns.push({
        id: '@operation',
        header: null,
        template: null,
        style: null,
        sortable: false,
        sticky: 'end',
        display: true,
        tag: null
      });
    }
    this._columns = new TableColumnDefinition<any>(columns);
    this._filters = [];
    this._editors = [];
    value && value.forEach(item => {
      if (item.filter) {
        const filter = {
          id: item.id,
          type: item.filter.field,
          label: item.header,
          order: item.filter.order,
          template: item.filter.template,
          range: item.filter.range,
          convertor: item.filter.convertor,
          default: item.filter.default ?? null
        };
        this._filters.push(filter);
        if (filter.default) {
          this._query.dynamic = (this._query.dynamic || '') + CrudFilterComponent.queryString(filter, filter.default);
        }
      }
      if (item.editor) {
        this._editors.push({
          id: item.id,
          type: item.editor.field,
          label: item.header,
          order: item.editor.order,
          template: item.editor.template,
          range: item.editor.range,
          convertor: item.editor.convertor,
          validator: item.editor.validator,
          required: item.editor.required,
          default: item.editor.default ?? null
        });
      }
    });
  }

  @Input()
  public set fixed(value: boolean) {
    this._fixed = value;
  }

  @Input()
  public set pageable(value: boolean) {
    this._pageable = value;
  }

  @Input()
  public set selectable(value: 'single' | 'multiple' | false) {
    this._selectable = value;
    if (value) {
      if (this._columns?.length && !this._columns.find(item => item.id == '@selection')) {
        this._columns.unshift({
          id: '@selection',
          sticky: 'start'
        });
      }
      // CDK 22 的 SelectionModel 仍没有公开的单选/多选切换 API。_multiple 是其构造参数属性
      // （d.ts 标为 private，运行时为普通实例字段，isMultipleSelection()/_markSelected() 都直接读它），
      // 直接改写可保持原有行为：已选中项不清空、不触发 changed 事件。
      const multiple = value != 'single';
      (this._selection as unknown as { _multiple: boolean })._multiple = multiple;
      if (this._selection.isMultipleSelection() !== multiple) {
        // 兜底：若将来 CDK 改了内部字段导致上面的写入无效，则按新模式重建（单选模式只保留第一个已选项）
        this._selection = new SelectionModel<any>(multiple, this._selection.selected);
      }
    }
    else {
      if (this._columns?.length && this._columns[0].id == '@selection') {
        this._columns.shift();
      }
    }
  }

  @Input()
  public set editable(value: boolean) {
    this._editable = value;
    if (value) {
      if (this._columns?.length && !this._columns.find(item => item.id == '@operation')) {
        this._columns.push({
          id: '@operation',
          sticky: 'end'
        });
      }
    }
    else {
      if (this._columns?.length && this._columns[this._columns.length - 1].id == '@operation') {
        this._columns.pop();
      }
    }
  }

  @Input()
  public set addable(value: boolean) {
    this._addable = value;
  }

  @Input()
  public set deletable(value: boolean) {
    this._deletable = value;
  }

  @Input('row-class')
  public set rowClass(value: (row: any) => string) {
    this._rowClass = value;
  }

  @Input('toolbar-template')
  public set toolbarTemplate(value: TemplateRef<any>) {
    this._toolbarTemplate = value;
  }

  @Input('toolbar-buttons-template')
  public set toolbarButtonsTemplate(value: TemplateRef<any>) {
    this._toolbarButtonsTemplate = value;
  }

  @Input('toolbar-icons-template')
  public set toolbarIconsTemplate(value: TemplateRef<any>) {
    this._toolbarIconsTemplate = value;
  }

  @Input('toolbar-selection-template')
  public set toolbarSelectionTemplate(value: TemplateRef<any>) {
    this._toolbarSelectionTemplate = value;
  }

  @Input('row-operation-template')
  public set rowOperationTemplate(value: TemplateRef<any>) {
    this._rowOperationTemplate = value;
  }

  @Input('row-expanding-template')
  public set rowExpandingTemplate(value: TemplateRef<any>) {
    this._rowExpandingTemplate = value;
  }

  @Input()
  public set convertor(value: (e: any) => Promise<{ items: any[], total?: number }>) {
    this._convertor = value;
  }

  @Input()
  public set error(value: (e: any) => boolean) {
    this._error = value;
  }

  @Input()
  public set query(value: string) {
    this._query.static = value;
  }

  public set loading(value: boolean) {
    this._loading = value;
  }

  public empty(): void {
    this._pageIndex = 0;
    this._total = 0;
    this._rows = [];
  }

  public get emptyText(): string {
    return this._loading ? '' : this._i18nService.translate(this._listFailed ? 'shared.notification.listReadFailed' : 'shared.data.empty');
  }

  public sortOrder(item: any): 'ascend' | 'descend' | null {
    if (this._sort === item.id) {
      return 'ascend';
    }
    if (this._sort === `~${item.id}`) {
      return 'descend';
    }
    return null;
  }

  public sortChange(item: any, order: 'ascend' | 'descend' | null): void {
    if (!this.api) {
      return;
    }
    this.refresh({
      active: item.id,
      direction: order === 'ascend' ? 'asc' : order === 'descend' ? 'desc' : ''
    });
  }

  public onPageIndexChange(index: number): void {
    this.refresh({ pageIndex: index - 1, pageSize: this._pageSize });
  }

  public onPageSizeChange(size: number): void {
    this.refresh({ pageIndex: 0, pageSize: size });
  }

  public tagValue(item: any, row: any): string {
    return item.tag ? item.tag[row[item.id]] : null;
  }

  public async refresh(e?: any): Promise<void> {
    let action: string = null;
    if (e) {
      if (e.pageIndex !== undefined) {
        action = 'page';
        this._pageIndex = e.pageIndex;
        this._pageSize = e.pageSize;
      }
      else if (e.active !== undefined) {
        action = 'sort';
        this._sort = e.direction ?
          e.direction == 'desc' ? `~${e.active}` : e.active :
          '';
      }
      else if (e.query !== undefined) {
        action = e.action;
        this._pageIndex = 0;
        this._query.dynamic = e.query;
      }
      else {
        action = e.action;
        this._pageIndex = 0;
      }
    }
    // 设备任务列表需要有界读取；其它业务保留原有请求和反馈。
    const taskList = ['rmstask', 'control', 'rmsinstructions', 'instructions'].includes(this._api);
    const seq = ++this._readSeq;
    const current = () => !taskList || seq === this._readSeq;
    const opts = { observe: 'response' as const, ...(taskList ? { timeout: 10000 } : {}) };
    const url = this._api + '?' + this.query + 'sort=' + this._sort;
    if (taskList) this._loading = true;
    try {
      let res: any;
      let lastPage: number;
      do {
        const page = this._pageable ? '&offset=' + (this._pageSize * this._pageIndex) + '&limit=' + this._pageSize : '';
        res = await this._httpService.get(url + page, undefined, opts).catch(err => {
          if (taskList) throw err;
          this._loading = false;
          return null;
        });
        if (!current()) return;
        if (taskList && res?.body?.done === false) throw { error: res.body };
        if (taskList && (!Array.isArray(res?.body?.items) ||
            (this._pageable && (!Number.isSafeInteger(res.body.total) || res.body.total < 0)))) throw new Error();
        lastPage = this._pageable && res?.body ? Math.max(0, Math.ceil(res.body.total / this._pageSize) - 1) : Number.MAX_VALUE;
        if (!(this._pageIndex > lastPage)) break;
        this._pageIndex = lastPage;
      } while (this._pageable);
      if (res?.body) {
        let body = res.body;
        if (this._convertor) {
          body = await this._convertor(Object.assign({ get: (name: string) => res.headers.get(name) }, body));
          if (!current()) return;
        }
        this._listFailed = false;
        this._loading = false;
        this._total = body.total;
        this._rows = body.items;
        this._selection.clear();
      }
    } catch (error: any) {
      if (!taskList) throw error;
      if (!current()) return;
      this._listFailed = true;
      this.empty();
      this._selection.clear();
      if (![0,401,403,419,428,500,555].includes(error?.status)) {
        const detail = typeof error?.error?.message === 'string' ? error.error.message.trim().slice(0,320) : '';
        this._dialogService.actionAlert(detail || this._i18nService.translate('shared.notification.listReadFailed'));
      }
    } finally {
      if (taskList && current()) this._loading = false;
    }
    this.refreshEvent.emit(action);
  }

  public async edit(item?: any): Promise<void> {
    if (await this._dialogService.open(CrudEditComponent, {
      autoFocus: !item,
      data: {
        data: item,
        fields: this._editors,
        pk: this._pk,
        api: this._api,
        error: this._error
      }
    })) {
      this.refresh({ action: item ? 'edit' : 'add' });
    }
  }

  public async delete(): Promise<void> {
    if (await this._dialogService.confirm(this._i18nService.translate('shared.notification.confirm'))) {
      const res: boolean = await this._httpService.post(`${this._api}/batch`, {
        method: 'delete',
        data: this._selection.selected.map(i => i[this._pk])
      }) !== undefined;
      if (res) {
        this._toastService.show(this._i18nService.translate('shared.notification.success'));
        this.refresh({ action: 'delete' });
      }
    }
  }
}
