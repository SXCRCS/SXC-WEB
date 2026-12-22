import { Component, Input, OnInit, OnDestroy, ChangeDetectionStrategy, ChangeDetectorRef, inject } from '@angular/core';
import { FormBuilder, FormGroup } from '@angular/forms';
import { NzModalRef } from 'ng-zorro-antd/modal';
import { HttpService } from '@app/core/services/http.service';
import { I18nService } from '@app/core/services/i18n.service';
import { ToastService } from '@app/core/services/toast.service';
import { buildErrorXlsxBlob, saveErrorXlsx } from '@app/shared/utilities/error-excel-export';
import moment from 'moment';
import { DialogService } from '@app/core/services/dialog.service';
import { monitorRead, readIssue, requireItems } from '../monitor-read';

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  standalone: false,
  selector: 'app-device-monitor-error',
  templateUrl: './error.component.html',
  styleUrls: ['./error.component.scss']
})
export class MonitorErrorComponent implements OnInit, OnDestroy {

  @Input()
  public data: any;

  private _tab: 'active' | 'history';
  private _columns: { [key: string]: any };
  private _sort: string;
  private _pageIndex: number;
  private _pageSize: number;
  private _total: number;
  private _rows: any[];
  private _loading: boolean;
  private _exporting: boolean;
  private _filterForm: FormGroup;
  private _filterQuery = '';
  private readonly _cd = inject(ChangeDetectorRef);
  private _epoch = 0;
  private _closed = false;
  public loadIssue = '';

  constructor(
    private _httpService: HttpService,
    private _modalRef: NzModalRef,
    private _i18nService: I18nService,
    private _toastService: ToastService,
    private _formBuilder: FormBuilder,
    private _dialogService: DialogService
  ) {
    this._tab = 'active';
    this._columns = {
      active: [
        { id: 'id', header: 'routes.device.monitor.device' },
        { id: 'error', header: 'routes.device.monitor.error', template: 'description' },
        { id: 'timestamp', header: 'routes.device.monitor.start', template: 'time' },
        { id: 'duration', header: 'routes.device.monitor.duration', template: 'duration' }
      ],
      history: [
        { id: 'device', header: 'routes.device.monitor.device' },
        { id: 'code', header: 'routes.device.monitor.error', template: 'description' },
        { id: 'startTime', header: 'routes.device.monitor.start', template: 'time' },
        { id: 'endTime', header: 'routes.device.monitor.end', template: 'time' },
        { id: 'duration', header: 'routes.device.monitor.duration', template: 'duration' }
      ]
    };
    this._sort = 'timestamp';
    this._pageIndex = 0;
    this._pageSize = 30;
    this._total = 0;
    this._exporting = false;
    this._loading = true;
    this._rows = [];
    this._filterForm = this._formBuilder.group({
      device: [''],
      startTimeFrom: [null],
      startTimeTo: [null]
    });
  }

  ngOnInit(): void {
    this.refresh();
  }

  ngOnDestroy(): void {
    this._closed = true;
    ++this._epoch;
  }

  public get filterForm() {
    return this._filterForm;
  }

  public get tab() {
    return this._tab;
  }

  public get columns() {
    return this._columns[this._tab];
  }

  public get sort() {
    return this._sort;
  }

  public get pageIndex() {
    return this._pageIndex;
  }

  public get pageSize() {
    return this._pageSize;
  }

  public get total() {
    return this._total;
  }

  public get rows() {
    return this._rows;
  }

  public get loading() {
    return this._loading;
  }

  public get exporting() {
    return this._exporting;
  }

  public set tab(value: 'active' | 'history') {
    if (this._tab != value) {
      this._tab = value;
      this._sort = value === 'history' ? '~startTime' : 'timestamp';
      this._pageIndex = 0;
      if (value !== 'history') {
        this._filterQuery = '';
      }
      this.refresh();
    }
  }

  public sortOrder(id: string): 'ascend' | 'descend' | null {
    if (this._sort === id) {
      return 'ascend';
    }
    if (this._sort === `~${id}`) {
      return 'descend';
    }
    return null;
  }

  public sortChange(id: string, order: 'ascend' | 'descend' | null): void {
    this._sort = order === 'ascend' ? id : order === 'descend' ? `~${id}` : '';
    this._pageIndex = 0;
    this.refresh();
  }

  public pageIndexChange(index: number): void {
    this._pageIndex = index - 1;
    this.refresh();
  }

  public pageSizeChange(size: number): void {
    this._pageSize = size;
    this._pageIndex = 0;
    this.refresh();
  }

  public selectTab(e: { index: number }): void {
    this.tab = e.index === 0 ? 'active' : 'history';
  }

  private _formatQueryTime(value: any): string {
    if (!value) {
      return '';
    }
    // yzc - 兼容 NG-ZORRO 的 Date 值和旧的 moment 对象
    if ((value as any)?._isAMomentObject) {
      return value.format('YYYY-MM-DD HH:mm');
    }
    return moment(value).format('YYYY-MM-DD HH:mm');
  }

  private _buildFilterQuery(): string {
    let query = '';
    const device = this._filterForm.controls.device.value?.toString().trim();
    if (device) {
      query += `device=${encodeURIComponent(device)}&`;
    }
    const from = this._filterForm.controls.startTimeFrom.value;
    const to = this._filterForm.controls.startTimeTo.value;
    const fromText = this._formatQueryTime(from);
    const toText = this._formatQueryTime(to);
    if (fromText) {
      query += `startTimeFrom=${fromText}&`;
    }
    if (toText) {
      query += `startTimeTo=${toText}&`;
    }
    return query;
  }

  public applyFilter(): void {
    if (this._tab !== 'history') {
      return;
    }
    this._filterQuery = this._buildFilterQuery();
    this._pageIndex = 0;
    this.refresh();
  }

  public resetFilter(): void {
    this._filterForm.reset({ device: '', startTimeFrom: null, startTimeTo: null });
    this._filterQuery = '';
    this._pageIndex = 0;
    if (this._tab === 'history') {
      this.refresh();
    }
  }

  private _listUrl(offset: number, limit: number): string {
    return this._tab == 'active' ?
      `devices?state=Error&sort=${this._sort?.replace(/~?duration$/, item => item.startsWith('~') ? 'timestamp' : '~timestamp') || 'timestamp'}&offset=${offset}&limit=${limit}` :
      `devices/errors?sort=${this._sort || '~startTime'}&offset=${offset}&limit=${limit}&${this._filterQuery}`;
  }

  private _mapItem(source: any, now: moment.Moment | null): any {
    const item = { ...source };
    item.type = (item.type || this.data?.[item.device || item.id]?.type)?.replace(/^./, (char: string) => char.toLowerCase());
    // Client time is not station time. Preserve explicit zero and completed intervals.
    const seconds = item.duration ?? (item.startTime && item.endTime
      ? moment(item.endTime).diff(moment(item.startTime), 'seconds')
      : (now && item.timestamp ? now.diff(item.timestamp, 'seconds') : null));
    item.duration = !Number.isFinite(seconds) || seconds < 0 ? { unknown: true } : {
      zero: seconds === 0,
      hour: Math.floor(seconds / 3600),
      minute: Math.floor(seconds % 3600 / 60),
      second: seconds % 60
    };
    return item;
  }

  private _formatTime(value: any): string {
    return value ? moment(value).format('YYYY-MM-DD HH:mm:ss') : '';
  }

  private _formatDuration(duration: any): string {
    if (duration?.unknown) return '—';
    let text = '';
    if (duration?.hour) {
      text += this._i18nService.translate('routes.device.monitor.hour', { value: duration.hour });
    }
    if (duration?.minute) {
      text += this._i18nService.translate('routes.device.monitor.minute', { value: duration.minute });
    }
    if (duration?.second || duration?.zero) {
      text += this._i18nService.translate('routes.device.monitor.second', { value: duration.second });
    }
    return text;
  }

  public describe(row: any, field: string): string {
    return this._formatDescription(row, field);
  }

  private _formatDescription(row: any, field: string): string {
    const code = row[field];
    // 故障历史里四向车的码是现用协议的告警位，和 rgv 下的旧协议码不是一套
    const type = this._tab === 'history' && row.type === 'rgv' ? 'fourWayVehicle' : row.type;
    const key = `routes.device.types.${type}.error.${code}`;
    let desc = this._i18nService.translate(key);
    // yzc - 文本表没收录的码：四向车按协议合成码（类别×100000+代码）拆开显示，其他设备显示“未收录”
    if (!desc || desc === key) {
      const value = Number(code);
      const rgvTypes: { [type: number]: string } = { 9: '升降伺服', 10: '行走伺服', 14: '运行错误', 16: '系统错误' };
      const kind = Math.floor(value / 100000);
      desc = row.type === 'rgv' && rgvTypes[kind] ?
        `${rgvTypes[kind]} ${value % 100000}：未收录的报警代码` :
        '未收录的报警代码';
    }
    return `${code}：${desc}`;
  }

  private _rowToExportCells(row: any): string[] {
    return this.columns.map((col: any) => {
      switch (col.template) {
        case 'description':
          return this._formatDescription(row, col.id);
        case 'time':
          return this._formatTime(row[col.id]);
        case 'duration':
          return this._formatDuration(row[col.id]);
        default:
          return String(row[col.id] ?? '');
      }
    });
  }

  private async _page(offset: number, limit: number) {
    const options = { ...monitorRead, observe: 'response' as const };
    const res: any = await this._httpService.get(this._listUrl(offset, limit), undefined, options);
    requireItems(res?.body);
    const { items, total } = res.body;
    if (!Number.isSafeInteger(total) || total < 0 || items.length > limit
      || items.length > Math.max(0, total - offset) || (!items.length && offset < total)) {
      throw new Error('Incomplete alarm page');
    }
    const time = res.headers?.get('Server-Info')?.split(',')[1];
    const now = time ? moment(time, moment.ISO_8601, true) : null;
    const rows = items.map((item: any) => this._mapItem(item, now?.isValid() ? now : null));
    return { rows, total };
  }

  private _queryChanged(): never {
    throw { error: { done: false, message: this._i18nService.translate('shared.notification.exportChanged') } };
  }

  private async _fetchAllItems(epoch: number): Promise<any[]> {
    const items: any[] = [];
    let total: number | undefined;
    do {
      const page = await this._page(items.length, 500);
      if (epoch !== this._epoch || (total != null && page.total !== total)) this._queryChanged();
      total = page.total;
      items.push(...page.rows);
    } while (items.length < total);
    return items;
  }

  public async export(): Promise<void> {
    if (this._closed || this.loadIssue || this._loading || this._exporting) return;
    const epoch = this._epoch;
    this._exporting = true;
    try {
      const items = await this._fetchAllItems(epoch);
      if (epoch !== this._epoch) this._queryChanged();
      if (!items.length) {
        this._toastService.show(this._i18nService.translate('routes.device.monitor.exportEmpty'));
        return;
      }
      const headers = this.columns.map((col: any) => this._i18nService.translate(col.header));
      const rows = items.map(row => this._rowToExportCells(row));
      const tabName = this._i18nService.translate(this._tab == 'active' ?
        'routes.device.monitor.active' : 'routes.device.monitor.history');
      const fileName = `${this._i18nService.translate('routes.device.monitor.error')}_${tabName}_${moment().format('YYYYMMDDHHmmss')}.xlsx`;
      const blob = buildErrorXlsxBlob(tabName, headers, rows);
      const saved = await saveErrorXlsx(blob, fileName);
      if (saved && !this._closed) {
        this._toastService.show(this._i18nService.translate('routes.device.monitor.exportSuccess'));
      }
    }
    catch (err) {
      if (!this._closed) readIssue(err, 'routes.device.monitor.exportFail', this._i18nService, this._dialogService);
    }
    finally {
      this._exporting = false;
      if (!this._closed) this._cd.markForCheck();
    }
  }

  public async refresh(): Promise<void> {
    if (this._closed) return;
    const epoch = ++this._epoch;
    this._loading = true;
    this.loadIssue = '';
    this._rows = [];
    try {
      let page = await this._page(this._pageIndex * this._pageSize, this._pageSize);
      if (epoch !== this._epoch) return;
      // The last page may disappear while viewing active alarms. Correct at most once.
      const last = Math.max(0, Math.ceil(page.total / this._pageSize) - 1);
      if (this._pageIndex > last) {
        this._pageIndex = last;
        page = await this._page(last * this._pageSize, this._pageSize);
        if (epoch !== this._epoch) return;
        if (last && !page.rows.length) throw new Error('Alarm page moved again');
      }
      this._total = page.total;
      this._rows = page.rows;
    } catch (err) {
      if (epoch !== this._epoch) return;
      this._total = 0;
      this.loadIssue = readIssue(err, 'shared.notification.alarmReadFailed', this._i18nService, this._dialogService);
    } finally {
      if (epoch === this._epoch) {
        this._loading = false;
        // The modal host may skip this subtree until another click.
        this._cd.markForCheck();
      }
    }
  }

  public close(): void {
    this._modalRef.close();
  }
}
