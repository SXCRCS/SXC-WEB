import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { DragDropModule } from '@angular/cdk/drag-drop';
import { FormsModule, ReactiveFormsModule } from '@angular/forms';
import { HttpClientModule } from '@angular/common/http';
import { RouterModule } from '@angular/router';
import { TranslateDirective, TranslatePipe } from '@ngx-translate/core';
import { NgProgressbar } from 'ngx-progressbar';
import { NgProgressRouter } from 'ngx-progressbar/router';
import { NgZorroModule } from './modules/ng-zorro';
import { ActionButtonComponent } from './components/action-button/action-button.component';
import { DateFieldComponent } from './components/date/date-field.component';
import { DateRangeComponent } from './components/date/date-range.component';
import { RollNumberComponent } from './components/roll-number/roll-number.component';
import { SegmentComponent, SegmentItemDirective } from './components/segment/segment.component';
import { CleaveDirective } from './directives/cleave.directive';
import { FocusDirective } from './directives/focus.directive';
import { ScrollspyDirective } from './directives/scrollspy.directive';
import { FieldPipe } from './pipes/field.pipe';
import { FindPipe } from './pipes/find.pipe';

const MODULES = [
  DragDropModule,
  ActionButtonComponent,
  DateFieldComponent,
  DateRangeComponent,
  RollNumberComponent,
  SegmentComponent,
  SegmentItemDirective,
  NgZorroModule,
  NgProgressbar,
  NgProgressRouter,
  TranslatePipe,
  TranslateDirective
];
const DIRECTIVES = [
  CleaveDirective,
  FocusDirective,
  ScrollspyDirective
];
const PIPES = [
  FieldPipe,
  FindPipe
];

@NgModule({
  declarations: [
    ...DIRECTIVES,
    ...PIPES
  ],
  imports: [
    CommonModule,
    FormsModule,
    ReactiveFormsModule,
    ...MODULES
  ],
  exports: [
    CommonModule,
    FormsModule,
    ReactiveFormsModule,
    HttpClientModule,
    RouterModule,
    ...MODULES,
    ...DIRECTIVES,
    ...PIPES,
  ]
})
export class SharedModule { }
