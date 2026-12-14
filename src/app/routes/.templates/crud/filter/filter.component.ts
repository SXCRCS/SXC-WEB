import { Component, EventEmitter, Input, Output, ChangeDetectionStrategy } from '@angular/core';
import { FormGroup, FormBuilder, FormControl } from '@angular/forms';
import moment from 'moment';

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  standalone: false,
  selector: 'crud-template-filter',
  templateUrl: './filter.component.html',
  styleUrls: ['./filter.component.scss']
})
export class CrudFilterComponent {

  private _form: FormGroup;
  private _fields: any[];
  public expanded: boolean = false;

  constructor(
    private _formBuilder: FormBuilder
  ) {
    this._form = this._formBuilder.group({});
  }

  public get form() {
    return this._form;
  }

  public get fields() {
    return this._fields;
  }

  public get canExpand(): boolean {
    return this._fields && this._fields.length > 3;
  }

  @Output()
  public changed: EventEmitter<{ action: string, query: string }> = new EventEmitter();

  @Input()
  public set fields(value: any[]) {
    if (value) {
      value.forEach((item: any) => {
        if (item.type == 'date-range' || item.type == 'datetime-range') {
          // yzc - nz-range-picker 输出 [Date, Date]，范围筛选只保留一个数组控件
          const control = new FormControl();
          if (item.default) {
            control.setValue([item.default[0], item.default[1]]);
          }
          this.form.addControl(item.id, control);
        }
        else {
          const control = new FormControl();
          if (item.default) {
            control.setValue(item.default);
          }
          this.form.addControl(item.id, control);
        }
      });
      this._fields = value;
    }
  }

  @Input()
  public set referenceFilter(value: Record<string, string> | undefined) {
    if (value) this.form.reset(value);
  }

  private toMoment(value: any): any {
    if (value == null || value._isAMomentObject) {
      return value;
    }
    // yzc - NZ 日期控件输出 Date，queryString 仍按 moment 格式化
    return value instanceof Date ? moment(value) : value;
  }

  private toMomentRange(value: any): any[] {
    if (Array.isArray(value)) {
      return [this.toMoment(value[0]), this.toMoment(value[1])];
    }
    return [null, null];
  }

  public static queryString(field: any, value: any): string {
    if (field.convertor) {
      return field.convertor(value);
    }
    else {
      switch (field.type) {
        case 'multi-select':
          return value instanceof Array ? value.map((id: any) => `${field.id}=${id}&`).join('') || `${field.id}=0&` : '';
        case 'date':
        case 'datetime':
          return value?._isAMomentObject ? `${field.id}=${value.format(field.type == 'datetime' ? 'yyyy-MM-DD HH:mm' : 'yyyy-MM-DD')}&` : '';
        case 'date-range':
        case 'datetime-range':
          const format = field.type == 'datetime-range' ? 'yyyy-MM-DD HH:mm' : 'yyyy-MM-DD'
          let query = '';
          if (value[0]?._isAMomentObject) {
            query += `${field.id}From=${value[0].format(format)}&`;
          }
          if (value[1]?._isAMomentObject) {
            query += `${field.id}To=${value[1].format(format)}&`;
          }
          return query;
        default:
          return value?.toString().length ? `${field.id}=${value}&` : '';
      }
    }
  }

  public search(action?: string) {
    let query: string = '';
    this._fields.forEach(item => {
      if (item.type === 'date-range' || item.type === 'datetime-range') {
        query += CrudFilterComponent.queryString(item, this.toMomentRange(this._form.controls[item.id].value));
      }
      else {
        query += CrudFilterComponent.queryString(item, this.toMoment(this._form.controls[item.id].value));
      }
    });
    this.changed.emit({
      action: action ?? 'search',
      query: query
    });
  }

  public reset() {
    this._fields.forEach(item => {
      switch (item.type) {
        case 'date-range':
        case 'datetime-range':
          this._form.controls[item.id].reset(item.default ? [item.default[0], item.default[1]] : null);
          break;
        default:
          this._form.controls[item.id].reset(item.default);
          break;
      }
    });
    this.search('reset');
  }
}
