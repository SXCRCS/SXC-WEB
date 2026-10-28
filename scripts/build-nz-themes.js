/**
 * 编译 NG-ZORRO 三套主题 css → 前端项目 src/assets/themes/{light,dark,green}.css
 *
 * 用法（在前端项目根目录执行，用项目自带的 less）：
 *   node scripts/build-nz-themes.js
 *   项目没装 less 时：在任意目录 npm i less@4，再设 NODE_PATH=该目录/node_modules 后运行
 *
 * 说明：
 * - 主色、底色要与 src/app/theme/tokens.scss 保持一致，改色时两边一起改，然后重跑本脚本。
 * - 不包含 antd 的全局 reset（style/core/global.less：body 字体/底色、h1~h6/p/a/ul 边距与颜色、全局 box-sizing 等），
 *   避免迁移期影响 Material 页面；NZ 组件自身需要的 box-sizing 由 base.less 按 .ant-* 范围提供。
 *   阶段 6 去掉 Material 后，如需要可把 global.less 加回 ENTRY。
 * - 包含全部 NZ 组件样式（components.less），之后新增 NZ 模块不用重新编译。
 */
const fs = require('fs');
const path = require('path');

const projectRoot = process.cwd();
const nzRoot = path.join(projectRoot, 'node_modules', 'ng-zorro-antd');
if (!fs.existsSync(nzRoot)) {
  console.error('请在前端项目根目录下运行，未找到 node_modules/ng-zorro-antd');
  process.exit(1);
}
let less;
try { less = require(require.resolve("less", { paths: [projectRoot] })); } catch { less = require("less"); } // 项目未装 less 时，用 NODE_PATH 指向任意装了 less 的目录
const nzVersion = require(path.join(nzRoot, 'package.json')).version;
const outDir = path.join(projectRoot, 'src', 'assets', 'themes');

// NG-ZORRO 12+ 的 less 入口需要先定义 @root-entry-name（参考 node_modules/ng-zorro-antd/style/default.less）
const ENTRY = (base) => `
@root-entry-name: default;
@import "${base}";
@import "style/mixins/index";
@import "style/core/base";
@import "style/core/iconfont";
@import "style/core/motion";
@import "style/patch.less";
@import "components.less";
// NG-ZORRO 12+ 把 .ant-* 的 box-sizing 挪进了 global.less（本脚本不引入），这里按原范围补回，否则带 padding 的控件高度会被撑大
[class^=ant-],[class*= ant-],[class^=ant-] *,[class*= ant-] *,[class^=ant-] *::before,[class*= ant-] *::before,[class^=ant-] *::after,[class*= ant-] *::after { box-sizing: border-box; }
`;

// 与 tokens.scss 对应；less 变量后定义者生效，所以写在 ENTRY 之后
const THEMES = {
  light: {
    base: 'style/themes/default.less',
    vars: {
      'primary-color': '#1677ff',
      'link-color': '#1677ff',
      'success-color': '#52c41a',
      'warning-color': '#faad14',
      'error-color': '#ff4d4f',
      'body-background': '#f5f5f5',
      'layout-body-background': '#f5f5f5',
      'layout-header-background': '#001529',
      'text-color': '#1f1f1f',
      'text-color-secondary': '#595959',
      'heading-color': '#1f1f1f',
      'border-color-base': '#d9d9d9',
      'border-color-split': '#f0f0f0',
      'border-radius-base': '6px',
      'card-radius': '8px',
      'checkbox-border-radius': '6px', // yzc 与 NG-ZORRO 11 时期一致（11 用 border-radius-base）
      'font-family': `-apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Microsoft YaHei', Roboto, 'Helvetica Neue', Arial, sans-serif`
    }
  },
  dark: {
    base: 'style/themes/dark.less',
    vars: {
      'primary-color': '#1668dc',
      'link-color': '#69b1ff',
      'success-color': '#52c41a',
      'warning-color': '#d89614',
      'error-color': '#ff4d4f',
      'body-background': '#0b1016',
      'component-background': '#121a23',
      'popover-background': '#1a2430',
      'layout-body-background': '#0b1016',
      'layout-header-background': '#121a23',
      'layout-sider-background': '#0f161e',
      'menu-dark-bg': '#0f161e',
      'menu-dark-inline-submenu-bg': '#0b1016',
      'menu-dark-item-active-bg': '#1668dc',
      'menu-dark-color': '#a7b4c6',
      'table-header-bg': '#16202b',
      'table-row-hover-bg': '#16202b',
      'item-hover-bg': '#16202b',
      'text-color': '#e6edf3',
      'text-color-secondary': '#8b9bb0',
      'heading-color': '#e6edf3',
      'border-color-base': '#2b3a4b',
      'border-color-split': '#1f2a36',
      'border-radius-base': '6px',
      'card-radius': '8px',
      'checkbox-border-radius': '6px', // yzc 与 NG-ZORRO 11 时期一致（11 用 border-radius-base）
      'font-family': `-apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Microsoft YaHei', Roboto, 'Helvetica Neue', Arial, sans-serif`
    }
  },
  green: {
    base: 'style/themes/default.less',
    vars: {
      'primary-color': '#00a76f', // yzc 白绿主色（2026-10-24 用户确认）
      'link-color': '#00a76f',
      'success-color': '#52c41a',
      'warning-color': '#faad14',
      'error-color': '#ff4d4f',
      'body-background': '#f6faf8',
      'layout-body-background': '#f6faf8',
      'layout-header-background': '#ffffff',
      'layout-sider-background': '#ffffff',
      'table-header-bg': '#f3f8f5',
      'text-color': '#1f2a24',
      'text-color-secondary': '#56635b',
      'heading-color': '#1f2a24',
      'border-color-base': '#d9e3dd',
      'border-color-split': '#edf2ef',
      'border-radius-base': '6px',
      'card-radius': '8px',
      'checkbox-border-radius': '6px', // yzc 与 NG-ZORRO 11 时期一致（11 用 border-radius-base）
      'font-family': `-apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Microsoft YaHei', Roboto, 'Helvetica Neue', Arial, sans-serif`
    }
  }
};

(async () => {
  fs.mkdirSync(outDir, { recursive: true });
  for (const [name, theme] of Object.entries(THEMES)) {
    const vars = Object.entries(theme.vars).map(([k, v]) => `@${k}: ${v};`).join('\n');
    const source = ENTRY(theme.base) + '\n' + vars + '\n';
    const result = await less.render(source, {
      filename: path.join(nzRoot, `__theme-${name}.less`),
      paths: [nzRoot],
      javascriptEnabled: true,
      compress: true
    });
    const header = `/* NG-ZORRO ${nzVersion} 主题：${name}，由 scripts/build-nz-themes.js 生成，请勿手改 */\n`;
    const file = path.join(outDir, `${name}.css`);
    fs.writeFileSync(file, header + result.css, 'utf8');
    console.log(`${name}.css  ${(fs.statSync(file).size / 1024).toFixed(1)} KB`);
  }
})().catch(e => {
  console.error(e.message || e);
  process.exit(1);
});
