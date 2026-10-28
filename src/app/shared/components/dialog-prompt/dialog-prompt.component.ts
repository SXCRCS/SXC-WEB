import { Component, Input, ChangeDetectionStrategy } from '@angular/core';
import { NzModalRef } from 'ng-zorro-antd/modal';

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  standalone: false,
  selector: 'app-dialog-prompt',
  templateUrl: './dialog-prompt.component.html',
  styleUrls: ['./dialog-prompt.component.scss']
})
export class DialogPromptComponent {

  @Input()
  public content: string;

  @Input()
  public title: string;

  @Input()
  public type: 'text' | 'select' | 'number' | 'password' = 'text';

  @Input()
  public range: number[] | {};

  @Input()
  public required: boolean;

  private _value: string;

  constructor(
    private _modalRef: NzModalRef
  ) { }

  public get value(): string {
    return this._value;
  }

  @Input()
  public set value(value: string) {
    this._value = value;
  }

  public submit(): void {
    this._modalRef.close({ submit: true, data: this._value || '' });
  }

  public cancel(): void {
    this._modalRef.close();
  }
}
