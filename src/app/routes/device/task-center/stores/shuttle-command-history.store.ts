import { DestroyRef, Injectable, inject, signal } from '@angular/core';
import { KernelTaskApi } from '../api/kernel-task.api';
import { problem } from '../models/flow.model';
import type { KernelDeviceTaskItem } from '../models/task-center.models';

/** 四向车指令记录页：只查历史表 device_task_his，手动刷新，可按车号、作业号过滤。 */
@Injectable()
export class ShuttleCommandHistoryStore {
  private readonly destroyRef = inject(DestroyRef);
  private readonly api = inject(KernelTaskApi);

  private alive = true;
  private seq = 0;

  readonly limit = 200;
  readonly vehicle = signal('');
  readonly jobId = signal('');
  readonly items = signal<KernelDeviceTaskItem[]>([]);
  readonly loading = signal(true);
  readonly supported = signal(true);
  readonly error = signal('');

  constructor() {
    this.destroyRef.onDestroy(() => {
      this.alive = false;
      this.seq++;
    });
    void this.refresh();
  }

  setFilters(patch: { vehicle?: string; jobId?: string }): void {
    if (patch.vehicle !== undefined) this.vehicle.set(patch.vehicle);
    if (patch.jobId !== undefined) this.jobId.set(patch.jobId);
    void this.refresh();
  }

  async refresh(): Promise<void> {
    const seq = ++this.seq;
    const current = () => this.alive && seq === this.seq;
    const vehicle = this.vehicle().trim();
    this.loading.set(true);
    try {
      const res = await this.api.fetchDeviceTasks({
        history: true,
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
      if (current()) this.loading.set(false);
    }
  }
}
