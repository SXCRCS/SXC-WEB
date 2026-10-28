import { Directive, ElementRef, EventEmitter, HostListener, Input, Output } from '@angular/core';

@Directive({
  standalone: false,
  selector: '[scrollspy]'
})
export class ScrollspyDirective {

  private _debounce: NodeJS.Timeout;
  private _anchors: any[];
  private _current: any;

  constructor(
    private _elementRef: ElementRef
  ) { }

  @Output()
  public anchorChanged: EventEmitter<any> = new EventEmitter();

  @Input()
  public set anchors(value: any[]) {
    this._anchors = value;
  }

  @HostListener('scroll', ['$event'])
  private onScroll(e: any): void {
    if (this._debounce) {
      clearTimeout(this._debounce);
    }
    this._debounce = setTimeout(() => {
      if (this._anchors?.length) {
        for (const element of this._elementRef.nativeElement.children) {
          if (this._anchors.some(item => item === element)) {
            const top = element.offsetTop - e.target.offsetTop - e.target.scrollTop;
            if (top <= 0 && top + element.offsetHeight > 0) {
              if (this._current !== element) {
                this.anchorChanged.emit(this._current = element);
              }
              break;
            }
          }
        }
      }
    }, 50);
  }
}
