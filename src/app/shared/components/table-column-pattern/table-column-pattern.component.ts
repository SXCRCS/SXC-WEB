import { CdkDragDrop, moveItemInArray } from '@angular/cdk/drag-drop';
import { Component, Input, ChangeDetectionStrategy } from '@angular/core';

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  standalone: false,
  selector: 'table-column-pattern',
  templateUrl: './table-column-pattern.component.html',
  styleUrls: ['./table-column-pattern.component.scss']
})
export class TableColumnPatternComponent {

  private _columns: TableColumnDefinition<any>;

  @Input()
  public set columns(value: TableColumnDefinition<any>) {
    value?.forEach(item => item.display ??= true);
    this._columns = value;
  }

  public get columns(): TableColumnDefinition<any> {
    return this._columns;
  }

  public sticky = (index: number): boolean => {
    return !!!this._columns[index].sticky && !!this._columns[index].header;
  }

  public sort = (e: CdkDragDrop<any[]>): void => {
    moveItemInArray(this._columns, e.previousIndex, e.currentIndex);
    this._columns.refresh()
  }

  public display = (item: any, checked: boolean): void => {
    item.display = checked;
    this._columns.refresh()
  };
}

export class TableColumnDefinition<T extends {
  id: string;
  header?: string;
  sortable?: boolean;
  sticky?: 'start' | 'end';
  display?: boolean;
}> extends Array<T> {
  constructor(items: T[]) {
    super(...items);
    this.refresh();
  }

  private _display: string[] = [];

  public get display(): string[] {
    return this._display;
  }

  public refresh(): void {
    this._display.length = 0;
    this.forEach(item => item.display !== false && this._display.push(item.id));
  }
}
