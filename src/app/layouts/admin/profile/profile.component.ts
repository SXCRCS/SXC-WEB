import { Component, ElementRef, Input, OnInit, Renderer2, ChangeDetectionStrategy } from '@angular/core';
import { NzModalRef } from 'ng-zorro-antd/modal';
import { HttpService } from '@app/core/services/http.service';
import { I18nService } from '@app/core/services/i18n.service';
import { ToastService } from '@app/core/services/toast.service';
import Cropper from 'cropperjs';

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  standalone: false,
  selector: 'app-profile',
  templateUrl: './profile.component.html',
  styleUrls: ['./profile.component.scss']
})
export class ProfileComponent implements OnInit {

  @Input()
  public data: any;

  constructor(
    private _renderer: Renderer2,
    private _element: ElementRef,
    private _modalRef: NzModalRef,
    private _httpService: HttpService,
    private _i18nService: I18nService,
    private _toastService: ToastService,
  ) { }

  ngOnInit() {
    const img = this._element.nativeElement.querySelector('img');
    this._renderer.setAttribute(img, 'src', this.data);
    this._renderer.setStyle(this._element.nativeElement.parentElement, 'background-color', 'transparent');
    this._renderer.setStyle(this._element.nativeElement.parentElement, 'box-shadow', 'none');
    this._renderer.setStyle(this._element.nativeElement.parentElement, 'padding', '0');
    new Cropper(img, {
      aspectRatio: 1,
      dragMode: 'move',
      minContainerWidth: document.body.clientWidth,
      minContainerHeight: document.body.clientHeight,
      background: false,
      center: false,
      cropBoxMovable: false,
      cropBoxResizable: false,
      guides: false,
      highlight: false,
      toggleDragModeOnDblclick: false,
      ready: () => {
        const button = this._element.nativeElement.querySelector('.crop');
        this._renderer.setStyle(button, 'margin-top', '10px');
        this._renderer.appendChild(this._element.nativeElement.querySelector('.cropper-crop-box'), button);
      }
    });
  }

  public async crop(): Promise<void> {
    const base64 = this._element.nativeElement.querySelector('img')
      .cropper['getCroppedCanvas']('', {
        width: 128,
        height: 128
      })
      .toDataURL('image/jpeg');
    const res = await this._httpService.put('users/current/profile', {
      avatar: base64
    }).catch(e => {
      if (e.status == 422) {
        this._toastService.fail(this._i18nService.translate(`server.${e.error.errorMessage}`));
      }
    }) !== undefined;
    if (res) {
      this._modalRef.close(base64);
    }
  }

  public close(): void {
    this._modalRef.close();
  }
}
