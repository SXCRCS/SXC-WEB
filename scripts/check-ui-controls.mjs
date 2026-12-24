// 检查页面有没有绕开全站控件：自写按钮、原生下拉和日期框、写死的过渡时长、用了 nz 指令却没引模块（不报错但没样式），
// 以及页面自己重写外壳、筛选条、表格、状态、标签这些全局样式已经有的东西。
// 用法：npm run check:ui
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const app = path.join(root, 'src/app');

const files = fs.readdirSync(app, { recursive: true }).map(f => String(f).replace(/\\/g, '/'))
  .filter(f => /\.(html|scss|ts)$/.test(f));
const read = f => fs.readFileSync(path.join(app, f), 'utf8');
const problems = [];

const MARKUP = [
  [/<button\b(?=[^>]*>)(?![^>]*\b(?:nz-button|app-tile|app-plain|appSegmentItem)\b)[^>]*>/g, '按钮要用 nz-button、app-action-button，整块可点的用 class="app-tile" 或 "app-plain"'],
  [/<select\b/g, '下拉用 nz-select'],
  [/<input\b[^>]*\btype="date"/g, '日期用 app-date-range 或 nz-date-picker'],
  [/<input\b(?![^>]*\b(?:nz-input|nz-checkbox|type="file"|data-native)\b)[^>]*>/g, '输入框用 nz-input']
];
// 动画时长写死；无限循环的状态动画不算
const TIMING = /\b(transition|animation)\s*:\s*(?![^;]*\binfinite\b)[^;{}]*?(?<![\w-])\d*\.?\d+m?s\b/g;

// 全局样式已有的类，页面里不能再定义同名或同用途的一份（监控页和它的悬浮窗有自己的布局，不检查）
const GLOBAL = 'src/app/theme/ 已有全局样式，页面只写自己独有的内容';
const SCOPED = [
  [/^\s*\.(?:ws-(?:page|topbar|title|sub|mono|kpi|filter|table|card|pane|pager|sort|rank|chip|alert)[\w-]*|app-(?:status|tag|tile|plain)[\w-]*)\s*(?:\{|,)/gm, GLOBAL],
  [/^\s*\.(?:kpi-(?:pill|chip|group|strip)|filter-?(?:strip|bar)|page-topbar|page-title|pager-bar|sort-btn|sort-arrow|rank-badge|mono|sync-stamp)\s*(?:\{|,)/gm, `用对应的 ws-* 代替；${GLOBAL}`],
  [/^\s*\.[\w-]*-(?:pill|badge|tag)\s*\{[^{}]*border-radius/gm, '小标签用 app-tag'],
  [/^::ng-deep\s+\.(?:ant|app|ws)-/gm, '::ng-deep 前要有 :host 或本页的类，否则会影响全站']
];

const NEEDS = { 'nz-button': 'NzButtonModule', 'nz-icon': 'NzIconModule', 'nz-input': 'NzInputModule', 'nz-tooltip': 'NzTooltipModule' };

for (const f of files) {
  const code = read(f);
  const at = index => `${f}:${code.slice(0, index).split('\n').length}`;
  if (!f.endsWith('.scss')) {
    for (const [rule, message] of MARKUP) {
      for (const m of code.matchAll(rule)) problems.push(`${at(m.index)}  ${message}`);
    }
  }
  if (!f.endsWith('.html')) {
    for (const m of code.matchAll(TIMING)) problems.push(`${at(m.index)}  过渡时长用 --app-dur-*：${m[0].trim().slice(0, 60)}`);
  }
  if (!f.endsWith('.html') && f.startsWith('routes/') && !/^routes\/device\/(monitor|daily-tasks)\//.test(f)) {
    for (const [rule, message] of SCOPED) {
      for (const m of code.matchAll(rule)) problems.push(`${at(m.index + m[0].search(/\S/))}  ${m[0].trim().split(/\s*[{,]/)[0]} ${message}`);
    }
  }
  if (f.endsWith('.ts') && /standalone:\s*true/.test(code) && /@Component/.test(code)) {
    const url = code.match(/templateUrl:\s*'([^']+)'/)?.[1];
    const markup = url ? read(path.posix.join(path.posix.dirname(f), url)) : code;
    if (/imports:[^\]]*\b(SharedModule|NgZorroModule)\b/.test(code)) continue;
    for (const [attr, module] of Object.entries(NEEDS)) {
      if (new RegExp(`<\\w[^>]*\\s${attr}[\\s>]`).test(markup) && !code.includes(module)) problems.push(`${f}  用了 ${attr} 但没有引入 ${module}`);
    }
  }
}

if (problems.length) {
  console.error(problems.join('\n'));
  console.error(`\n共 ${problems.length} 处`);
  process.exit(1);
}
console.log('控件检查通过');
