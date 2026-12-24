import { Component, OnDestroy, ViewChild, ViewEncapsulation, ChangeDetectionStrategy } from '@angular/core';
import { NgProgressbar } from 'ngx-progressbar';
import { AppSettings, appSettings } from '@app/core/services/setting.service';
import { DialogService } from '@app/core/services/dialog.service';
import { EventService } from '@app/core/services/event.service';
import { HttpService } from '@app/core/services/http.service';
import { I18nService, I18nItem } from '@app/core/services/i18n.service';
import { MediaService } from '@app/core/services/media.service';
import { RouterService, RouterItem } from '@app/core/services/router.service';
import { SignalrService } from '@app/core/services/signalr.service';
import { ThemeService, ThemeItem } from '@app/core/services/theme.service';
import { ToastService } from '@app/core/services/toast.service';
import { PasswordComponent } from './password/password.component';
import { ProfileComponent } from './profile/profile.component';
import * as screenfull from 'screenfull';

// yzc 后端菜单图标仍是 Material ligature 名，这里只在显示层映射到 Ant Design 图标
const MENU_ICONS: { [key: string]: string } = {
  home: 'home',
  dashboard: 'dashboard',
  monitor: 'desktop',
  desktop_windows: 'desktop',
  devices: 'cluster',
  device_hub: 'cluster',
  settings: 'setting',
  build: 'tool',
  storage: 'database',
  assignment: 'file-text',
  list: 'ordered-list',
  inbox: 'inbox',
  language: 'global',
  people: 'team',
  person: 'user',
  account_circle: 'user',
  directions_car: 'car',
  directions_transit: 'car',
  swap_vertical_circle: 'swap',
  equalizer: 'dashboard',
  timeline: 'field-time',
  report: 'bar-chart',
  warning: 'warning',
  notifications: 'bell'
};

// 已删除页面可能仍留在服务端菜单表中，加载导航时统一屏蔽，避免出现无路由或未翻译的菜单。
const RETIRED_MENU_URLS = new Set([
  '/device/applydisplay',
  '/device/vinstruction',
  '/device/kernel-flow'
]);

// 设备组末尾固定顺序：报警记录、避让热点、业务操作日志
const DEVICE_TAIL_URLS = ['/device/alarms', '/device/evasion', '/device/userops'];

// 任务中心分组：业务任务、固定设备任务、四向车调度、四向车指令，按此顺序展示
const TASK_MENU_URLS = ['/device/vcontrol', '/device/instruction', '/device/vtask', '/device/vcommand'];

// 按路由覆盖菜单图标与语义配色（方案 1 彩色微徽章；图标均已在 ng-zorro.ts 静态注册）
const MENU_ROUTE_VISUALS: Record<string, { icon: string; dark: string; light: string }> = {
  '/device/monitor': { icon: 'desktop', dark: '#38bdf8', light: '#0284c7' },
  '/device/vcontrol': { icon: 'profile', dark: '#fbbf24', light: '#d97706' },
  '/device/instruction': { icon: 'control', dark: '#a78bfa', light: '#6366f1' },
  '/device/vtask': { icon: 'deployment-unit', dark: '#60a5fa', light: '#1677ff' },
  '/device/vcommand': { icon: 'ordered-list', dark: '#22d3ee', light: '#0891b2' },
  '/device/vcommandhis': { icon: 'history', dark: '#67e8f9', light: '#0e7490' },
  '/device/vvehicles': { icon: 'car', dark: '#34d399', light: '#059669' },
  '/device/deviceroute': { icon: 'node-index', dark: '#2dd4bf', light: '#0d9488' },
  '/device/applyhis': { icon: 'audit', dark: '#93c5fd', light: '#2563eb' },
  '/device/controlhis': { icon: 'history', dark: '#c4b5fd', light: '#7c3aed' },
  '/device/rmstaskhis': { icon: 'container', dark: '#7dd3fc', light: '#0369a1' },
  '/device/alarms': { icon: 'bell', dark: '#fb7185', light: '#e11d48' },
  '/device/evasion': { icon: 'fire', dark: '#fca5a5', light: '#dc2626' },
  '/device/userops': { icon: 'solution', dark: '#fdba74', light: '#c2410c' },
  '/basic/role': { icon: 'safety-certificate', dark: '#818cf8', light: '#4f46e5' },
  '/basic/user': { icon: 'user', dark: '#6ee7b7', light: '#047857' },
  '/basic/param': { icon: 'setting', dark: '#94a3b8', light: '#475569' },
  '/basic/log': { icon: 'file-text', dark: '#94a3b8', light: '#475569' }
};

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  standalone: false,
  selector: 'app-admin',
  templateUrl: './admin.component.html',
  styleUrls: ['./admin.component.scss'],
  encapsulation: ViewEncapsulation.None,
  queries: {
    _$progress: new ViewChild('$progress')
  }
})
export class AdminComponent implements OnDestroy {

  private _$progress: NgProgressbar;
  private _alive: boolean;
  private _onlineHub: any;
  private _messageHub: any;

  constructor(
    private _dialogService: DialogService,
    private _eventService: EventService,
    private _httpService: HttpService,
    private _i18nService: I18nService,
    private _mediaService: MediaService,
    private _routerService: RouterService,
    private _signalrService: SignalrService,
    private _themeService: ThemeService,
    private _toastService: ToastService
  ) {
    window['AndroidShell']?.setStatusBarColor(this._themeService.items.find(item => item.theme === _themeService.current).cbar);
    this._alive = true;
    this.init();
    this.online();
    this.message();
    this.layout.react(this._mediaService.current);
    this._mediaService.onchange.subscribe(this.layout.react);
  }

  ngOnDestroy(): void {
    this._alive = false;
    this._onlineHub?.stop();
    this._messageHub?.stop();
  }

  //设置
  public get settings(): AppSettings {
    return appSettings;
  }

  //布局
  public layout: {
    media?: string,
    sidenavpos?: string,
    sidenavfold?: boolean,
    sidenavopen?: boolean,
    settingsopen?: boolean,
    screenfull: any,
    react: (e: string) => void
  } = {
      screenfull: screenfull,
      react: e => {
        this.layout.sidenavpos = 'start';
        switch (this.layout.media = e) {
          case 'mobile':
            //mobile默认布局：导航抽屉收起
            this.layout.sidenavfold = true;
            this.layout.sidenavopen = false;
            this.layout.settingsopen = false;
            break;
          case 'tablet':
            //tablet默认布局：侧栏折叠成迷你条
            this.layout.sidenavfold = true;
            this.layout.sidenavopen = true;
            break;
          case 'monitor':
            //monitor默认布局：侧栏平铺
            this.layout.sidenavfold = false;
            this.layout.sidenavopen = true;
            break;
        }
      }
    };

  //侧栏折叠时的悬浮状态
  public siderHover: boolean = false;

  public get collapsed(): boolean {
    return this.layout.sidenavfold && this.layout.media !== 'mobile' && !this.siderHover;
  }

  public get siderWidth(): number {
    return this.collapsed ? 58 : 224;
  }

  // yzc 白绿主题侧栏是白底，用浅色菜单；其余深色侧栏用深色菜单，再由变量覆盖颜色
  public get menuTheme(): 'light' | 'dark' {
    return this.theme === 'green' ? 'light' : 'dark';
  }

  //账号
  public avatar: string = appSettings.defaultAvatar = 'data:image/jpeg;base64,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';
  public account: {
    name: string,
    avatar: string
  } = {
      name: '...',
      avatar: this.avatar
    };

  //菜单
  public menu: {
    items?: RouterItem[]
  } = {};

  public icon(name: string): string {
    if (!name) {
      return 'appstore';
    }
    return MENU_ICONS[name] || MENU_ICONS[name.toLowerCase()] || 'appstore';
  }

  private normalizedUrl(item: RouterItem): string {
    return this.firstUrl(item)
      .split('?')[0]
      .replace(/\/+$/, '')
      .toLowerCase();
  }

  public menuIcon(item: RouterItem): string {
    const url = this.normalizedUrl(item);
    return (url && MENU_ROUTE_VISUALS[url]?.icon) || this.icon(item.icon);
  }

  // 侧栏只有白绿主题是浅底
  public menuIconColor(item: RouterItem): string {
    return this.routeColor(item, this.theme === 'green');
  }

  // 顶栏只有深色主题是深底
  public pageIconColor(item: RouterItem): string {
    return this.routeColor(item, this.theme !== 'dark');
  }

  private routeColor(item: RouterItem, onLight: boolean): string {
    const entry = MENU_ROUTE_VISUALS[this.normalizedUrl(item)];
    if (entry) return onLight ? entry.light : entry.dark;
    return onLight ? '#1677ff' : '#60a5fa';
  }

  private _groupsSource: RouterItem[] = null;
  private _groupsCache: { key: string, items: RouterItem[] }[] = [];

  // yzc - 必须缓存：每次变更检测都返回新数组会让 *ngFor 反复销毁重建 nz-menu，菜单初始化又触发变更检测，形成死循环卡死页面
  public get groups(): { key: string, items: RouterItem[] }[] {
    if (this._groupsSource !== this.menu.items) {
      this._groupsSource = this.menu.items;
      this._groupsCache = this.buildGroups();
    }
    return this._groupsCache;
  }

  private buildGroups(): { key: string, items: RouterItem[] }[] {
    const result = [
      { key: 'monitor', items: [] as RouterItem[] },
      { key: 'tasks', items: [] as RouterItem[] },
      { key: 'device', items: [] as RouterItem[] },
      { key: 'system', items: [] as RouterItem[] }
    ];
    // 只调整展示用分组：已授权的根级报警记录、业务操作日志依次放在设备组末尾、系统组之前。
    // 沿用原对象的 active / media；不动路由树、默认首页或其他项的相对顺序。
    const tail: RouterItem[] = [];
    (this.menu.items || []).forEach(item => {
      if (DEVICE_TAIL_URLS.includes(item.url) && !item.children?.length) {
        if (!tail.some(x => x.url === item.url)) tail.push(item);
        return;
      }
      const group = result.find(itemGroup => itemGroup.key === this.groupOf(item));
      group && group.items.push(item);
    });
    tail.sort((a, b) => DEVICE_TAIL_URLS.indexOf(a.url) - DEVICE_TAIL_URLS.indexOf(b.url));
    result.find(group => group.key === 'device').items.push(...tail);
    // 任务中心各页按固定顺序展示，不依赖服务端菜单顺序
    const tasks = result.find(group => group.key === 'tasks');
    tasks.items.sort((a, b) => TASK_MENU_URLS.indexOf(this.firstUrl(a)) - TASK_MENU_URLS.indexOf(this.firstUrl(b)));
    return result.filter(group => group.items.length);
  }

  private groupOf(item: RouterItem): string {
    const url = this.firstUrl(item);
    if (/\/device\/monitor/.test(url)) {
      return 'monitor';
    }
    if (TASK_MENU_URLS.includes(url)) {
      return 'tasks';
    }
    if (/\/device/.test(url)) {
      return 'device';
    }
    return 'system';
  }

  private firstUrl(item: RouterItem): string {
    if (item.url) {
      return item.url;
    }
    for (const child of item.children || []) {
      const url = this.firstUrl(child);
      if (url) {
        return url;
      }
    }
    return '';
  }

  public get breadcrumbs(): RouterItem[] {
    const result: RouterItem[] = [];
    const visit = (items: RouterItem[], trail: RouterItem[]) => {
      (items || []).forEach(item => {
        if (item.active) {
          result.length = 0;
          result.push(...trail, item);
        }
        if (item.children) {
          visit(item.children, [...trail, item]);
        }
      });
    };
    visit(this.menu.items || [], []);
    return result;
  }

  // yzc 与 RouterService.focus 保持同款手风琴行为：展开时收拢同级及子级，再打开当前项
  public menuToggle(item: RouterItem, open: boolean): void {
    if (open) {
      const close = (list: RouterItem[]) => (list || []).forEach(child => {
        child.focus = false;
        if (child.children) {
          close(child.children);
        }
      });
      const parent = this.findParent(item);
      close(parent ? parent.children : this.menu.items);
    }
    else {
      item.focus = false;
      (item.children || []).forEach(child => child.focus = false);
    }
    item.focus = open;
  }

  private findParent(item: RouterItem): RouterItem | undefined {
    let found: RouterItem | undefined;
    const visit = (items: RouterItem[]) => {
      for (const candidate of items || []) {
        if ((candidate.children || []).some(child => child.id === item.id)) {
          found = candidate;
          return;
        }
        visit(candidate.children || []);
        if (found) {
          return;
        }
      }
    };
    visit(this.menu.items || []);
    return found;
  }

  //语言
  public get languages(): I18nItem[] {
    return this._i18nService.items;
  };
  public get language(): string {
    return this._i18nService.current;
  };
  public set language(value: string) {
    this._i18nService.current = value;
  };

  //主题
  public get themes(): ThemeItem[] {
    return this._themeService.items;
  };
  public get theme(): string {
    return this._themeService.current;
  };
  public set theme(value: string) {
    this._themeService.current = value;
    window['AndroidShell']?.setStatusBarColor(this._themeService.items.find(item => item.theme === value).cbar);
  };

  //初始化
  private async init(): Promise<void> {
    const response = await this._httpService.join(
      this._httpService.get('users/current'),
      this._httpService.get('users/current/routes')
    ).catch();
    if (response) {
      this.account.name = response[0].name;
      this.account.avatar = response[0].avatar || this.avatar;
      const items = response[1]
        .filter((item: any) => !this.isRetiredMenu(item))
        .map((item: any) => ({
          id: item.id,
          parent: item.parent,
          header: item.name,
          icon: item.icon || (item.parameter === '/device/alarms' ? 'notifications' : item.icon),
          url: item.parameter,
          media: item.media?.split(',').reduce((obj: any, item: string) => { return obj[item] = true, obj }, {})
        }));
      this.menu.items = this._routerService.init(items);
    }
  }

  private isRetiredMenu(item: any): boolean {
    const url = String(item?.parameter || '')
      .split('?')[0]
      .replace(/\/+$/, '')
      .toLowerCase();
    return RETIRED_MENU_URLS.has(url);
  }

  //上线
  private async online(): Promise<void> {
    if (this._alive) {
      const sessionAtConnect = localStorage.getItem('token');
      this._onlineHub = await this._signalrService.connect('identity', {
        kickout: async () => {
          this._onlineHub.stop();
          await this._dialogService.alert(this._i18nService.translate('shared.notification.kickout'));
          if (localStorage.getItem('token') !== sessionAtConnect) return;
          localStorage.removeItem('token');
          this._routerService.navigate('/auth/login');
        }
      }).catch(e => {
        if (e) {
          setTimeout(async () => await this.online(), 5000);
        }
      });
    }
  }

  //消息
  public messages: {
    count?: number,
    list?: {
      id: number,
      time: Date,
      subject: string,
      source: {
        name: string,
        avatar?: string
      }
    }[],
    open: (id?: number) => void
  } = {
      open: id => {
        this._routerService.navigate('/message', { id });
      }
    };
  private async message(): Promise<void> {
    const refresh = async (): Promise<void> => {
      const response: any = await this._httpService.get('users/current/messages?flag=false&limit=5').catch();
      if (response) {
        this.messages.count = response.total;
        this.messages.list = response.items;
      }
    }
    refresh();
    if (this._alive) {
      this._messageHub = await this._signalrService.connect('message', {
        notify: async () => {
          await refresh();
          if (this.messages.count > 0) {
            this._toastService.info(this._i18nService.translate('layouts.admin.message.notify'));
          }
        }
      }).catch(e => {
        if (e) {
          setTimeout(async () => await this.message(), 5000);
        }
      });
    }
    this._eventService.on('openMessage', refresh);
  }

  //账号配置
  public profile(e: any): void {
    const file = new FileReader();
    const uploader = e.target;
    if (uploader.files[0].size) {
      file.readAsDataURL(uploader.files[0]);
      file.onload = () => {
        this._dialogService.open(ProfileComponent, {
          width: '100vw',
          height: '100vh',
          maxWidth: '100vw',
          maxHeight: '100vh',
          restoreFocus: false,
          data: file.result
        }).then((result: string) => {
          uploader.value = null;
          if (result) {
            this.account.avatar = result;
          }
        });
      }
    }
  }

  //修改密码
  public password(): void {
    this._dialogService.open(PasswordComponent, { autoFocus: false });
  }

  //注销
  public logout(): void {
    this._$progress.progressRef = null;
    this._httpService.delete('sessions', { reason: 'Logout' }).catch(() => {});
    localStorage.removeItem('token');
    this._routerService.navigate('/auth/login');
  }
}
