import { APP_INITIALIZER, NgModule, Provider } from '@angular/core';
import { registerLocaleData } from '@angular/common';
import zh from '@angular/common/locales/zh';
import { TranslateService } from '@ngx-translate/core';
import { NZ_CONFIG, NzConfig } from 'ng-zorro-antd/core/config';
import { NZ_I18N, NzI18nService, zh_CN, en_US } from 'ng-zorro-antd/i18n';
import { NZ_ICONS, NzIconModule } from 'ng-zorro-antd/icon';
import { NzAffixModule } from 'ng-zorro-antd/affix';
import { NzAlertModule } from 'ng-zorro-antd/alert';
import { NzAutocompleteModule } from 'ng-zorro-antd/auto-complete';
import { NzAvatarModule } from 'ng-zorro-antd/avatar';
import { NzBackTopModule } from 'ng-zorro-antd/back-top';
import { NzBadgeModule } from 'ng-zorro-antd/badge';
import { NzBreadCrumbModule } from 'ng-zorro-antd/breadcrumb';
import { NzButtonModule } from 'ng-zorro-antd/button';
import { NzCardModule } from 'ng-zorro-antd/card';
import { NzCheckboxModule } from 'ng-zorro-antd/checkbox';
import { NzCollapseModule } from 'ng-zorro-antd/collapse';
import { NzDatePickerModule } from 'ng-zorro-antd/date-picker';
import { NzDescriptionsModule } from 'ng-zorro-antd/descriptions';
import { NzDividerModule } from 'ng-zorro-antd/divider';
import { NzDrawerModule } from 'ng-zorro-antd/drawer';
import { NzDropDownModule } from 'ng-zorro-antd/dropdown';
import { NzEmptyModule } from 'ng-zorro-antd/empty';
import { NzFormModule } from 'ng-zorro-antd/form';
import { NzGridModule } from 'ng-zorro-antd/grid';
import { NzInputModule } from 'ng-zorro-antd/input';
import { NzInputNumberModule } from 'ng-zorro-antd/input-number';
import { NzLayoutModule } from 'ng-zorro-antd/layout';
import { NzListModule } from 'ng-zorro-antd/list';
import { NzMenuModule } from 'ng-zorro-antd/menu';
import { NzMessageModule } from 'ng-zorro-antd/message';
import { NzModalModule } from 'ng-zorro-antd/modal';
import { NzNotificationModule } from 'ng-zorro-antd/notification';
import { NzPageHeaderModule } from 'ng-zorro-antd/page-header';
import { NzPaginationModule } from 'ng-zorro-antd/pagination';
import { NzPopconfirmModule } from 'ng-zorro-antd/popconfirm';
import { NzPopoverModule } from 'ng-zorro-antd/popover';
import { NzProgressModule } from 'ng-zorro-antd/progress';
import { NzRadioModule } from 'ng-zorro-antd/radio';
import { NzResultModule } from 'ng-zorro-antd/result';
import { NzSelectModule } from 'ng-zorro-antd/select';
import { NzSkeletonModule } from 'ng-zorro-antd/skeleton';
import { NzSliderModule } from 'ng-zorro-antd/slider';
import { NzSpaceModule } from 'ng-zorro-antd/space';
import { NzSpinModule } from 'ng-zorro-antd/spin';
import { NzStatisticModule } from 'ng-zorro-antd/statistic';
import { NzStepsModule } from 'ng-zorro-antd/steps';
import { NzSwitchModule } from 'ng-zorro-antd/switch';
import { NzTableModule } from 'ng-zorro-antd/table';
import { NzTabsModule } from 'ng-zorro-antd/tabs';
import { NzTagModule } from 'ng-zorro-antd/tag';
import { NzTimePickerModule } from 'ng-zorro-antd/time-picker';
import { NzTimelineModule } from 'ng-zorro-antd/timeline';
import { NzToolTipModule } from 'ng-zorro-antd/tooltip';
import { NzTreeModule } from 'ng-zorro-antd/tree';
import { NzTypographyModule } from 'ng-zorro-antd/typography';
import { NzUploadModule } from 'ng-zorro-antd/upload';
import { IconDefinition } from '@ant-design/icons-angular';
import {
  // 线框图标（NG-ZORRO 组件内部用到的 down/close/search/calendar 等已自动注册，这里不重复）
  AimOutline, AlertOutline, ApartmentOutline, ApiOutline, AppstoreOutline, ArrowDownOutline, ArrowLeftOutline,
  ArrowRightOutline, ArrowUpOutline, ArrowsAltOutline, AuditOutline, BarChartOutline, BellOutline, BgColorsOutline,
  BlockOutline, BorderOuterOutline, BranchesOutline, BuildOutline, BulbOutline, CameraOutline, CarOutline,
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
  BlockOutline, BorderOuterOutline, BranchesOutline, BuildOutline, BulbOutline, CameraOutline, CarOutline,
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
  message: { nzMaxStack: 5 },
  notification: { nzMaxStack: 5 }
};

/**
 * 全局只需提供一次的 NG-ZORRO 配置（图标、语言、全局配置），在 AppModule 的 providers 里引入。
 * 放在根注入器，避免懒加载模块重复创建。
 */
export const NG_ZORRO_ROOT_PROVIDERS: Provider[] = [
  { provide: NZ_ICONS, useValue: ICONS },
  { provide: NZ_I18N, useValue: zh_CN },
  { provide: NZ_CONFIG, useValue: NZ_GLOBAL_CONFIG },
  {
    // NG-ZORRO 组件语言跟随现有的 ngx-translate 语言切换
    provide: APP_INITIALIZER,
    multi: true,
    deps: [TranslateService, NzI18nService],
    useFactory: (translateService: TranslateService, nzI18nService: NzI18nService) => () => {
      // yzc 语言以 en 开头用英文包，其余（zh-CN 等）都用中文包
      const apply = (lang: string) => nzI18nService.setLocale(/^en/i.test(lang || '') ? en_US : zh_CN);
      apply(translateService.currentLang);
      translateService.onLangChange.subscribe(e => apply(e.lang));
    }
  }
];

/**
 * 迁移期与 MaterialModule 并存。阶段 2～5 用到的 NZ 组件在这里一次性导出，
 * 各阶段只用不改；确需新增模块时只在本文件追加。
 * 注：NG-ZORRO 11 没有 segmented，用 nz-radio-group + nzButtonStyle="solid" 代替。
 */
@NgModule({
  exports: [
    NzAffixModule,
    NzAlertModule,
    NzAutocompleteModule,
    NzAvatarModule,
    NzBackTopModule,
    NzBadgeModule,
    NzBreadCrumbModule,
    NzButtonModule,
    NzCardModule,
    NzCheckboxModule,
    NzCollapseModule,
    NzDatePickerModule,
    NzDescriptionsModule,
    NzDividerModule,
    NzDrawerModule,
    NzDropDownModule,
    NzEmptyModule,
    NzFormModule,
    NzGridModule,
    NzIconModule,
    NzInputModule,
    NzInputNumberModule,
    NzLayoutModule,
    NzListModule,
    NzMenuModule,
    NzMessageModule,
    NzModalModule,
    NzNotificationModule,
    NzPageHeaderModule,
    NzPaginationModule,
    NzPopconfirmModule,
    NzPopoverModule,
    NzProgressModule,
    NzRadioModule,
    NzResultModule,
    NzSelectModule,
    NzSkeletonModule,
    NzSliderModule,
    NzSpaceModule,
    NzSpinModule,
    NzStatisticModule,
    NzStepsModule,
    NzSwitchModule,
    NzTableModule,
    NzTabsModule,
    NzTagModule,
    NzTimePickerModule,
    NzTimelineModule,
    NzToolTipModule,
    NzTreeModule,
    NzTypographyModule,
    NzUploadModule
  ]
})
export class NgZorroModule { }
