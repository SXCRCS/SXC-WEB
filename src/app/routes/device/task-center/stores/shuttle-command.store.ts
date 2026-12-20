import { DestroyRef, Injectable, NgZone, inject, signal } from '@angular/core';
import { KernelTaskApi } from '../api/kernel-task.api';
import { problem } from '../models/flow.model';
import type { KernelDeviceTaskItem } from '../models/task-center.models';

const POLL_MS = 5000;

/** 四向车指令页：实时（device_task，定时刷新）或历史（device_task_his，手动刷新），可按车号、作业号过滤。 */
@Injectable()
export class ShuttleCommandStore {
  private readonly destroyRef = inject(DestroyRef);
  private readonly api = inject(KernelTaskApi);
  private readonly zone = inject(NgZone);

  private alive = true;
  private seq = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;

  readonly limit = 200;
  readonly history = signal(false);
  readonly vehicle = signal('');
  readonly jobId = signal('');
  readonly items = signal<KernelDeviceTaskItem[]>([]);
  readonly loading = signal(true);
  readonly supported = signal(true);
  readonly error = signal('');

  constructor() {
    const onVisibility = () => {
      if (!document.hidden && this.alive && !this.history()) void this.refresh();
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

  setFilters(patch: { history?: boolean; vehicle?: string; jobId?: string }): void {
    if (patch.history !== undefined) this.history.set(patch.history);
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
        history: this.history(),
        rmsId: /^\d+$/.test(vehicle) ? Number(vehicle) : null,
        jobId: this.jobId().trim() || null,
        limit: this.limit
      });
      if (!current()) return;
      this.supported.set(res.supported);
      this.items.set(res.items);
      this.error.set('');
    } catch (err) {
      if (current()) this.error.set(problem(err, false));
    } finally {
      if (current()) {
        this.loading.set(false);
        if (!this.history()) this.scheduleNext();
      }
    }
  }

  private scheduleNext(): void {
    // 轮询定时器放在 zone 外：回调里只更新 signal，不触发整页变更检测。
    this.timer = this.zone.runOutsideAngular(() => setTimeout(() => {
      this.timer = null;
      if (!this.alive || this.history()) return;
      if (document.hidden) {
        this.scheduleNext();
        return;
      }
      void this.refresh();
    }, POLL_MS));
  }
}
