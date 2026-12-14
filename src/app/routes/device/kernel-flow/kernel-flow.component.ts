import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, OnDestroy, OnInit, ViewChild, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { finalize } from 'rxjs';
import { DialogService } from '@app/core/services/dialog.service';
import { AttentionLink } from '../attention/attention-link';
import { FlowApi } from './flow.api';
import { Flow, FlowSnapshot, FlowStep, Source, originLabels, activeNode, canRecover, estimate, kindLabel, problem, stamp, statusLabel, stepLabels, tone } from './flow.model';

@Component({
  selector: 'app-kernel-flow',
  standalone: true,
  templateUrl: './kernel-flow.component.html',
  styleUrls: ['./kernel-flow.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class KernelFlowComponent implements OnInit, OnDestroy {
  readonly links = inject(AttentionLink);
  private targeted?:{source:Source;id:string;currentOnly?:boolean};
  private currentOnly = signal(false);
  private activateTarget(){
    if (!this.targeted || this.reading() || this.sending() || this.prompt()) return;
    const target=this.targeted;this.targeted=undefined;
    this.source.set(target.source);this.filter.set('All');this.query.set('');
    this.snapshot.set(null);this.error.set('');this.receipt.set(null);
    this.currentOnly.set(!!target.currentOnly);
    this.selected.set(target.id);this.inspected.set(null);this.expanded.set(false);
    this.old.set(true);this.refresh();
  }

  private readonly api = inject(FlowApi);
  private readonly alerts = inject(DialogService);
  private readonly host = inject(ElementRef<HTMLElement>);
  private readonly destroy = inject(DestroyRef);
  @ViewChild('confirmation') confirmation!: ElementRef<HTMLDialogElement>;
  @ViewChild('track') track?: ElementRef<HTMLElement>;

  readonly stamp = stamp;
  readonly kind = kindLabel;
  readonly status = statusLabel;
  readonly tone = tone;
  readonly node = activeNode;
  readonly labels = stepLabels;
  readonly eta = estimate;
  readonly source = signal<Source>('business');
  readonly origins = originLabels;
  readonly groups: {key: Source; name: string}[] = [
    {key:'business',name:'自动业务'}, {key:'manual',name:'手动任务'}
  ];
  readonly filters = computed(() => this.source() === 'business' ? [
    { id:'All', name:'全部' }, { id:'Attention', name:'待处理' }, { id:'Incomplete', name:'关联待核' }
  ] : this.source() === 'manual' ? [
    { id:'All', name:'全部' }, { id:'Attention', name:'待处理' }
  ] : [
    { id:'All', name:'全部' }, { id:'Live', name:'实时' },
    { id:'Attention', name:'待处理' }, { id:'History', name:'历史' }
  ]);

  readonly snapshot = signal<FlowSnapshot | null>(null);
  readonly items = computed(() => this.snapshot()?.items ?? []);
  readonly query = signal('');
  readonly compact = signal(false);
  readonly listPreference = signal<boolean | null>(null);
  readonly listOpen = computed(() => this.listPreference() ?? !this.compact());
  @ViewChild('listButton') listButton?: ElementRef<HTMLButtonElement>;
  @ViewChild('listSearch') listSearch?: ElementRef<HTMLInputElement>;
  @ViewChild('inspector') inspector?: ElementRef<HTMLElement>;
  private sizeObserver?: ResizeObserver;
  private frame?: number;

  readonly filter = signal('All');
  readonly selected = signal<string | null>(null);
  readonly inspected = signal<string | null>(null);
  readonly expanded = signal(false);
  readonly reading = signal(false);
  readonly sending = signal(false);
  readonly error = signal('');
  readonly paused = signal(false);
  readonly old = signal(true);
  readonly reason = signal('');
  readonly prompt = signal<Flow | null>(null);
  readonly receipt = signal<{id:string; text:string; ok:boolean} | null>(null);
  private readonly submitted = new Set<string>();
  private timer?: ReturnType<typeof setInterval>;
  private expiry?: ReturnType<typeof setTimeout>;
  private readAt = 0;
  private invalid = false;

  readonly visible = computed(() => {
    const scope = this.filter();
    const q = this.query().trim().toLowerCase();
    return this.items().filter(f => (scope === 'All' || scope === f.scope ||
      (scope === 'Incomplete' && f.scope === 'Business' && f.linkState !== 'Verified') ||
      (scope === 'Attention' && ['error','hold'].includes(tone(f)))) &&
      (!q || [f.flowId, f.requestId, f.jobId, f.routeId, f.assignedVehicle, f.currentCell, f.destination,
        f.source, f.kind, kindLabel(f), f.status, statusLabel(f), ...(f.blocker?.blockerIds ?? [])]
        .some(v => v != null && String(v).toLowerCase().includes(q))));
  });

  readonly selectedFlow = computed(() => this.selected() == null ? this.visible()[0] :
    this.visible().find(f => f.flowId === this.selected() && (!this.currentOnly() || f.originTable === 'IO_CONTROL')));
  readonly chosenStep = computed(() => {
    const f = this.selectedFlow();
    return f && (f.steps.find(n => n.id === this.inspected()) || activeNode(f) || f.steps[0]);
  });

  // 只绘制本次快照内有依据的阶段；分支锚点不根据车号或距离猜测。
  readonly diagram = computed(() => {
    const f = this.selectedFlow();
    if (!f) return null;
    const current = activeNode(f);
    const count = f.steps.length;
    const index = current ? f.steps.indexOf(current) : -1;
    const anchored = index >= 0 && !!current && ['Waiting','Error','Current'].includes(current.state);
    const origin = anchored ? (index + .5) * 1000 / count : 500;
    // 线坐标与下方车辆的百分比列共享同一归一化宽度。多于三辆时合并尾项，展开可查全量。
    const ids = f.blocker?.blockerIds ?? [];
    const branches = ids.length <= 3 ? ids.map(String) : [String(ids[0]),String(ids[1]),'另 ' + (ids.length - 2) + ' 辆'];
    // 窄屏长流程把分支放在当前节点附近。共同主干只画一次，独立竖线不穿过车号。
    const margin = Math.min(500, 1000 * 212 / Math.max(1, count * 104));
    const center = Math.min(1000 - margin, Math.max(margin, origin));
    const links = branches.map((label, i) => {
      const x = 500 + (i - (branches.length - 1) / 2) * (branches.length === 3 ? 330 : 480);
      return { label, x: x / 10, path: 'M' + x + ' 17V42' };
    });
    const trunk = links.length < 2 ? 'M500 0V17' :
      'M500 0V17M' + (links[0].x * 10) + ' 17H' + (links.at(-1)!.x * 10);
    return {current, count, anchored, links, trunk, center: center / 10,
      stem:'M' + origin + ' 0 C' + origin + ' 46 ' + center + ' 18 ' + center + ' 64'};
  });

  switchSource(key: Source): void {
    if (key === this.source() || this.sending() || this.prompt() || this.reading()) return;
    this.source.set(key);
    this.snapshot.set(null);
    this.receipt.set(null);
    this.error.set('');
    this.old.set(true);
    this.query.set('');
    this.filter.set('All');
    this.choose(null);
    this.refresh();
  }

  ngOnInit(): void {
    if (typeof ResizeObserver !== 'undefined') {
      this.sizeObserver = new ResizeObserver(entries => {
        const width = entries[0]?.contentRect.width;
        if (!width || this.invalid) return;
        const small = width < 910;
        if (this.compact() !== small) {
          this.compact.set(small);
          this.listPreference.set(null);
        }
        this.afterPaint(() => this.centerStep(false));
      });
      this.sizeObserver.observe(this.host.nativeElement);
    }
    if (!this.links.bind(['flow'],this.destroy,target=>{
      this.targeted=target;
      this.activateTarget();
    })) this.refresh();
    this.timer = setInterval(() => {
      // 应用会缓存路由；隐藏页不再轮询，也不因网络错误重复弹窗。
      if (!this.paused() && !this.prompt() && !this.error() && !document.hidden && this.host.nativeElement.isConnected) {
        this.refresh();
      }
    }, 5000);
  }

  ngOnDestroy(): void {
    this.invalid = true;
    this.sizeObserver?.disconnect();
    if (this.frame !== undefined) cancelAnimationFrame(this.frame);
    clearInterval(this.timer);
    clearTimeout(this.expiry);
    this.confirmation?.nativeElement.close();
  }

  refresh(manual = false): void {
    if (this.reading() || this.sending() || this.invalid) return;
    this.reading.set(true);
    this.api.snapshot(this.source()).pipe(takeUntilDestroyed(this.destroy), finalize(() => {
      this.reading.set(false);
      if(this.targeted && !this.invalid) this.activateTarget();
    })).subscribe({
      next: data => {
        const initial = !this.items().length;
        this.snapshot.set(data);
        if (initial && data.items.length) this.afterPaint(() => this.centerStep(false));
        if (!this.selected() && this.visible().length) this.selected.set(this.visible()[0].flowId);
        this.error.set('');
        this.readAt = Date.now();
        this.old.set(false);
        clearTimeout(this.expiry);
        this.expiry = setTimeout(() => this.old.set(true), 15000);
      },
      error: e => {
        const message = problem(e);
        this.error.set(message);
        this.old.set(true);
        if ([401,403,419,428].includes(e?.status)) {
          this.snapshot.set(null);
          this.selected.set(null);
          this.receipt.set(null);
          this.dismiss();
        } else if (manual && ![0,500,555].includes(e?.status)) this.alerts.actionAlert(message);
      }
    });
  }

  private afterPaint(action: () => void): void {
    if (this.frame !== undefined) cancelAnimationFrame(this.frame);
    this.frame = requestAnimationFrame(() => {
      this.frame = undefined;
      if (!this.invalid) action();
    });
  }

  toggleList(): void {
    const open = !this.listOpen();
    this.listPreference.set(open);
    this.afterPaint(() => {
      if (open) this.listSearch?.nativeElement.focus({ preventScroll: true });
      else this.listButton?.nativeElement.focus({ preventScroll: true });
    });
  }

  openFlow(id: string): void {
    this.choose(id);
    const small = this.compact();
    if (small) this.listPreference.set(false);
    this.afterPaint(() => this.centerStep(small));
  }

  toggleInspector(): void {
    this.expanded.set(!this.expanded());
    if (this.expanded()) this.showInspector();
  }

  private showInspector(): void {
    this.afterPaint(() => this.inspector?.nativeElement.scrollIntoView?.({block: 'nearest'}));
  }

  choose(id: string | null): void {
    this.currentOnly.set(false);
    this.selected.set(id ?? this.visible()[0]?.flowId ?? null);
    this.inspected.set(null);
    this.expanded.set(false);
    if (this.track) this.track.nativeElement.scrollLeft = 0;
    this.afterPaint(() => this.centerStep(false));
  }

  inspect(step: FlowStep, button: HTMLElement): void {
    this.inspected.set(step.id);
    this.expanded.set(true);
    button.scrollIntoView?.({block: 'nearest', inline: 'nearest'});
    this.showInspector();
  }

  focusActive(): void {
    this.inspected.set(null);
    this.centerStep(true);
  }

  private centerStep(focus: boolean): void {
    const viewport = this.track?.nativeElement;
    const active = viewport?.querySelector<HTMLElement>('[aria-current="step"]');
    if (viewport && active && viewport.scrollWidth > viewport.clientWidth) {
      const marker = active.getBoundingClientRect();
      const outer = viewport.getBoundingClientRect();
      viewport.scrollLeft += marker.left + marker.width / 2 - outer.left - outer.width / 2;
    }
    if (focus) {
      const target = active || viewport || this.listButton?.nativeElement;
      target?.scrollIntoView?.({block: 'nearest', inline: 'nearest'});
      target?.focus({preventScroll:true});
    }
  }

  private key(f: Flow): string { return JSON.stringify([f.flowId, f.assignedVehicle, f.requestId, f.recovery.revision]); }
  offered(f: Flow): boolean { return this.source() === 'manual' && canRecover(this.snapshot(), f); }
  enabled(f: Flow): boolean {
    const latest = this.selectedFlow();
    return !this.invalid && !this.old() && !this.error() && !this.sending() && !this.reading() &&
      this.offered(f) && !!latest && this.offered(latest) && this.key(f) === this.key(latest) &&
      !this.submitted.has(this.key(f)) && Date.now() >= this.readAt && Date.now() - this.readAt < 15000;
  }
  validReason(): boolean {
    const value = this.reason().trim();
    return value.length >= 2 && value.length <= 160 && !/[\u0000-\u001f\u007f-\u009f]/.test(this.reason());
  }

  request(f: Flow): void {
    if (!this.enabled(f)) return;
    this.prompt.set(f);
    this.reason.set('');
    this.confirmation.nativeElement.showModal();
  }
  dismiss(): void {
    if (this.sending()) return;
    this.confirmation.nativeElement.close();
    this.prompt.set(null);
    this.reason.set('');
  }

  confirm(): void {
    const f = this.prompt();
    if (!f || !this.enabled(f) || !this.validReason()) return;
    const reason = this.reason().trim();
    const key = this.key(f);
    this.submitted.add(key);
    this.sending.set(true);
    this.receipt.set(null);
    this.api.recover({flowId: f.flowId, revision: f.recovery.revision!, action: 'ResumeRequest', reason})
      .pipe(takeUntilDestroyed(this.destroy), finalize(() => {
        this.sending.set(false);
        this.dismiss();
        if (!this.invalid) this.refresh();
      })).subscribe({
        next: response => {
          const id = typeof response?.operationId === 'string' ? response.operationId.trim() : '';
          if (response?.done === true && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id) && /[1-9a-f]/i.test(id)) {
            this.receipt.set({id:f.flowId, ok:true, text:'内核已受理原请求恢复。操作号 ' + id + '，以新回报为准。'});
          } else {
            if (response?.done === false) this.submitted.delete(key);
            const reason = typeof response?.message === 'string' ? response.message.trim().slice(0,400) : '';
            const message = response?.done === false ? reason || '内核拒绝恢复。' : '未收到确认回执，请先核对操作记录，勿重复提交。';
            this.receipt.set({id:f.flowId, ok:false, text:message});
            this.alerts.actionAlert(message);
          }
        },
        error: e => {
          if ([400,403,409,422].includes(e?.status)) this.submitted.delete(key);
          const message = problem(e, true);
          this.receipt.set({id:f.flowId, ok:false, text:message});
          if (![401,403,419,428].includes(e?.status)) this.alerts.actionAlert(message);
        }
      });
  }
}
