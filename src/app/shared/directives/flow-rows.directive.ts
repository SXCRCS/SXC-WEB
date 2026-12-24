import { Directive, ElementRef, Injector, OnChanges, SimpleChanges, afterNextRender, inject, input } from '@angular/core';
import { MotionService } from '@app/core/services/motion.service';

/**
 * 行内展开时让其他行顺势让位：<tbody [appFlowRows]="展开的行号">。
 * 只有行号变了才动，列表自动刷新不会触发。
 */
@Directive({
  selector: '[appFlowRows]',
  standalone: true
})
export class FlowRowsDirective implements OnChanges {
  readonly key = input<unknown>(undefined, { alias: 'appFlowRows' });

  private readonly _host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly _injector = inject(Injector);
  private readonly _motion = inject(MotionService);

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['key'].firstChange || this._motion.reduced) {
      return;
    }
    // 此时子行还没更新，先记下原来的位置
    const before = new Map(this.rows().map(row => [row, row.offsetTop]));
    afterNextRender(() => {
      // 先量完再动，避免边写边读反复触发布局
      const moves = this.rows().map(row => ({ row, from: before.get(row), top: row.offsetTop }));
      for (const { row, from, top } of moves) {
        if (from === undefined) {
          this._motion.spring(row, { y: 0, opacity: 1 }, { from: { y: -14, opacity: 0 }, per: { opacity: { stiffness: 420, damping: 40 } } });
        }
        else if (from !== top) {
          this._motion.spring(row, { y: 0 }, { from: { y: from - top } });
        }
      }
    }, { injector: this._injector });
  }

  private rows(): HTMLElement[] {
    return Array.from(this._host.children) as HTMLElement[];
  }
}
