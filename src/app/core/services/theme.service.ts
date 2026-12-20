import { Injectable, EventEmitter } from '@angular/core';

export interface ThemeItem {
  theme: string, // 主题 id，对应根节点类名 theme-xxx 和 assets/themes/xxx.css
  base: string, // 基调 light / dark（监控画布等按它取色）
  desc: string, // 名称的 i18n key
  c1st: string, // 主题色块：左上（主色）
  c2nd: string, // 主题色块：右下（侧栏色）
  preview: {
    bg: string, // 主题预览底色
    accent: string // 主题预览强调色
  },
  cbar: string, // 安卓壳状态栏色（主界面，ARGB）
  cbg: string // 安卓壳状态栏色（登录页，ARGB）
}

export const themeItems: ThemeItem[] = [
  {
    theme: "light",
    base: "light",
    desc: "theme.light",
    c1st: "#1677ff",
    c2nd: "#001529",
    preview: { bg: "#f2f5f9", accent: "#1677ff" },
    cbar: "#ffffffff",
    cbg: "#fff2f5f9"
  },
  {
    theme: "dark",
    base: "dark",
    desc: "theme.dark",
    c1st: "#1668dc",
    c2nd: "#0f161e",
    preview: { bg: "#0b1016", accent: "#1668dc" },
    cbar: "#ff121a23",
    cbg: "#ff0b1016"
  },
  {
    theme: "green",
    base: "light",
    desc: "theme.green",
    c1st: "#00a76f",
    c2nd: "#ffffff",
    preview: { bg: "#f6faf8", accent: "#00a76f" },
    cbar: "#ffffffff",
    cbg: "#fff6faf8"
  }
];

// yzc 旧主题值映射：老用户 localStorage 里存的旧主题落到新三套之一
const legacyThemes: { [key: string]: string } = {
  'default': 'light',
  'colorful': 'light',
  'light': 'light',
  'dark': 'dark',
  'industrial-dark': 'dark'
};

const DEFAULT_THEME = 'light';

// yzc 重新编译 assets/themes/*.css 后把这个版本号加一，避免现场浏览器用缓存的旧样式
const NZ_THEME_VERSION = '22.1.2-3';

@Injectable({
  providedIn: 'root'
})
export class ThemeService {

  private _current: string;

  constructor() {
    const stored = localStorage.getItem('theme');
    this._current = this.normalize(stored);
    // yzc 旧值/非法值改写成新主题 id，之后各处（含 index.html 启动加载圈）读到的都是新值
    if (stored !== this._current) {
      localStorage.setItem('theme', this._current);
    }
    this.applyNzTheme(this._current);
    this.onchange.emit(this._current);
  }

  public get items(): ThemeItem[] {
    return themeItems;
  }

  public get current(): string {
    return this._current;
  }

  public set current(value: string) {
    value = this.normalize(value);
    localStorage.setItem('theme', value);
    this.applyNzTheme(value);
    this.onchange.emit(this._current = value);
  }

  public onchange: EventEmitter<string> = new EventEmitter();

  // 把任意主题值规范成新三套之一
  private normalize(value: string): string {
    // yzc 已是新主题 id 直接用；旧 id 走映射；空值或未知值用浅色
    if (themeItems.some(item => item.theme === value)) {
      return value;
    }
    return legacyThemes[value] || DEFAULT_THEME;
  }

  // 切换 NG-ZORRO 主题样式：新 <link> 加载完再移除旧的，避免切换瞬间组件无样式
  private applyNzTheme(theme: string): void {
    const href = `assets/themes/${theme}.css?v=${NZ_THEME_VERSION}`;
    const current = document.getElementById('nz-theme') as HTMLLinkElement;
    if (current?.getAttribute('href') === href) {
      return;
    }
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.id = 'nz-theme';
    link.setAttribute('href', href);
    if (current) {
      // 连续快速切换时可能有多个旧 <link>，新样式加载完后一并移除
      current.removeAttribute('id');
      current.setAttribute('data-nz-theme-old', '');
      const remove = () => document.querySelectorAll('link[data-nz-theme-old]').forEach(item => item.remove());
      link.onload = remove;
      link.onerror = remove;
      current.after(link);
    }
    else {
      // yzc 放在应用样式（styles.css）之前，同优先级时以项目自己的样式为准
      const first = document.head.querySelector('link[rel="stylesheet"], style');
      document.head.insertBefore(link, first);
    }
  }
}
