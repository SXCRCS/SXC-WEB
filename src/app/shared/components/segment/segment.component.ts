import {
  ChangeDetectionStrategy, Component, DestroyRef, Directive, ElementRef, NgZone, afterNextRender, afterRenderEffect, computed, contentChildren,
  forwardRef, inject, input, model, viewChild
} from '@angular/core';
import { MotionService, Span } from '@app/core/services/motion.service';

/** 分段或页签里的一项：<button appSegmentItem="day">日</button> */
@Directive({
  selector: 'button[appSegmentItem]',
  standalone: true,
  host: {
    type: 'button',
    '[class.is-on]': 'selected()',
    '[attr.role]': 'tabs() ? "tab" : null',
    '[attr.aria-selected]': 'tabs() ? selected() : null',
    '[attr.aria-pressed]': 'tabs() ? null : selected()',
    '(click)': '_segment.pick(value())'
  }
})
export class SegmentItemDirective {
  readonly value = input.required<unknown>({ alias: 'appSegmentItem' });
  readonly element = inject<ElementRef<HTMLButtonElement>>(ElementRef).nativeElement;
  protected readonly _segment = inject<SegmentComponent>(forwardRef(() => SegmentComponent));
  protected readonly tabs = computed(() => this._segment.kind() === 'tabs');
  readonly selected = computed(() => this.value() === this._segment.value());
}

/**
 * 单选切换。segment 用于筛选和切换视图，tabs 用于同一页里的几块内容；选中标记都是底边细线滑块。
 * 选项多到放不下时横向滚动。clearable：再点一次已选项取消选择。
 */
@Component({
  selector: 'app-segment',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<span #thumb class="thumb"></span><ng-content />`,
  styleUrl: './segment.component.scss',
  host: {
    '[class.tabs]': 'kind() === "tabs"',
    '[class.sm]': 'size() === "sm"',
    '[attr.role]': 'kind() === "tabs" ? "tablist" : "group"',
    '[attr.aria-label]': 'label() || null',
    '(keydown.arrowright)': 'step($event, 1)',
    '(keydown.arrowleft)': 'step($event, -1)'
  }
})
export class SegmentComponent {
  readonly value = model<any>();
  readonly kind = input<'segment' | 'tabs'>('segment');
  readonly size = input<'sm' | 'md'>('sm');
  readonly label = input('');
  readonly clearable = input(false);

  private readonly _items = contentChildren(SegmentItemDirective, { descendants: true });
  private readonly _thumb = viewChild.required<ElementRef<HTMLElement>>('thumb');
  private readonly _host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly _motion = inject(MotionService);
  private _at: Span | null = null;
  private _placed = false;

  constructor() {
    afterRenderEffect(() => {
      this.value();
      this._items();
      // 首次就位交给下面的 observer：它在浏览器算完布局后才回调，这里去量会逼整页提前重算布局
      if (this._placed) {
        this.follow(true);
      }
    });
    // 首次显示，以及文字、数量、窗口变化引起的位移，直接就位不滑动
    const observer = new ResizeObserver(() => {
      this._placed = true;
      this.follow(false);
    });
    inject(DestroyRef).onDestroy(() => observer.disconnect());
    const zone = inject(NgZone);
    afterNextRender(() => zone.runOutsideAngular(() => {
      observer.observe(this._host);
      this._items().forEach(item => observer.observe(item.element));
    }));
  }

  pick(value: unknown): void {
    if (value !== this.value()) {
      this.value.set(value);
    }
    else if (this.clearable()) {
      this.value.set(null);
    }
  }

  protected step(event: Event, offset: number): void {
    const items = this._items().filter(item => !item.element.disabled);
    const next = items[items.findIndex(item => item.element === event.target) + offset];
    if (next) {
      event.preventDefault();
      next.element.focus();
      this.pick(next.value());
    }
  }

  private follow(animate: boolean): void {
    const thumb = this._thumb().nativeElement;
    const item = this._items().find(candidate => candidate.selected())?.element;
    thumb.hidden = !item;
    if (!item) {
      this._at = null;
      return;
    }
    const to: Span = { start: item.offsetLeft, size: item.offsetWidth };
    const from = this._at;
    if (!to.size || from?.start === to.start && from.size === to.size) {
      return;
    }
    this._at = to;
    thumb.style.width = `${to.size}px`;
    thumb.style.transform = `translateX(${to.start}px)`;
    if (!animate || !from) {
      this._motion.stop(thumb);
      return;
    }
    this._motion.slide(thumb, from, to, { axis: 'x' });
    item.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
}
