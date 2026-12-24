/**
 * 把编译出的 NG-ZORRO 主题接到 src/app/theme/tokens.scss 的变量上：
 * 圆角 → 三档平滑圆角，写死的过渡时长/曲线 → --app-dur-* / --app-ease-*，浮层进出场 → 统一的位移淡入。
 * 只处理编译结果里的取值，不在外面另写覆盖样式。NG-ZORRO 升级后重跑 build-nz-themes.js 即可。
 */
const COLOR = /^(color|background|background-color|border|border-color|fill|stroke)$/;
const MOVE = /^(transform|opacity|visibility)$/;
// 展开收起、侧栏宽度本来就靠尺寸变化撑开内容，保留属性，只统一时长
const KEEP_SIZE = /ant-motion-collapse|ant-show-help|ant-alert|ant-layout-sider|ant-menu/;

// build-nz-themes.js 里用这几个尺寸表示三档圆角
const SHAPES = { '5px': 'var(--app-shape-sm)', '6px': 'var(--app-shape)', '14px': 'var(--app-shape-lg)' };

// 起止两帧都写全：进出场类自带 scale(0) 等初始样式，缺一帧就会从那里插值
const REST = 'opacity:1;transform:none';
const ENTER_LEAVE = {
  antZoomIn: ['opacity:0;transform:translateY(16px) scale(.985)', REST],
  antZoomOut: [REST, 'opacity:0;transform:translateY(8px)'],
  antZoomBigIn: ['opacity:0;transform:translateY(4px)', REST],
  antZoomBigOut: [REST, 'opacity:0;transform:none'],
  antSlideUpIn: ['opacity:0;transform:translateY(-6px)', REST],
  antSlideUpOut: [REST, 'opacity:0;transform:translateY(-4px)'],
  antSlideDownIn: ['opacity:0;transform:translateY(6px)', REST],
  antSlideDownOut: [REST, 'opacity:0;transform:translateY(4px)']
};

/** 按顶层逗号拆分，不拆 cubic-bezier() 里的 */
const splitList = value => value.split(/,(?![^(]*\))/).map(item => item.trim());

function transition(value, keepSize) {
  if (/^none/.test(value)) {
    return value;
  }
  const important = /!important/.test(value) ? ' !important' : '';
  const parts = splitList(value.replace(/\s*!important/, '')).flatMap(item => {
    const property = item.match(/^[a-z-]+/)?.[0];
    if (keepSize) {
      return `${property} var(--app-dur-base) var(--app-ease-out)`;
    }
    if (property === 'all') {
      return ['color', 'background-color', 'border-color', 'opacity'].map(name => `${name} var(--app-dur-fast)`)
        .concat('transform var(--app-dur-base) var(--app-ease-out)');
    }
    if (COLOR.test(property)) {
      return `${property} var(--app-dur-fast)`;
    }
    return MOVE.test(property) ? `${property} var(--app-dur-base) var(--app-ease-out)` : [];
  });
  return parts.length ? parts.join(',') + important : 'none';
}

function declaration(property, value, selector) {
  switch (property) {
    case 'transition':
      return `transition:${transition(value, KEEP_SIZE.test(selector))}`;
    case 'animation-duration':
      return `animation-duration:var(--app-dur-${parseFloat(value) <= .1 || /-leave/.test(selector) ? 'fast' : 'base'})`;
    case 'animation':
      return /infinite/.test(value) ? undefined
        : 'animation:' + value.replace(/\.\d+s/, 'var(--app-dur-base)').replace(/cubic-bezier\([^)]*\)|ease-in-out/, 'var(--app-ease-out)');
    case 'animation-timing-function':
      return `animation-timing-function:var(--app-ease-${/-leave/.test(selector) ? 'in' : 'out'})`;
    case 'border-radius':
      return SHAPES[value] ? `border-radius:${SHAPES[value]};corner-shape:var(--app-corner)`
        // 只圆一侧的（表头、弹窗头尾、组合控件）改为直角，由外框负责圆角
        : /\b(5|6|14)px\b/.test(value) ? 'border-radius:0' : undefined;
  }
}

/** 按钮只在键盘聚焦时高亮，鼠标点过之后不一直亮着 */
const buttonFocus = selector => selector.replace(/(\.ant-btn[^,{]*):focus(?![-\w])/g, '$1:focus-visible');

module.exports = function applyTokens(css) {
  css = css.replace(/([^{}]+)\{([^{}]*)\}/g, (rule, selector, body) => `${buttonFocus(selector)}{${body.split(/;(?![^(]*\))/).map(item => {
    const at = item.indexOf(':');
    return declaration(item.slice(0, at), item.slice(at + 1), selector) ?? item;
  }).join(';')}}`);
  for (const [name, [from, to]] of Object.entries(ENTER_LEAVE)) {
    const pattern = new RegExp(`@keyframes ${name}\\{(?:[^{}]*\\{[^{}]*\\})*\\}`, 'g');
    if (!pattern.test(css)) {
      throw new Error(`主题里找不到进出场动画 ${name}，NG-ZORRO 可能改名了`);
    }
    css = css.replace(pattern, `@keyframes ${name}{0%{${from}}100%{${to}}}`);
  }
  return css;
};
