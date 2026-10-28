import { NgModule } from '@angular/core';
import { SharedModule } from '@app/shared/shared.module';
import { BasicRoutingModule } from './basic-routing.module';
import { TemplatesModule } from '../.templates/templates.module';
import { RoleComponent } from './role/role.component';
import { RoleMenuComponent } from './role/menu/menu.component';
import { UserComponent } from './user/user.component';
import { ParamComponent } from './param/param.component';
import { LogComponent } from './log/log.component';

@NgModule({
  declarations: [
    RoleComponent,
    RoleMenuComponent,
    UserComponent,
    ParamComponent,
    LogComponent
  ],
  imports: [
    SharedModule,
    BasicRoutingModule,
    TemplatesModule
  ]
})
export class BasicModule { }
