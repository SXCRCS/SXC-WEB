import { ChangeDetectionStrategy, ChangeDetectorRef, Component, inject, OnDestroy, OnInit } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { ExportService } from '@app/core/services/export.service';
import { I18nService } from '@app/core/services/i18n.service';
import { localAlarmTime } from '../alarms/alarm-record-metrics';
import { BusinessOrderApi } from '../task-center/api/business-order.api';
import { HistoryBatch, historySheet } from '../task-center/models/history-export';
import { businessStatusMeta, businessTypeMeta } from '../task-center/models/status-meta';

/** 历史任务记录：已完成 / 已取消的任务单（IO_CONTROL_HIS）。按结束日期一次取回，条件筛选和分页在页面上做 */
@Component({
  selector: 'app-control-history',
  standalone: true,
  imports: [TranslatePipe],
  templateUrl: './control-history.component.html',
  styleUrls: ['../alarms/alarms.component.scss', '../alarms/alarm-analysis.component.scss', '../alarms/charge-stats.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class ControlHistoryComponent implements OnInit, OnDestroy {
  private api = inject(BusinessOrderApi);
  private change = inject(ChangeDetectorRef);
  private i18n = inject(I18nService);
  private exporter = inject(ExportService);
  private sequence = 0;
  private items: HistoryBatch['items'] = [];
  readonly key = 'controlHistory.';
  readonly common = 'alarmAnalysis.';
  readonly range = 'routes.device.kernelFlow.history.';
  readonly pageSize = 20;
  readonly types = ['1', '2', '3', '4', '5'].map(value => ({ value, label: businessTypeMeta(value).label }));
  readonly statuses = [{ value: '999', label: '已完成' }, { value: '900', label: businessStatusMeta('900').label }];
  from = '';
  to = '';
  keyword = '';
  type = '';
  status = '';
  page = 1;
  sheet: { headers: string[]; rows: unknown[][] } = { headers: [], rows: [] };
  loaded = 0;
  truncated = false;
  loading = false;
  exporting = false;
  error = '';

  ngOnInit(): void { this.today(); }
  ngOnDestroy(): void { this.sequence++; }

  get pages(): number { return Math.max(1, Math.ceil(this.sheet.rows.length / this.pageSize)); }
  get rows(): unknown[][] { return this.sheet.rows.slice((this.page - 1) * this.pageSize, this.page * this.pageSize); }

  today(): void {
    this.from = this.to = localAlarmTime(new Date()).slice(0, 10);
    void this.load();
  }

  async load(): Promise<void> {
    const sequence = ++this.sequence;
    this.items = [];
    this.truncated = false;
    this.error = '';
    this.filter();
    const days = (Date.parse(this.to) - Date.parse(this.from)) / 86400000;
    if (!(days >= 0 && days < 366)) {
      this.loading = false;
      this.error = this.range + 'rangeInvalid';
      return;
    }
    this.loading = true;
    try {
      const batch = await this.api.history(this.from, this.to);
      if (sequence !== this.sequence) return;
      this.items = batch.items;
      this.truncated = batch.truncated;
      this.filter();
    } catch {
      if (sequence === this.sequence) this.error = this.key + 'failed';
    } finally {
      if (sequence === this.sequence) {
        this.loading = false;
        this.change.markForCheck();
      }
    }
  }

  filter(): void {
    const word = this.keyword.trim().toLowerCase();
    const items = this.items.filter(x =>
      (!this.type || String(x['type']) === this.type) &&
      (!this.status || String(x['status']) === this.status) &&
      (!word || [x['barcode'], x['controlId'], x['manageId']].some(v => String(v ?? '').toLowerCase().includes(word))));
    this.sheet = historySheet('control', items, key => this.i18n.translate(key));
    this.loaded = this.items.length;
    this.page = 1;
  }

  /** 导出当前条件下的全部记录，不只是本页 */
  async export(): Promise<void> {
    this.exporting = true;
    try {
      await this.exporter.save(`${this.i18n.translate(this.key + 'title')}_${this.from}_${this.to}`,
        this.sheet.headers, this.sheet.rows, this.truncated);
    } catch (e) {
      this.exporter.fail(e);
    } finally {
      this.exporting = false;
      this.change.markForCheck();
    }
  }
}
