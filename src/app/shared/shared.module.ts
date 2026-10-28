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
import { DialogPromptComponent } from './components/dialog-prompt/dialog-prompt.component';
import { TableColumnPatternComponent } from './components/table-column-pattern/table-column-pattern.component';
import { TableRowSelectionComponent } from './components/table-row-selection/table-row-selection.component';
import { CleaveDirective } from './directives/cleave.directive';
import { EchartsDirective } from './directives/echarts.directive';
import { FocusDirective } from './directives/focus.directive';
import { KeyboardlessDirective } from './directives/keyboardless.directive';
import { LoadingDirective } from './directives/loading.directive';
import { RenderDirective } from './directives/render.directive';
import { ScrollspyDirective } from './directives/scrollspy.directive';
import { FieldPipe } from './pipes/field.pipe';
import { FindPipe } from './pipes/find.pipe';
import { JoinPipe } from './pipes/join.pipe';
import { SortPipe } from './pipes/sort.pipe';
import { UrlPipe } from './pipes/url.pipe';

const MODULES = [
  DragDropModule,
  NgZorroModule,
  NgProgressbar,
  NgProgressRouter,
  TranslatePipe,
  TranslateDirective
];
const COMPONENTS = [
  DialogPromptComponent,
  TableColumnPatternComponent,
  TableRowSelectionComponent
];
const DIRECTIVES = [
  CleaveDirective,
  EchartsDirective,
  FocusDirective,
  KeyboardlessDirective,
  LoadingDirective,
  RenderDirective,
  ScrollspyDirective
];
const PIPES = [
  FieldPipe,
  FindPipe,
  JoinPipe,
  SortPipe,
  UrlPipe
];

@NgModule({
  declarations: [
    ...COMPONENTS,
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
    ...COMPONENTS,
    ...DIRECTIVES,
    ...PIPES,
  ]
})
export class SharedModule { }
