import { ChangeDetectionStrategy, ChangeDetectorRef, Component, inject, OnDestroy, OnInit } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { TranslatePipe } from '@ngx-translate/core';
import { finalize, firstValueFrom, Subscription, timeout } from 'rxjs';
import { ExportService } from '@app/core/services/export.service';
import { webApis } from '@app/core/services/http.service';
import { I18nService } from '@app/core/services/i18n.service';
import { localAlarmTime } from '../alarms/alarm-record-metrics';
import { RMS_TASK_KIND_LABELS, TASK_WAIT_KEY, parseTaskWait, rmsTaskKindLabel } from '../task-center/models/status-meta';

interface RmsTaskHisRow {
  taskNo: number;
  relativeTaskNo: number;
  taskKind: number;
  taskLevel: number;
  startCell: string | null;
  endCell: string | null;
  rmsNo: number;
  /** 999 完成，900 取消，901 人工完成 */
  status: number;
  palletBarcode: string | null;
  remark: string | null;
  jobId: string | null;
  createTime: string | null;
  startTime: string | null;
  endTime: string | null;
}
interface RmsTaskHisPage {
  items: RmsTaskHisRow[];
  total: number;
}

/** 四向车工单记录：已完成和已取消的四向车工单（rms_tasks_his），按结束日期、条码、单号、车号、类型查 */
@Component({
  selector: 'app-rms-task-history',
  standalone: true,
  imports: [TranslatePipe],
  templateUrl: './rms-task-history.component.html',
  styleUrls: ['../alarms/alarms.component.scss', '../alarms/alarm-analysis.component.scss', '../alarms/charge-stats.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class RmsTaskHistoryComponent implements OnInit, OnDestroy {
  private http = inject(HttpClient);
  private change = inject(ChangeDetectorRef);
  private i18n = inject(I18nService);
  private exporter = inject(ExportService);
  private request?: Subscription;
  private readonly exportLimit = 20000;
  readonly key = 'rmsTaskHistory.';
  readonly common = 'alarmAnalysis.';
  readonly pageSize = 20;
  readonly columns = ['endTime', 'status', 'taskNo', 'relativeTaskNo', 'taskKind', 'taskLevel', 'rmsNo', 'palletBarcode',
    'startCell', 'endCell', 'createTime', 'startTime', 'remark', 'jobId'];
  readonly kinds = Object.entries(RMS_TASK_KIND_LABELS).map(([value, label]) => ({ value, label }));
  date = '';
  barcode = '';
  taskNo = '';
  relativeTaskNo = '';
  rmsNo = '';
  kind = '';
  page = 1;
  total = 0;
  rows: RmsTaskHisRow[] = [];
  loading = false;
  exporting = false;
  error = '';

  ngOnInit(): void { this.today(); }
  ngOnDestroy(): void { this.request?.unsubscribe(); }

  get pages(): number { return Math.max(1, Math.ceil(this.total / this.pageSize)); }

  today(): void {
    this.date = localAlarmTime(new Date()).slice(0, 10);
    this.load();
  }

  /** 日期留空查全部；单号、车号只接受数字，其他输入忽略 */
  private read(offset: number, limit: number) {
    const params: Record<string, string> = { sort: '~endTime', offset: String(offset), limit: String(limit) };
    if (this.date) {
      const next = new Date(`${this.date}T00:00:00`);
      next.setDate(next.getDate() + 1);
      params['endTimeFrom'] = `${this.date}T00:00:00`;
      params['endTimeTo'] = localAlarmTime(next).replace(' ', 'T');
    }
    const digits = (v: string) => /^\d+$/.test(v.trim()) ? v.trim() : '';
    if (this.barcode.trim()) params['barcode'] = this.barcode.trim();
    if (digits(this.taskNo)) params['taskNo'] = digits(this.taskNo);
    if (digits(this.relativeTaskNo)) params['relativeTaskNo'] = digits(this.relativeTaskNo);
    if (digits(this.rmsNo)) params['rmsNo'] = digits(this.rmsNo);
    if (this.kind) params['kind'] = this.kind;
    return this.http.get<RmsTaskHisPage>(webApis['default'] + '/api/rmstaskhis', { params });
  }

  load(page = 1): void {
    this.request?.unsubscribe();
    this.page = page;
    this.error = '';
    this.loading = true;
    this.request = this.read((page - 1) * this.pageSize, this.pageSize)
      .pipe(timeout(12000), finalize(() => {
        this.loading = false;
        this.change.markForCheck();
      }))
      .subscribe({
        next: data => {
          if (!Array.isArray(data?.items)) {
            this.error = this.key + 'failed';
            return;
          }
          this.rows = data.items;
          this.total = data.total;
        },
        error: () => this.error = this.key + 'failed'
      });
  }

  /** 后端时间是站点墙钟（不带时区），原样显示到秒 */
  private time(value: string | null): string {
    return value ? value.replace('T', ' ').slice(0, 19) : '';
  }

  cells(x: RmsTaskHisRow): unknown[] {
    return [
      this.time(x.endTime), this.i18n.translate(this.key + (x.status === 900 ? 'cancelled' : x.status === 901 ? 'manualCompleted' : 'completed')), x.taskNo, x.relativeTaskNo > 0 ? x.relativeTaskNo : '', rmsTaskKindLabel(x.taskKind), x.taskLevel,
      x.rmsNo, x.palletBarcode, x.startCell, x.endCell, this.time(x.createTime), this.time(x.startTime), this.remark(x.remark), x.jobId
    ];
  }

  /** 备注里可能是等待原因的代码和参数，按语言翻译；其余原样显示 */
  private remark(text: string | null): string | null {
    const wait = parseTaskWait(text);
    return wait ? this.i18n.translate(TASK_WAIT_KEY + wait.code, wait) : text;
  }

  /** 导出当前条件下的全部记录，不只是本页 */
  async export(): Promise<void> {
    this.exporting = true;
    try {
      const data = await firstValueFrom(this.read(0, this.exportLimit).pipe(timeout(60000)));
      const name = [this.i18n.translate(this.key + 'title'), this.date].filter(Boolean).join('_');
      await this.exporter.save(name, this.columns.map(c => this.i18n.translate(this.key + c)),
        data.items.map(x => this.cells(x)), data.total > data.items.length);
    } catch {
      this.error = this.key + 'failed';
    } finally {
      this.exporting = false;
      this.change.markForCheck();
    }
  }
}
