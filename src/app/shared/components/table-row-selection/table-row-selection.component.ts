import { Component, Input, ChangeDetectionStrategy } from '@angular/core';
import { SelectionModel } from '@angular/cdk/collections';

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  standalone: false,
  selector: 'table-row-selection',
  templateUrl: './table-row-selection.component.html',
  styleUrls: ['./table-row-selection.component.scss']
})
export class TableRowSelectionComponent {

  private _type: 'header' | 'row';
  private _model: SelectionModel<any>;
  private _data: any;

  @Input()
  public set model(value: SelectionModel<any>) {
    this._model = value;
  }

  @Input()
  public set data(value: any) {
    this._data = value;
    if (value) {
      this._type = Array.isArray(value) ? 'header' : 'row';
    }
  };

  public get type() {
    return this._type;
  }

  public get model() {
    return this._model;
  }

  public get data() {
    return this._data;
  }


  public get checked() {
    switch (this._type) {
      case 'header':
        return this._model.hasValue();
      case 'row':
        return this._model.isSelected(this._data);
    }
  }

  public select(checked: boolean): void {
    switch (this._type) {
      case 'header':
        if (checked) {
          this._data.forEach((item: any) => this._model.select(item));
        }
        else {
          this._model.clear();
        }
        break;
      case 'row':
        this._model.toggle(this._data);
        break;
    }
  }
}
