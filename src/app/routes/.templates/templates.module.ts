import { NgModule } from '@angular/core';
import { SharedModule } from '@app/shared/shared.module';
import { CrudComponent } from './crud/crud.component';
import { CrudEditComponent } from './crud/edit/edit.component';
import { CrudFilterComponent } from './crud/filter/filter.component';


@NgModule({
  declarations: [
    CrudComponent,
    CrudEditComponent,
    CrudFilterComponent
  ],
  imports: [
    SharedModule
  ],
  exports: [
    CrudComponent,
    CrudEditComponent
  ]
})
export class TemplatesModule { }
