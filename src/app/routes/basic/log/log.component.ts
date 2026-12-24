import { ChangeDetectionStrategy, ChangeDetectorRef, Component, DestroyRef, inject, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Clipboard } from '@angular/cdk/clipboard';
import { TranslatePipe } from '@ngx-translate/core';
import { json } from 'vkbeautify';
import { NzButtonModule } from 'ng-zorro-antd/button';
import { NzIconModule } from 'ng-zorro-antd/icon';
import { NzInputModule } from 'ng-zorro-antd/input';
import { NzPaginationModule } from 'ng-zorro-antd/pagination';
import { NzTooltipModule } from 'ng-zorro-antd/tooltip';
import { ActionButtonComponent, ActionResult } from '@app/shared/components/action-button/action-button.component';
import { RollNumberComponent } from '@app/shared/components/roll-number/roll-number.component';
import { DateRange, DateRangeComponent } from '@app/shared/components/date/date-range.component';
import { SegmentComponent, SegmentItemDirective } from '@app/shared/components/segment/segment.component';
import { ExportService } from '@app/core/services/export.service';
import { HttpService } from '@app/core/services/http.service';
import { I18nService } from '@app/core/services/i18n.service';
import { appSettings } from '@app/core/services/setting.service';
import { ToastService } from '@app/core/services/toast.service';
import {
  buildQueryString,
  formatLocalDateTime,
  localDateKey,
  LogItem,
  ParsedRequestLine,
  parseRequestLine,
  prettyJson,
  textInitial
} from '../basic-ui.util';

type LogDatePreset = 'all' | 'today' | 'last7' | 'month';

interface LogRowView {
  key: string;
  row: LogItem;
  timeText: string;
  req: ParsedRequestLine;
  hasData: boolean;
  formattedJson: string;
  jsonLines: number;
  jsonBytes: number;
}

interface FilterChip {
  id: 'date' | 'operator' | 'ipAddress' | 'message';
  label: string;
}

@Component({
  selector: 'app-basic-log',
  standalone: true,
  imports: [
    CommonModule, FormsModule, TranslatePipe, NzButtonModule, NzIconModule, NzInputModule, NzPaginationModule, NzTooltipModule,
    ActionButtonComponent, RollNumberComponent, DateRangeComponent, SegmentComponent, SegmentItemDirective
  ],
  templateUrl: './log.component.html',
  styleUrls: ['./log.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class LogComponent implements OnInit {
  private readonly http = inject(HttpService);
  private readonly clipboard = inject(Clipboard);
  private readonly toast = inject(ToastService);
  private readonly i18n = inject(I18nService);
  private readonly exporter = inject(ExportService);
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly destroyRef = inject(DestroyRef);

  readonly key = 'routes.basic.log.';
  readonly presets: LogDatePreset[] = ['all', 'today', 'last7', 'month'];
  readonly pageSizes = [10, 20, 30, 50, 100];
  private readonly exportLimit = 5000;

  activePreset: LogDatePreset | '' = 'all';
  timeFrom = '';
  timeTo = '';
  operator = '';
  ipAddress = '';
  message = '';

  rows: LogRowView[] = [];
  total = 0;
  pageSize = 30;
  page = 1;
  loading = false;
  exporting = false;
  error = '';
  expandedKey = '';

  private reqSeq = 0;

  ngOnInit(): void {
    void this.loadLogs(1);
  }

  get avatar(): string {
    return appSettings.defaultAvatar;
  }

  get pages(): number {
    return Math.max(1, Math.ceil(this.total / this.pageSize));
  }

  get payloadCountOnPage(): number {
    return this.rows.filter(r => r.hasData).length;
  }

  get operatorCountOnPage(): number {
    return new Set(this.rows.map(r => r.row.operator?.name).filter(Boolean)).size;
  }

  get ipCountOnPage(): number {
    return new Set(this.rows.map(r => r.row.ipAddress).filter(Boolean)).size;
  }

  get rangeLabel(): string {
    if (!this.timeFrom && !this.timeTo) return this.i18n.translate(this.key + 'preset.all');
    return `${this.timeFrom || '…'} ~ ${this.timeTo || '…'}`;
  }

  get activeChips(): FilterChip[] {
    const t = (k: string) => this.i18n.translate(this.key + k);
    const chips: FilterChip[] = [];
    if (this.timeFrom || this.timeTo) {
      chips.push({ id: 'date', label: `${t('time')}: ${this.timeFrom || '…'} ~ ${this.timeTo || '…'}` });
    }
    if (this.operator.trim()) chips.push({ id: 'operator', label: `${t('operator')}: ${this.operator.trim()}` });
    if (this.ipAddress.trim()) chips.push({ id: 'ipAddress', label: `${t('ip')}: ${this.ipAddress.trim()}` });
    if (this.message.trim()) chips.push({ id: 'message', label: `${t('message')}: ${this.message.trim()}` });
    return chips;
  }

  applyPreset(preset: LogDatePreset): void {
    this.activePreset = preset;
    const now = new Date();
    const today = localDateKey(now);
    if (preset === 'all') {
      this.timeFrom = '';
      this.timeTo = '';
    } else if (preset === 'today') {
      this.timeFrom = today;
      this.timeTo = today;
    } else if (preset === 'last7') {
      const start = new Date(now);
      start.setDate(start.getDate() - 6);
      this.timeFrom = localDateKey(start);
      this.timeTo = today;
    } else if (preset === 'month') {
      this.timeFrom = `${today.slice(0, 7)}-01`;
      this.timeTo = today;
    }
    void this.loadLogs(1);
  }

  setRange({ from, to }: DateRange): void {
    this.timeFrom = from;
    this.timeTo = to;
    this.activePreset = from || to ? '' : 'all';
    void this.loadLogs(1);
  }

  private buildListQuery(offset: number, limit: number): string {
    const qs = buildQueryString({
      operator: this.operator.trim() || undefined,
      ipAddress: this.ipAddress.trim() || undefined,
      message: this.message.trim() || undefined,
      timeFrom: this.timeFrom || undefined,
      timeTo: this.timeTo || undefined,
      sort: '',
      offset,
      limit
    });
    return `logs?${qs}`;
  }

  async loadLogs(targetPage = 1): Promise<ActionResult> {
    const seq = ++this.reqSeq;
    this.page = Math.max(1, targetPage);
    this.loading = true;
    this.error = '';
    this.mark();
    try {
      const offset = (this.page - 1) * this.pageSize;
      const res: any = await this.http.get(this.buildListQuery(offset, this.pageSize));
      if (seq !== this.reqSeq) return 'cancelled';
      const items: LogItem[] = Array.isArray(res?.items) ? res.items : [];
      this.total = Number.isFinite(res?.total) ? res.total : items.length;
      this.rows = items.map((row, idx) => this.toView(row, idx));
      this.expandedKey = '';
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

  private toView(row: LogItem, idx: number): LogRowView {
    const raw = row.data ?? '';
    const hasData = raw.length > 0;
    const formattedJson = hasData ? prettyJson(raw, json) : '';
    return {
      key: `${row.id ?? idx}|${row.time ?? ''}|${idx}`,
      row,
      timeText: formatLocalDateTime(row.time),
      req: parseRequestLine(row.request),
      hasData,
      formattedJson,
      jsonLines: hasData ? formattedJson.split(/\r?\n/).length : 0,
      jsonBytes: hasData ? raw.length : 0
    };
  }

  search(): void {
    void this.loadLogs(1);
  }

  pickOperator(name: string | undefined): void {
    if (!name) return;
    this.operator = this.operator.trim() === name ? '' : name;
    void this.loadLogs(1);
  }

  pickIp(ip: string | undefined): void {
    if (!ip) return;
    this.ipAddress = this.ipAddress.trim() === ip ? '' : ip;
    void this.loadLogs(1);
  }

  clearChip(id: FilterChip['id']): void {
    if (id === 'date') {
      this.timeFrom = '';
      this.timeTo = '';
      this.activePreset = 'all';
    } else if (id === 'operator') {
      this.operator = '';
    } else if (id === 'ipAddress') {
      this.ipAddress = '';
    } else if (id === 'message') {
      this.message = '';
    }
    void this.loadLogs(1);
  }

  resetFilters(): void {
    this.activePreset = 'all';
    this.timeFrom = '';
    this.timeTo = '';
    this.operator = '';
    this.ipAddress = '';
    this.message = '';
    void this.loadLogs(1);
  }

  onPageSizeChange(size: number): void {
    this.pageSize = size;
    void this.loadLogs(1);
  }

  toggleExpand(item: LogRowView): void {
    if (!item.hasData) return;
    this.expandedKey = this.expandedKey === item.key ? '' : item.key;
  }

  copyJson(text: string, event: Event): void {
    event.stopPropagation();
    if (this.clipboard.copy(text)) {
      this.toast.success(this.i18n.translate('shared.notification.success'));
    }
  }

  async exportLogs(): Promise<ActionResult> {
    // 页头和工具栏各有一个导出按钮，避免同时导出两份
    if (!this.total || this.exporting) return 'cancelled';
    this.exporting = true;
    try {
      const res: any = await this.http.get(this.buildListQuery(0, this.exportLimit));
      const items: LogItem[] = Array.isArray(res?.items) ? res.items : [];
      const total = Number.isFinite(res?.total) ? res.total : items.length;
      const headers = [
        this.i18n.translate(this.key + 'time'),
        this.i18n.translate(this.key + 'operator'),
        this.i18n.translate(this.key + 'message'),
        this.i18n.translate(this.key + 'request'),
        this.i18n.translate(this.key + 'ip'),
        this.i18n.translate(this.key + 'data')
      ];
      const dataRows = items.map(r => [
        formatLocalDateTime(r.time),
        r.operator?.name ?? '',
        r.message ?? '',
        r.request ?? '',
        r.ipAddress ?? '',
        r.data ?? ''
      ]);
      return await this.exporter.saveReport(this.i18n.translate(this.key + 'title'), headers, dataRows, total > items.length);
    } catch (e: any) {
      return this.exporter.fail(e);
    } finally {
      this.exporting = false;
    }
  }

  initial(name: string | undefined): string {
    return textInitial(name);
  }

  private mark(): void {
    if (!this.destroyRef.destroyed) {
      this.cdr.markForCheck();
    }
  }
}
