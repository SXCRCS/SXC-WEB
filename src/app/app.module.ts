import { NgModule, APP_INITIALIZER, provideZoneChangeDetection } from '@angular/core';
import { HTTP_INTERCEPTORS } from '@angular/common/http';
import { BrowserModule } from '@angular/platform-browser';
import { BrowserAnimationsModule } from '@angular/platform-browser/animations';
import { provideTranslateService } from '@ngx-translate/core';
import { provideTranslateHttpLoader } from '@ngx-translate/http-loader';
import { CoreModule } from '@app/core/core.module';
import { SharedModule } from '@app/shared/shared.module';
import { RoutesModule } from '@app/routes/routes.module';
import { SettingService } from '@app/core/services/setting.service';
import { ErrorInterceptor } from '@app/core/interceptors/error.interceptor';
import { TokenInterceptor } from '@app/core/interceptors/token.interceptor';
import { TranslateMessageFormatCompiler } from 'ngx-translate-messageformat-compiler';
import { NG_ZORRO_ROOT_PROVIDERS } from '@app/shared/modules/ng-zorro';
import { AppComponent } from './app.component';

@NgModule({
  declarations: [
    AppComponent
  ],
  imports: [
    BrowserModule,
    BrowserAnimationsModule,
    CoreModule,
    SharedModule,
    RoutesModule
  ],
  providers: [
    // Angular 21+ 默认不再用 zone.js 自动刷新页面；本项目沿用 Angular 11 的写法（Promise/setTimeout 里改数据），必须显式开启
    provideZoneChangeDetection(),
    // 语言包
    provideTranslateService({
      // 构建后语言包文件名不变，强制每次加载带独立参数，避免浏览器继续使用旧语言包而显示原始键名
      loader: provideTranslateHttpLoader({ prefix: './assets/i18n/', suffix: '.json', enforceLoading: true, failOnError: true }),
      compiler: TranslateMessageFormatCompiler
    }),
    // NG-ZORRO 图标、语言、全局配置（只在根模块提供一次）
    ...NG_ZORRO_ROOT_PROVIDERS,
    {
      // 配置文件
      provide: APP_INITIALIZER,
      useFactory: (settingService: SettingService) => () => settingService.startup(),
      deps: [SettingService],
      multi: true,
    }, {
      // 拦截器：向 HTTP 请求头中加 Token
      provide: HTTP_INTERCEPTORS,
      useClass: TokenInterceptor,
      multi: true
    }, {
      // 拦截器：HTTP > 2xx 时的统一处理
      provide: HTTP_INTERCEPTORS,
      useClass: ErrorInterceptor,
      multi: true
    }
  ],
  bootstrap: [
    AppComponent
  ]
})
export class AppModule { }
