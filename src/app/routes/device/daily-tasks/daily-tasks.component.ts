import { ChangeDetectionStrategy, ChangeDetectorRef, Component, ElementRef, HostListener, OnDestroy, OnInit, inject } from '@angular/core';
import { firstValueFrom, from, timeout } from 'rxjs';
import { NzButtonModule } from 'ng-zorro-antd/button';
import { NzIconModule } from 'ng-zorro-antd/icon';
import { ActionButtonComponent, ActionResult } from '@app/shared/components/action-button/action-button.component';
import { DateFieldComponent } from '@app/shared/components/date/date-field.component';
import { HttpService } from '@app/core/services/http.service';
import { I18nService } from '@app/core/services/i18n.service';

interface DailySummary {
  date: string;
  siteToday: string;
  siteOffset: string;
  manualSimulation: boolean;
  counts: { inbound: number; outbound: number; relocation: number; other: number; total: number };
}

@Component({
  standalone: true,
  selector: 'app-daily-tasks',
  imports: [NzButtonModule, NzIconModule, ActionButtonComponent, DateFieldComponent],
  templateUrl: './daily-tasks.component.html',
  styleUrls: ['./daily-tasks.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class DailyTasksComponent implements OnInit, OnDestroy {
  summary: DailySummary | null = null;
  busy = false;
  failed = false;
  selected = '';
  today = '';
  expanded = false;
  private timer?: ReturnType<typeof setTimeout>;
  private run = 0;
  private readonly host = inject(ElementRef<HTMLElement>);

  toggle(): void {
    this.expanded = !this.expanded;
  }

  @HostListener('document:pointerdown', ['$event'])
  onOutsidePointer(e: PointerEvent): void {
    // 日期面板挂在浮层容器里，选日期不算点到外面
    const target = e.target as Element;
    if (this.expanded && !this.host.nativeElement.contains(target) && !target.closest?.('.ant-picker-dropdown')) {
      this.expanded = false;
    }
  }

  @HostListener('document:keydown.escape')
  onEscape(): void {
    this.expanded = false;
  }

  get shortDate(): string {
    return this.selected ? this.selected.slice(5).replace('-', '/') : '';
  }

  private schedule(): void {
    this.timer = setTimeout(() => {
      if (document.hidden || !this.host.nativeElement.isConnected || !this.host.nativeElement.getClientRects().length) {
        this.schedule();
        return;
      }
      void this.refresh();
    }, 60000);
  }

  constructor(private http: HttpService, private i18n: I18nService, private cd: ChangeDetectorRef) {}

  get en(): boolean { return this.i18n.current?.toLowerCase().startsWith('en') ?? false; }

  ngOnInit(): void { void this.refresh(); }
  ngOnDestroy(): void { ++this.run; clearTimeout(this.timer); }

  choose(date: string): void {
    this.selected = date === this.today ? '' : date;
    this.summary = null;
    void this.refresh();
  }

  shift(days: number): void {
    const current = this.selected || this.today;
    if (!current) return;
    // UTC here is calendar arithmetic only, never the user's time zone.
    const value = new Date(current + 'T00:00:00Z');
    value.setUTCDate(value.getUTCDate() + days);
    const date = value.toISOString().slice(0, 10);
    if (date >= '1753-01-01' && date <= this.today) this.choose(date);
  }

  /** 手动刷新：结果显示在按钮上；自动轮询仍直接走 refresh */
  readonly manualRefresh = async (): Promise<ActionResult> => {
    await this.refresh();
    return this.failed ? 'failed' : 'done';
  };

  async refresh(): Promise<void> {
    const seq = ++this.run;
    const requested = this.selected;
    clearTimeout(this.timer);
    this.busy = true;
    this.failed = false;
    this.cd.markForCheck();
    try {
      const response = await firstValueFrom(from(this.http.get('control/daily',
        requested ? { date: requested } : undefined)).pipe(timeout(15000))) as DailySummary;
      if (this.run !== seq) return;
      const c = response?.counts;
      if (!c || ![c.inbound, c.outbound, c.relocation, c.other, c.total].every(n => Number.isSafeInteger(n) && n >= 0)
          || c.inbound + c.outbound + c.relocation + c.other !== c.total
          || !/^\d{4}-\d{2}-\d{2}$/.test(response.siteToday)
          || !/^[+-]\d{2}:\d{2}$/.test(response.siteOffset)
          || response.date !== (requested || response.siteToday) || typeof response.manualSimulation !== 'boolean')
        throw new Error('Invalid daily aggregate');
      this.summary = response;
      this.today = response.siteToday;
    } catch {
      if (this.run !== seq) return;
      this.failed = true;
      this.summary = null;
    } finally {
      if (this.run === seq) {
        this.busy = false;
        this.cd.markForCheck();
        if (!requested && !this.failed) this.schedule();
      }
    }
  }
}
