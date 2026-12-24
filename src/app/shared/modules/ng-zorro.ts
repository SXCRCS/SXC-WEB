import { APP_INITIALIZER, EnvironmentProviders, NgModule, Provider } from '@angular/core';
import { registerLocaleData } from '@angular/common';
import zh from '@angular/common/locales/zh';
import { TranslateService } from '@ngx-translate/core';
import { NZ_CONFIG, NzConfig } from 'ng-zorro-antd/core/config';
import { NzDateAdapter, provideNzNativeDateAdapter } from 'ng-zorro-antd/core/time';
import { NZ_WAVE_GLOBAL_CONFIG } from 'ng-zorro-antd/core/wave';
import { NZ_I18N, NzI18nService, zh_CN, en_US } from 'ng-zorro-antd/i18n';
import { NZ_ICONS, NzIconModule } from 'ng-zorro-antd/icon';
import { NzAlertModule } from 'ng-zorro-antd/alert';
import { NzAutocompleteModule } from 'ng-zorro-antd/auto-complete';
import { NzAvatarModule } from 'ng-zorro-antd/avatar';
import { NzBadgeModule } from 'ng-zorro-antd/badge';
import { NzBreadCrumbModule } from 'ng-zorro-antd/breadcrumb';
import { NzButtonModule } from 'ng-zorro-antd/button';
import { NzCardModule } from 'ng-zorro-antd/card';
import { NzCheckboxModule } from 'ng-zorro-antd/checkbox';
import { NzDatePickerModule } from 'ng-zorro-antd/date-picker';
import { NzDividerModule } from 'ng-zorro-antd/divider';
import { NzDrawerModule } from 'ng-zorro-antd/drawer';
import { NzDropdownModule } from 'ng-zorro-antd/dropdown';
import { NzEmptyModule } from 'ng-zorro-antd/empty';
import { NzFormModule } from 'ng-zorro-antd/form';
import { NzInputModule } from 'ng-zorro-antd/input';
import { NzLayoutModule } from 'ng-zorro-antd/layout';
import { NzMenuModule } from 'ng-zorro-antd/menu';
import { NzModalModule } from 'ng-zorro-antd/modal';
import { NzPaginationModule } from 'ng-zorro-antd/pagination';
import { NzPopconfirmModule } from 'ng-zorro-antd/popconfirm';
import { NzRadioModule } from 'ng-zorro-antd/radio';
import { NzSelectModule } from 'ng-zorro-antd/select';
import { NzSkeletonModule } from 'ng-zorro-antd/skeleton';
import { NzSpinModule } from 'ng-zorro-antd/spin';
import { NzSwitchModule } from 'ng-zorro-antd/switch';
import { NzTableModule } from 'ng-zorro-antd/table';
import { NzTooltipModule } from 'ng-zorro-antd/tooltip';
import { IconDefinition } from '@ant-design/icons-angular';
import {
  // 线框图标（NG-ZORRO 组件内部用到的 down/close/search/calendar 等已自动注册，这里不重复）
  AimOutline, AlertOutline, ApartmentOutline, ApiOutline, AppstoreOutline, ArrowDownOutline, ArrowLeftOutline,
  ArrowRightOutline, ArrowUpOutline, ArrowsAltOutline, AuditOutline, BarChartOutline, BellOutline, BgColorsOutline,
  BlockOutline, BorderOuterOutline, BranchesOutline, BuildOutline, BulbOutline, CameraOutline, CarOutline, CaretRightOutline,
  CheckCircleOutline, CheckSquareOutline, ClearOutline, ClockCircleOutline, CloseCircleOutline, CloudOutline,
  ClusterOutline, ColumnHeightOutline, ColumnWidthOutline,
  CompassOutline, CompressOutline, ContainerOutline, ControlOutline, CreditCardOutline, DashboardOutline,
  DatabaseOutline, DeleteOutline, DeploymentUnitOutline, DesktopOutline, DisconnectOutline, DownloadOutline,
  DragOutline, EnvironmentOutline, ExpandOutline, ExperimentOutline, ExportOutline, EyeInvisibleOutline,
  FieldTimeOutline, FileTextOutline, FilterOutline, FireOutline, FlagOutline, FormOutline, FullscreenExitOutline,
  FullscreenOutline, FundOutline, GatewayOutline, GlobalOutline, GoldOutline, HddOutline, HistoryOutline,
  HomeOutline, IdcardOutline, ImportOutline, InboxOutline, KeyOutline, LaptopOutline, LineChartOutline,
  LinkOutline, LockOutline, LoginOutline, LogoutOutline, MailOutline, MenuFoldOutline, MenuOutline,
  MenuUnfoldOutline, MinusCircleOutline, MinusOutline, MobileOutline, MoreOutline, NodeIndexOutline,
  NumberOutline, OrderedListOutline, PartitionOutline, PauseCircleOutline, PauseOutline, PieChartOutline,
  PlayCircleOutline, PlusCircleOutline, PlusOutline, PoweroffOutline, PrinterOutline, ProfileOutline,
  PushpinOutline, QrcodeOutline, RadarChartOutline, RedoOutline, ReloadOutline, RetweetOutline, RocketOutline,
  SafetyCertificateOutline, SaveOutline, ScanOutline, ScheduleOutline, SelectOutline, SendOutline, SettingOutline,
  ShrinkOutline, SkinOutline, SolutionOutline, StopOutline, SwapOutline, SwapRightOutline, SyncOutline,
  TabletOutline, TagOutline, TagsOutline, TeamOutline, ThunderboltOutline, ToolOutline, TranslationOutline,
  UndoOutline, UnlockOutline, UnorderedListOutline, UsbOutline, UserOutline, WarningOutline, WifiOutline,
  ZoomInOutline, ZoomOutOutline,
  // 实心图标（状态、告警、指标卡）
  AlertFill, ApiFill, AppstoreFill, BellFill, BulbFill, CameraFill, CaretLeftFill, CaretRightFill,
  CarFill, CheckCircleFill, CloseCircleFill, DashboardFill, FireFill, FlagFill, HomeFill, LockFill,
  MinusCircleFill, PauseCircleFill,
  PlayCircleFill, PlusCircleFill, PushpinFill, QuestionCircleFill, SettingFill, StopFill,
  ThunderboltFill, WarningFill
} from '@ant-design/icons-angular/icons';

// yzc 图标静态打包进代码，现场离线可用；新图标在这里补，不要用 CDN/远程加载
const ICONS: IconDefinition[] = [
  AimOutline, AlertOutline, ApartmentOutline, ApiOutline, AppstoreOutline, ArrowDownOutline, ArrowLeftOutline,
  ArrowRightOutline, ArrowUpOutline, ArrowsAltOutline, AuditOutline, BarChartOutline, BellOutline, BgColorsOutline,
  BlockOutline, BorderOuterOutline, BranchesOutline, BuildOutline, BulbOutline, CameraOutline, CarOutline, CaretRightOutline,
  CheckCircleOutline, CheckSquareOutline, ClearOutline, ClockCircleOutline, CloseCircleOutline, CloudOutline,
  ClusterOutline, ColumnHeightOutline, ColumnWidthOutline,
  CompassOutline, CompressOutline, ContainerOutline, ControlOutline, CreditCardOutline, DashboardOutline,
  DatabaseOutline, DeleteOutline, DeploymentUnitOutline, DesktopOutline, DisconnectOutline, DownloadOutline,
  DragOutline, EnvironmentOutline, ExpandOutline, ExperimentOutline, ExportOutline, EyeInvisibleOutline,
  FieldTimeOutline, FileTextOutline, FilterOutline, FireOutline, FlagOutline, FormOutline, FullscreenExitOutline,
  FullscreenOutline, FundOutline, GatewayOutline, GlobalOutline, GoldOutline, HddOutline, HistoryOutline,
  HomeOutline, IdcardOutline, ImportOutline, InboxOutline, KeyOutline, LaptopOutline, LineChartOutline,
  LinkOutline, LockOutline, LoginOutline, LogoutOutline, MailOutline, MenuFoldOutline, MenuOutline,
  MenuUnfoldOutline, MinusCircleOutline, MinusOutline, MobileOutline, MoreOutline, NodeIndexOutline,
  NumberOutline, OrderedListOutline, PartitionOutline, PauseCircleOutline, PauseOutline, PieChartOutline,
  PlayCircleOutline, PlusCircleOutline, PlusOutline, PoweroffOutline, PrinterOutline, ProfileOutline,
  PushpinOutline, QrcodeOutline, RadarChartOutline, RedoOutline, ReloadOutline, RetweetOutline, RocketOutline,
  SafetyCertificateOutline, SaveOutline, ScanOutline, ScheduleOutline, SelectOutline, SendOutline, SettingOutline,
  ShrinkOutline, SkinOutline, SolutionOutline, StopOutline, SwapOutline, SwapRightOutline, SyncOutline,
  TabletOutline, TagOutline, TagsOutline, TeamOutline, ThunderboltOutline, ToolOutline, TranslationOutline,
  UndoOutline, UnlockOutline, UnorderedListOutline, UsbOutline, UserOutline, WarningOutline, WifiOutline,
  ZoomInOutline, ZoomOutOutline,
  AlertFill, ApiFill, AppstoreFill, BellFill, BulbFill, CameraFill, CaretLeftFill, CaretRightFill,
  CarFill, CheckCircleFill, CloseCircleFill, DashboardFill, FireFill, FlagFill, HomeFill, LockFill,
  MinusCircleFill, PauseCircleFill,
  PlayCircleFill, PlusCircleFill, PushpinFill, QuestionCircleFill, SettingFill, StopFill,
  ThunderboltFill, WarningFill
];

// NG-ZORRO 日期组件用 Angular 的 formatDate，中文需要注册 zh 区域数据（不影响现有 date 管道，LOCALE_ID 仍是默认值）
registerLocaleData(zh);

const NZ_GLOBAL_CONFIG: NzConfig = {
  notification: { nzMaxStack: 5 }
};

/**
 * 全局只需提供一次的 NG-ZORRO 配置（图标、语言、全局配置），在 AppModule 的 providers 里引入。
 * 放在根注入器，避免懒加载模块重复创建。
 */
export const NG_ZORRO_ROOT_PROVIDERS: (Provider | EnvironmentProviders)[] = [
  // 独立组件不经过 NzDatePickerModule 的注入器，日期适配器要放在根上
  provideNzNativeDateAdapter({ firstDayOfWeek: 1 }),
  { provide: NZ_ICONS, useValue: ICONS },
  { provide: NZ_I18N, useValue: zh_CN },
  { provide: NZ_CONFIG, useValue: NZ_GLOBAL_CONFIG },
  // 点击反馈由 PressFeedbackService 统一处理，关掉自带的水波纹
  { provide: NZ_WAVE_GLOBAL_CONFIG, useValue: { disabled: true } },
  {
    // NG-ZORRO 组件语言跟随现有的 ngx-translate 语言切换
    provide: APP_INITIALIZER,
    multi: true,
    deps: [TranslateService, NzI18nService, NzDateAdapter],
    useFactory: (translateService: TranslateService, nzI18nService: NzI18nService, dateAdapter: NzDateAdapter<Date, string>) => () => {
      // yzc 语言以 en 开头用英文包，其余（zh-CN 等）都用中文包
      const apply = (lang: string) => {
        const english = /^en/i.test(lang || '');
        nzI18nService.setLocale(english ? en_US : zh_CN);
        dateAdapter.setLocale(english ? 'en-US' : 'zh-CN'); // 月份、星期的名称
      };
      apply(translateService.getCurrentLang());
      translateService.onLangChange.subscribe(e => apply(e.lang));
    }
  }
];

/** 非独立组件用到的 NZ 模块在这里统一导出，新增时只在本文件追加。分段切换用 app-segment。 */
@NgModule({
  exports: [
    NzAlertModule,
    NzAutocompleteModule,
    NzAvatarModule,
    NzBadgeModule,
    NzBreadCrumbModule,
    NzButtonModule,
    NzCardModule,
    NzCheckboxModule,
    NzDatePickerModule,
    NzDividerModule,
    NzDrawerModule,
    NzDropdownModule,
    NzEmptyModule,
    NzFormModule,
    NzIconModule,
    NzInputModule,
    NzLayoutModule,
    NzMenuModule,
    NzModalModule,
    NzPaginationModule,
    NzPopconfirmModule,
    NzRadioModule,
    NzSelectModule,
    NzSkeletonModule,
    NzSpinModule,
    NzSwitchModule,
    NzTableModule,
    NzTooltipModule
  ]
})
export class NgZorroModule { }
