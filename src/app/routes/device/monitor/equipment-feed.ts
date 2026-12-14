import { HttpClient } from '@angular/common/http';
import { Subscription, timeout } from 'rxjs';
import { EquipmentFrame, EquipmentReceiver, equipmentTtlMs } from './equipment-telemetry';

/** Optional, same-origin, read-only feed. Uses the registered native RCS interceptors. */
export class EquipmentFeed {
  private readonly receiver = new EquipmentReceiver();
  private request?: Subscription;
  private poll?: number;
  private expiry?: number;
  private stopped = false;
  constructor(private http: HttpClient, private visible: () => boolean,
              private paint: (frame: EquipmentFrame) => void) {}

  start(): void {
    document.addEventListener('visibilitychange', this.restart);
    this.restart();
  }

  stop(): void {
    this.stopped = true;
    document.removeEventListener('visibilitychange', this.restart);
    this.restart();
  }

  readonly restart = (): void => {
    window.clearTimeout(this.poll);
    window.clearTimeout(this.expiry);
    this.request?.unsubscribe();
    this.paint({});
    if (!this.stopped && !document.hidden && this.visible()) this.read();
  };

  private readonly read = (): void => {
    if (this.stopped || document.hidden || !this.visible()) return;
    const started = performance.now();
    this.request = this.http.get<unknown>('/api/sim/equipment')
      .pipe(timeout(equipmentTtlMs))
      .subscribe({
        next: value => {
          if (this.stopped || document.hidden || !this.visible()) return;
          const frame = this.receiver.accept(value, started, performance.now());
          window.clearTimeout(this.expiry);
          this.paint(frame || {});
          if (frame) {
            this.expiry = window.setTimeout(() => this.paint({}),
              Math.max(0, frame['15001'].expiresMs - performance.now()));
          }
          this.poll = window.setTimeout(this.read, frame ? 250 : 1500);
        },
        error: e => {
          window.clearTimeout(this.expiry);
          this.paint({});
          // No modal storm or retries on denied/absent routes.
          if (![400, 401, 403, 404, 405, 419, 428].includes(e.status)) {
            this.poll = window.setTimeout(this.read, 5000);
          }
        }
      });
  };
}
