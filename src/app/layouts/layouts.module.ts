import { NgModule } from '@angular/core';
import { SharedModule } from '@app/shared/shared.module';
import { AuthComponent } from './auth/auth.component';
import { LoginComponent } from './auth/login/login.component';
import { CardLoginComponent } from './auth/login/card-login.component'; // add for KUn
import { ExpireComponent } from './auth/expire/expire.component';
import { InitialComponent } from './auth/initial/initial.component';
import { AdminComponent } from './admin/admin.component';
import { MenuIndicatorDirective } from './admin/motion/menu-indicator.directive';
import { PageIconDirective } from './admin/motion/page-icon.directive';
import { PageMotionDirective } from './admin/motion/page-motion.directive';
import { ProfileComponent } from './admin/profile/profile.component';
import { PasswordComponent } from './admin/password/password.component';
import { MessageComponent } from './admin/message/message.component';
import { MessageListComponent } from './admin/message/list/list.component';
import { MessageContentComponent } from './admin/message/content/content.component';

@NgModule({
  declarations: [
    AuthComponent,
    LoginComponent,
    CardLoginComponent, // add for KUn
    ExpireComponent,
    InitialComponent,
    AdminComponent,
    ProfileComponent,
    PasswordComponent,
    MessageComponent,
    MessageListComponent,
    MessageContentComponent
  ],
  imports: [
    SharedModule,
    MenuIndicatorDirective,
    PageIconDirective,
    PageMotionDirective
  ]
})
export class LayoutsModule { }

