import { Component, Input, OnInit, ChangeDetectionStrategy } from '@angular/core';
import { FormBuilder, FormGroup } from '@angular/forms';
import { NzModalRef } from 'ng-zorro-antd/modal';
import { HttpService } from '@app/core/services/http.service';
import { I18nService } from '@app/core/services/i18n.service';
import { ToastService } from '@app/core/services/toast.service';
import { buildErrorXlsxBlob, saveErrorXlsx } from '@app/shared/utilities/error-excel-export';
import moment from 'moment';

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  standalone: false,
  selector: 'app-device-monitor-error',
  templateUrl: './error.component.html',
  styleUrls: ['./error.component.scss']
})
export class MonitorErrorComponent implements OnInit {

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

  constructor(
    private _httpService: HttpService,
    private _modalRef: NzModalRef,
    private _i18nService: I18nService,
    private _toastService: ToastService,
    private _formBuilder: FormBuilder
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

  private _mapItem(item: any, now: moment.Moment): any {
    item.type = (item.type || this.data[item.device || item.id]?.type)?.replace(/^./, (char: string) => char.toLowerCase());
    item.duration ??= item.startTime && item.endTime ?
      moment(item.endTime).diff(moment(item.startTime), 'seconds') :
      now.diff(item.timestamp, 'seconds');
    const seconds = typeof item.duration == 'number' ? item.duration : 0;
    item.duration = {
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
    const key = `routes.device.types.${row.type}.error.${code}`;
    let desc = this._i18nService.translate(key);
    // yzc - 文本表没收录的码：四向车按协议合成码（类别×100000+代码）拆开显示，其他设备显示“未收录”
    if (!desc || desc === key) {
      const value = Number(code);
      const rgvTypes: { [type: number]: string } = { 9: '升降伺服', 10: '行走伺服', 14: '运行错误', 16: '系统错误' };
      const type = Math.floor(value / 100000);
      desc = row.type === 'rgv' && rgvTypes[type] ?
        `${rgvTypes[type]} ${value % 100000}：未收录的报警代码` :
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

  private async _fetchAllItems(): Promise<any[]> {
    const limit = 500;
    let offset = 0;
    let total = 0;
    const items: any[] = [];
    let serverNow: moment.Moment = moment();

    while (offset === 0 || items.length < total) {
      const res: any = await this._httpService.get(this._listUrl(offset, limit), undefined, { observe: 'response' })
        .catch(_ => null);
      if (!res?.body?.items) {
        break;
      }
      serverNow = moment(res.headers.get('Server-Info').split(',')[1]);
      total = res.body.total;
      items.push(...res.body.items.map((item: any) => this._mapItem(item, serverNow)));
      offset += limit;
      if (!res.body.items.length) {
        break;
      }
    }
    return items;
  }

  public async export(): Promise<void> {
    if (this._loading || this._exporting) {
      return;
    }
    this._exporting = true;
    try {
      const items = await this._fetchAllItems();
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
      if (saved) {
        this._toastService.show(this._i18nService.translate('routes.device.monitor.exportSuccess'));
      }
    }
    catch (_) {
      this._toastService.show(this._i18nService.translate('routes.device.monitor.exportFail'));
    }
    finally {
      this._exporting = false;
    }
  }

  public async refresh(): Promise<void> {
    let res: any = null;
    let lastPage: number = -1;
    this._loading = true;
    while (this._pageIndex > lastPage) {
      lastPage > -1 && (this._pageIndex = lastPage);
      res = await this._httpService.get(this._listUrl(this._pageSize * this._pageIndex, this._pageSize), undefined, { observe: 'response' })
        .catch(_ => this._modalRef.close());
      const total = res?.body?.total ?? res?.total;
      lastPage = res ? Math.max(0, Math.ceil(total / this._pageSize) - 1) : Number.MAX_VALUE;
    }
    if (res) {
      this._loading = false;
      const now = moment(res.headers.get('Server-Info').split(',')[1]);
      this._total = res.body.total;
      this._rows = res.body.items.map((item: any) => this._mapItem(item, now));
    }
  }

  public close(): void {
    this._modalRef.close();
  }
}
