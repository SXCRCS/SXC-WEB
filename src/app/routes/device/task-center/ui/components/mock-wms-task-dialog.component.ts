import { ChangeDetectionStrategy, Component, Input, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TranslatePipe } from '@ngx-translate/core';
import { NzAlertModule } from 'ng-zorro-antd/alert';
import { NzButtonModule } from 'ng-zorro-antd/button';
import { NzIconModule } from 'ng-zorro-antd/icon';
import { NzInputModule } from 'ng-zorro-antd/input';
import { NzModalRef } from 'ng-zorro-antd/modal';
import { NzRadioModule } from 'ng-zorro-antd/radio';
import { NzSelectModule } from 'ng-zorro-antd/select';
import { I18nService } from '@app/core/services/i18n.service';
import { ToastService } from '@app/core/services/toast.service';
import {
  MockWmsLayer,
  MockWmsPickStrategy,
  MockWmsPlan,
  MockWmsTaskDialogData,
  MockWmsTaskDraft,
  MockWmsTaskType,
  toWmsNode
} from '../../models/mock-wms-task.model';

/** yyMMddHHmmss */
function timeStamp(): string {
  const now = new Date();
  return [now.getFullYear() % 100, now.getMonth() + 1, now.getDate(), now.getHours(), now.getMinutes(), now.getSeconds()]
    .map(n => String(n).padStart(2, '0'))
    .join('');
}

/** 模拟 WMS 下出入库单。站台和货位由后端选，这里按给的先后一单一单发 */
@Component({
  selector: 'app-mock-wms-task-dialog',
  standalone: true,
  imports: [FormsModule, TranslatePipe, NzAlertModule, NzButtonModule, NzIconModule, NzInputModule, NzRadioModule, NzSelectModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './mock-wms-task-dialog.component.html',
  styleUrl: './mock-wms-task-dialog.component.scss'
})
export class MockWmsTaskDialogComponent implements OnInit, OnDestroy {
  private readonly modal = inject(NzModalRef);
  private readonly toast = inject(ToastService);
  private readonly i18n = inject(I18nService);

  @Input() data!: MockWmsTaskDialogData;

  readonly strategies: MockWmsPickStrategy[] = ['lane', 'spread', 'random'];
  readonly intervals = [0, 300, 1000, 2000, 5000];

  readonly view = signal<MockWmsLayer | null>(null);
  readonly loading = signal(false);
  readonly loadFailed = signal(false);
  readonly planning = signal(false);
  readonly sending = signal(false);
  readonly notice = signal('');
  readonly drafts = signal<MockWmsTaskDraft[]>([]);
  readonly stationGroups = signal<{ label: string; codes: string[] }[]>([]);

  readonly emptySlots = computed(() => this.view()?.slots.filter(s => !s.loaded && !s.busy) ?? []);
  readonly loadedSlots = computed(() => this.view()?.slots.filter(s => s.loaded && !s.busy) ?? []);
  readonly busyCount = computed(() => this.view()?.slots.filter(s => s.busy).length ?? 0);
  readonly bays = computed(() => [...new Set(this.view()?.slots.map(s => s.bay))].sort((a, b) => a - b));
  readonly remaining = computed(() => this.drafts().filter(d => d.status !== 'ok'));
  readonly started = computed(() => this.drafts().some(d => d.status !== 'pending'));

  taskType: MockWmsTaskType = 1;
  layer = 1;
  stations: string[] = [];
  customStationInput = '';
  starts: string[] = [];
  ends: string[] = [];

  batchCount = 5;
  bay: number | null = null;
  strategy: MockWmsPickStrategy = 'lane';

  intervalMs = 300;
  priority = 0;
  whArea = '';
  taskIdPrefix = 'SIM';
  barcodePrefix = 'P';
  batchNo = 'SIM-BATCH';
  materialCode = 'SIM-MAT';
  materialName = 'SIM-MAT';

  private customStations: string[] = [];
  private loadSeq = 0;
  private planSeq = 0;
  private stopped = false;
  private wake: (() => void) | null = null;

  ngOnInit(): void {
    this.layer = this.data.defaultLayer;
    this.whArea = this.data.defaultWhArea;
    void this.onLayerChange();
  }

  ngOnDestroy(): void {
    this.stop();
  }

  async onLayerChange(): Promise<void> {
    this.bay = null;
    this.clearSlots();
    await this.load();
    this.resetStations();
  }

  onTypeChange(): void {
    this.clearSlots();
    this.resetStations();
  }

  /** 货位变了，已经选好还没发的也要按新的货位重排 */
  async reload(): Promise<void> {
    await this.load();
    if (!this.started()) this.onManualChange();
  }

  addCustomStation(): void {
    const code = this.customStationInput.trim();
    this.customStationInput = '';
    if (!code || this.stations.includes(code)) return;
    if (!this.stationGroups().some(g => g.codes.includes(code))) {
      this.customStations.push(code);
      this.groupStations();
    }
    this.stations = [...this.stations, code];
    this.onManualChange();
  }

  autoPick(): void {
    void this.plan(false);
  }

  onManualChange(): void {
    if (this.starts.length || this.ends.length) void this.plan(true);
    else this.clearSlots();
  }

  clearSlots(): void {
    this.planSeq++;
    this.planning.set(false);
    this.starts = [];
    this.ends = [];
    this.notice.set('');
    this.drafts.set([]);
  }

  removeDraft(row: MockWmsTaskDraft): void {
    this.starts = this.starts.filter(c => c !== row.start);
    this.ends = this.ends.filter(c => c !== row.end);
    this.onManualChange();
  }

  /** 给还没发过的单编号 */
  numberDrafts(): void {
    const stamp = timeStamp();
    this.drafts.update(list => list.map((d, i) => {
      if (d.status !== 'pending') return d;
      const no = `${stamp}-${String(i + 1).padStart(3, '0')}`;
      return { ...d, taskId: `${this.taskIdPrefix.trim()}-${no}`, containerCode: `${this.barcodePrefix.trim()}-${no}` };
    }));
  }

  /** 按选好的先后发。有一单没成就停：后面的先放进去，会把它的位置堵成空洞。没成的用原任务号重发，不会重复建单 */
  async submit(): Promise<void> {
    this.stopped = false;
    this.sending.set(true);
    let failed = false;
    for (const [i, row] of this.drafts().entries()) {
      if (row.status === 'ok') continue;
      if (this.stopped || failed) break;
      this.patchDraft(i, { status: 'sending', message: undefined });
      const result = await this.data.submitOne({
        priority: Number(this.priority) || 0,
        tasks: [{
          taskId: row.taskId,
          taskType: this.taskType,
          whArea: this.whArea.trim(),
          startNode: toWmsNode(row.start),
          endNode: toWmsNode(row.end),
          containerCode: row.containerCode,
          batchNo: this.batchNo.trim(),
          materialCode: this.materialCode.trim(),
          materialName: this.materialName.trim()
        }]
      });
      failed = !result.ok;
      this.patchDraft(i, { status: result.ok ? 'ok' : 'fail', message: result.msg });
      if (!failed && this.remaining().length > 0) await this.pause();
    }
    this.sending.set(false);

    const left = this.remaining();
    const params = { ok: this.drafts().length - left.length, left: left.length };
    if (failed) this.toast.fail(this.i18n.translate('wmsSimulation.stoppedByFailure', params));
    else if (left.length) this.toast.warn(this.i18n.translate('wmsSimulation.stopped', params));
    else this.toast.success(this.i18n.translate('wmsSimulation.done', params));

    const codes = new Set(left.flatMap(d => [d.start, d.end]));
    this.starts = this.starts.filter(c => codes.has(c));
    this.ends = this.ends.filter(c => codes.has(c));
    this.data.onSubmitted();
    await this.load();
  }

  stop(): void {
    this.stopped = true;
    this.wake?.();
  }

  close(): void {
    this.modal.close();
  }

  private async load(): Promise<void> {
    const seq = ++this.loadSeq;
    this.loading.set(true);
    try {
      const view = await this.data.loadLayer(this.layer);
      if (seq !== this.loadSeq) return;
      this.view.set(view);
      this.layer = view.layer;
      this.loadFailed.set(false);
    } catch {
      if (seq === this.loadSeq) this.loadFailed.set(true);
    } finally {
      if (seq === this.loadSeq) this.loading.set(false);
    }
  }

  private async plan(manual: boolean): Promise<void> {
    const seq = ++this.planSeq;
    const count = Math.min(50, Math.max(1, Math.floor(Number(this.batchCount)) || 1));
    this.batchCount = count;
    this.planning.set(true);
    try {
      const plan = await this.data.plan({
        layer: this.layer,
        type: this.taskType,
        manual,
        count,
        strategy: this.strategy,
        bay: this.bay,
        stations: this.taskType === 3 ? [] : this.stations,
        starts: this.starts,
        ends: this.ends
      });
      if (seq !== this.planSeq) return;
      this.starts = plan.starts;
      this.ends = plan.ends;
      this.notice.set(this.describe(plan, manual ? null : count));
      this.drafts.set(plan.tasks.map(t => ({ ...t, taskId: '', containerCode: '', status: 'pending' })));
      this.numberDrafts();
    } catch {
      if (seq !== this.planSeq) return;
      this.notice.set(this.i18n.translate('wmsSimulation.planFailed'));
      this.drafts.set([]);
    } finally {
      if (seq === this.planSeq) this.planning.set(false);
    }
  }

  /** @param wanted 自动选时要的单数 */
  private describe(plan: MockWmsPlan, wanted: number | null): string {
    if (plan.skipped.length) return this.i18n.translate(plan.conflict ? 'wmsSimulation.skippedConflict' : 'wmsSimulation.skipped', { cells: plan.skipped.join('、') });
    const found = this.taskType === 2 ? plan.starts.length : plan.ends.length;
    return wanted != null && found < wanted ? this.i18n.translate(plan.conflict ? 'wmsSimulation.shortConflict' : 'wmsSimulation.short', { count: found }) : '';
  }

  private resetStations(): void {
    this.customStations = [];
    this.groupStations();
    this.stations = this.stationGroups()[0]?.codes.slice(0, 1) ?? [];
  }

  private groupStations(): void {
    const all = (this.taskType === 1 ? this.view()?.inbound : this.view()?.outbound) ?? [];
    this.stationGroups.set([
      { label: 'wmsSimulation.directStations', codes: all.filter(s => s.direct).map(s => s.code) },
      { label: 'wmsSimulation.lineStations', codes: all.filter(s => !s.direct).map(s => s.code) },
      { label: 'wmsSimulation.customStations', codes: [...this.customStations] }
    ].filter(g => g.codes.length > 0));
  }

  private patchDraft(index: number, patch: Partial<MockWmsTaskDraft>): void {
    this.drafts.update(list => list.map((d, i) => (i === index ? { ...d, ...patch } : d)));
  }

  /** 两单之间的间隔，点停止时立即结束 */
  private pause(): Promise<void> {
    return new Promise(resolve => {
      const timer = setTimeout(() => this.wake?.(), this.intervalMs);
      this.wake = () => {
        clearTimeout(timer);
        this.wake = null;
        resolve();
      };
    });
  }
}
