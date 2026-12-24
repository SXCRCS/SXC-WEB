import { ChangeDetectionStrategy, Component, ElementRef, afterRenderEffect, inject, input } from '@angular/core';
import { MotionService } from '@app/core/services/motion.service';

/** 数量变化时翻动：变大从下方进，变小从上方进。首次显示不动 */
@Component({
  selector: 'app-roll-number',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `{{ value() ?? '--' }}`,
  styles: [`
    :host { display: inline-block; font-variant-numeric: tabular-nums; }
  `]
})
export class RollNumberComponent {
  readonly value = input<number | string | null>();

  constructor() {
    const element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    const motion = inject(MotionService);
    let previous: number | string | null | undefined;
    afterRenderEffect(() => {
      const value = this.value();
      if (previous != null && value != null && value !== previous) {
        const up = Number(value) >= Number(previous);
        motion.spring(element, { y: 0, opacity: 1 }, { from: { y: up ? 12 : -12, opacity: 0 }, stiffness: 420, damping: 28 });
      }
      previous = value;
    });
  }
}
