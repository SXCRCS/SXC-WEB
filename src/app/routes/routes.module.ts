import { NgModule } from '@angular/core';
import { SharedModule } from '@app/shared/shared.module';
import { RoutesRoutingModule } from '@app/routes/routes-routing.module';
import { TemplatesModule } from '@app/routes/.templates/templates.module';


@NgModule({
  declarations: [],
  imports: [
    SharedModule,
    RoutesRoutingModule,
    TemplatesModule
  ]
})
export class RoutesModule { }
