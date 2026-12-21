import { DestroyRef, Injectable, NgZone, inject, signal } from '@angular/core';
import { KernelTaskApi } from '../api/kernel-task.api';
import { problem } from '../models/flow.model';
import type { KernelDeviceTaskItem } from '../models/task-center.models';

const POLL_MS = 5000;

/** 四向车指令页：只列 device_task 里未结束的指令，定时刷新；可按车号、作业号过滤。历史在“四向车指令记录”页。 */
@Injectable()
export class ShuttleCommandStore {
  private readonly destroyRef = inject(DestroyRef);
  private readonly api = inject(KernelTaskApi);
  private readonly zone = inject(NgZone);

  private alive = true;
  private seq = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;

  readonly limit = 200;
  readonly vehicle = signal('');
  readonly jobId = signal('');
  readonly items = signal<KernelDeviceTaskItem[]>([]);
  readonly loading = signal(true);
  readonly supported = signal(true);
  readonly error = signal('');

  constructor() {
    const onVisibility = () => {
      if (!document.hidden && this.alive) void this.refresh();
    };
    document.addEventListener('visibilitychange', onVisibility);
    this.destroyRef.onDestroy(() => {
      this.alive = false;
      this.seq++;
      if (this.timer) clearTimeout(this.timer);
      document.removeEventListener('visibilitychange', onVisibility);
    });
    void this.refresh();
  }

  setFilters(patch: { vehicle?: string; jobId?: string }): void {
    if (patch.vehicle !== undefined) this.vehicle.set(patch.vehicle);
    if (patch.jobId !== undefined) this.jobId.set(patch.jobId);
    void this.refresh();
  }

  async refresh(): Promise<void> {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    const seq = ++this.seq;
    const current = () => this.alive && seq === this.seq;
    const vehicle = this.vehicle().trim();
    this.loading.set(true);
    try {
      const res = await this.api.fetchDeviceTasks({
        history: false,
        rmsId: /^\d+$/.test(vehicle) ? Number(vehicle) : null,
        jobId: this.jobId().trim() || null,
        limit: this.limit
      });
      if (!current()) return;
      this.supported.set(res.supported);
      // 刚结束、还没归档的也在实时表里，这页不显示
      this.items.set(res.items.filter(x => x.active));
      this.error.set('');
    } catch (err) {
      if (current()) this.error.set(problem(err, false));
    } finally {
      if (current()) {
        this.loading.set(false);
        this.scheduleNext();
      }
    }
  }

  private scheduleNext(): void {
    // 轮询定时器放在 zone 外：回调里只更新 signal，不触发整页变更检测。
    this.timer = this.zone.runOutsideAngular(() => setTimeout(() => {
      this.timer = null;
      if (!this.alive) return;
      if (document.hidden) {
        this.scheduleNext();
        return;
      }
      void this.refresh();
    }, POLL_MS));
  }
}
