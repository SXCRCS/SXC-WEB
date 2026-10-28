import { Directive, ElementRef, Input, Renderer2, AfterViewInit } from '@angular/core';

@Directive({
  standalone: false,
  selector: '[loading]'
})
export class LoadingDirective implements AfterViewInit {

  private _wrapper: HTMLElement;
  private _overlay: HTMLElement;
  private _spinner: HTMLElement;
  private _value: boolean;

  constructor(
    private _elementRef: ElementRef,
    private _renderer: Renderer2
  ) {
    this._spinner = this._renderer.createElement('span');
    this._renderer.addClass(this._spinner, 'loading-spinner');
  }

  ngAfterViewInit(): void {
    switch (this._elementRef.nativeElement.tagName) {
      case 'BUTTON': {
        this._wrapper = this._elementRef.nativeElement;
        if (this._value) {
          this._renderer.setStyle(this._wrapper, 'height', '0');
          this._renderer.setStyle(this._wrapper, 'display', 'block');
          this._renderer.setStyle(this._wrapper, 'overflow', 'hidden');
        }
        this._overlay = this._renderer.createElement('span');
        this._renderer.appendChild(this._elementRef.nativeElement, this._overlay);
        this._renderer.appendChild(this._overlay, this._spinner);
        break;
      }
      default: {
        this._overlay = this._renderer.createElement('div');
        this._renderer.setStyle(this._overlay, 'display', this._value ? 'flex' : 'none');
        this._renderer.setStyle(this._overlay, 'position', 'absolute');
        this._renderer.setStyle(this._overlay, 'top', 0);
        this._renderer.setStyle(this._overlay, 'left', 0);
        this._renderer.setStyle(this._overlay, 'bottom', 0);
        this._renderer.setStyle(this._overlay, 'right', 0);
        this._renderer.setStyle(this._overlay, 'z-index', 110);
        this._renderer.setStyle(this._overlay, 'align-items', 'center');
        this._renderer.setStyle(this._overlay, 'justify-content', 'center');
        this._renderer.setStyle(this._overlay, 'background-color', 'var(--app-bg-hover)');
        this._renderer.appendChild(this._elementRef.nativeElement, this._overlay);
        this._renderer.appendChild(this._overlay, this._spinner);
        break;
      }
    }
  }

  @Input()
  public set loading(value: boolean) {
    this._value = value;
    switch (this._elementRef.nativeElement.tagName) {
      case 'BUTTON': {
        if (value) {
          if (this._wrapper) {
            this._renderer.setStyle(this._wrapper, 'height', '0');
            this._renderer.setStyle(this._wrapper, 'display', 'block');
            this._renderer.setStyle(this._wrapper, 'overflow', 'hidden');
          }
          this._renderer.setStyle(this._spinner, 'display', 'inline-block');
        }
        else {
          this._renderer.setStyle(this._spinner, 'display', 'none');
          if (this._wrapper) {
            this._renderer.removeStyle(this._wrapper, 'height');
            this._renderer.removeStyle(this._wrapper, 'display');
            this._renderer.removeStyle(this._wrapper, 'overflow');
          }
        }
        break;
      }
      default: {
        if (value) {
          this._overlay && this._renderer.setStyle(this._overlay, 'display', 'flex');
        }
        else {
          this._overlay && this._renderer.setStyle(this._overlay, 'display', 'none');
        }
        break;
      }
    }
  };
}
