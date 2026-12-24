import { inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterOutlet } from '@angular/router';

/**
 * 供 keepAlive 页面在构造期调用：离开（页面已从文档移除）时执行 park，
 * 挂回文档后、浏览器绘制前执行 resume。首次进入和最终销毁不触发。
 */
export function onPageParked(page: object, park: () => void, resume: () => void): void {
  const outlet = inject(RouterOutlet);
  outlet.detachEvents.pipe(takeUntilDestroyed()).subscribe(instance => instance === page && park());
  outlet.attachEvents.pipe(takeUntilDestroyed()).subscribe(instance => instance === page && resume());
}
