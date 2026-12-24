import { ChangeDetectionStrategy, ChangeDetectorRef, Component, inject, OnDestroy, OnInit } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { TranslatePipe } from '@ngx-translate/core';
import { finalize, firstValueFrom, Subscription, timeout } from 'rxjs';
import { ExportService } from '@app/core/services/export.service';
import { webApis } from '@app/core/services/http.service';
import { I18nService } from '@app/core/services/i18n.service';
import { localAlarmTime } from '../alarms/alarm-record-metrics';
import { NzInputModule } from 'ng-zorro-antd/input';
import { DateFieldComponent } from '@app/shared/components/date/date-field.component';
import { NzButtonModule } from 'ng-zorro-antd/button';
import { NzIconModule } from 'ng-zorro-antd/icon';
import { NzTooltipModule } from 'ng-zorro-antd/tooltip';
import { ActionButtonComponent, ActionResult } from '@app/shared/components/action-button/action-button.component';
import { RollNumberComponent } from '@app/shared/components/roll-number/roll-number.component';
import { SegmentComponent, SegmentItemDirective } from '@app/shared/components/segment/segment.component';
import { NzPaginationModule } from 'ng-zorro-antd/pagination';

interface ApplyRow {
  applyId: number;
  createTime: string | null;
  device: string | null;
  barcode: string | null;
  type: string | null;
  warehouse: string | null;
  weight: string | null;
  size: string | null;
}
interface ApplyPage {
  items: ApplyRow[];
  total: number;
}

/** 历史申请记录：扫码器每次申请（IO_CONTROL_APPLY_HIS），按申请日期、条码、站台查 */
@Component({
  selector: 'app-apply-history',
  standalone: true,
  imports: [TranslatePipe, NzButtonModule, NzIconModule, NzInputModule, NzTooltipModule, DateFieldComponent, NzPaginationModule, ActionButtonComponent, RollNumberComponent, SegmentComponent, SegmentItemDirective],
  templateUrl: './apply-history.component.html',
  styleUrls: ['./apply-history.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class ApplyHistoryComponent implements OnInit, OnDestroy {
  private http = inject(HttpClient);
  private change = inject(ChangeDetectorRef);
  private i18n = inject(I18nService);
  private exporter = inject(ExportService);
  private request?: Subscription;
  private readonly exportLimit = 20000;
  readonly key = 'applyHistory.';
  readonly common = 'alarmAnalysis.';
  readonly pageSize = 20;
  readonly columns = ['createTime', 'device', 'barcode', 'type', 'warehouse', 'weight', 'size', 'applyId'];
  date = '';
  barcode = '';
  device = '';
  page = 1;
  total = 0;
  rows: ApplyRow[] = [];
  loading = false;
  error = '';

  ngOnInit(): void { this.today(); }
  ngOnDestroy(): void { this.request?.unsubscribe(); }

  get pages(): number { return Math.max(1, Math.ceil(this.total / this.pageSize)); }

  /** 日期正好是今天或留空时选中对应快捷项 */
  get quickDate(): 'today' | 'all' | null {
    if (!this.date) return 'all';
    return this.date === localAlarmTime(new Date()).slice(0, 10) ? 'today' : null;
  }

  today(): void {
    this.date = localAlarmTime(new Date()).slice(0, 10);
    this.load();
  }

  pickQuickDate(value: 'today' | 'all'): void {
    if (value === 'today') return this.today();
    this.date = '';
    this.load();
  }

  /** 日期留空查全部 */
  private read(offset: number, limit: number) {
    const params: Record<string, string> = { sort: '~createTime', offset: String(offset), limit: String(limit) };
    if (this.date) params['date'] = this.date;
    if (this.barcode.trim()) params['barcode'] = this.barcode.trim();
    if (this.device.trim()) params['device'] = this.device.trim();
    return this.http.get<ApplyPage>(webApis['default'] + '/api/applyhis', { params });
  }

  load(page = 1): Promise<ActionResult> {
    this.request?.unsubscribe();
    this.page = page;
    this.error = '';
    this.loading = true;
    let result: ActionResult = 'cancelled';
    let done: (r: ActionResult) => void;
    const settled = new Promise<ActionResult>(resolve => done = resolve);
    this.request = this.read((page - 1) * this.pageSize, this.pageSize)
      .pipe(timeout(12000), finalize(() => {
        this.loading = false;
        this.change.markForCheck();
        done(result);
      }))
      .subscribe({
        next: data => {
          if (!Array.isArray(data?.items)) {
            this.error = this.key + 'failed';
            result = 'failed';
            return;
          }
          result = 'done';
          this.rows = data.items;
          this.total = data.total;
        },
        error: () => {
          result = 'failed';
          this.error = this.key + 'failed';
        }
      });
    return settled;
  }

  cells(x: ApplyRow): unknown[] {
    return [x.createTime, x.device, x.barcode, x.type, x.warehouse, x.weight, x.size, x.applyId];
  }

  /** 导出当前条件下的全部记录，不只是本页 */
  async export(): Promise<ActionResult> {
    try {
      const data = await firstValueFrom(this.read(0, this.exportLimit).pipe(timeout(60000)));
      const name = [this.i18n.translate(this.key + 'title'), this.date].filter(Boolean).join('_');
      return await this.exporter.saveReport(name, this.columns.map(c => this.i18n.translate(this.key + c)),
        data.items.map(x => this.cells(x)), data.total > data.items.length);
    } catch (e) {
      return this.exporter.fail(e);
    }
  }
}
