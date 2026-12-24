import { NgModule } from '@angular/core';
import { SharedModule } from '@app/shared/shared.module';
import { BasicRoutingModule } from './basic-routing.module';
import { RoleComponent } from './role/role.component';
import { UserComponent } from './user/user.component';
import { ParamComponent } from './param/param.component';
import { LogComponent } from './log/log.component';

@NgModule({
  declarations: [
    ParamComponent
  ],
  imports: [
    SharedModule,
    BasicRoutingModule,
    RoleComponent,
    UserComponent,
    LogComponent
  ]
})
export class BasicModule { }
