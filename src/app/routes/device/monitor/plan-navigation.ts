/** Preserve named floors and installed translations; never print a missing route key. */
export interface LevelI18n { readonly current: string; translate(key: string): string; }
export function levelName(item: unknown, index: number, language?: LevelI18n): string {
  const label = typeof item === 'string' ? item.trim() : '';
  const text = label && language?.translate(label);
  if (text && text !== label && !text.startsWith('routes.')) return text;
  if (label && !label.startsWith('routes.')) return label;
  return /^en/i.test(language?.current || '') ? 'Floor ' + (index + 1) : (index + 1) + ' 层';
}

/** Independent perspective navigation. It never changes the operational 2D layer or the feed. */
export type FloorBadge = { occupied: number | null; alarms: number };
export class PlanNavigation {
  private readonly nav = document.createElement('nav');
  private readonly stack = document.createElement('div');
  private readonly home = document.createElement('button');
  private readonly machine = document.createElement('select');
  private readonly key = document.createElement('small');
  private locale: string;
  private readonly planar = document.createElement('button');
  private readonly status = document.createElement('output');
  private readonly buttons: HTMLButtonElement[] = [];
  private readonly badges: HTMLElement[] = [];
  private readonly up = document.createElement('button');
  private readonly down = document.createElement('button');

  constructor(host: HTMLElement, count: number, private names: string[], lifts: string[],
    private change: (floor: number, shaft?: string) => void, openPlan: (index: number) => void, private lang?: LevelI18n) {
    this.nav.className = 'plan-index';
    this.nav.setAttribute('aria-label', '透视分层');
    this.nav.addEventListener('wheel', event => event.stopPropagation(), { passive: true });
    this.nav.addEventListener('pointerdown', event => event.stopPropagation());
    this.nav.addEventListener('keydown', event => event.stopPropagation());
    const button = (node: HTMLButtonElement, label: string, text: string, action: () => void) => {
      node.setAttribute('aria-label', label);
      node.type = 'button'; node.textContent = text; node.onclick = action;
    };
    button(this.home, '显示全库透视', '全库', () => this.change(-1));
    button(this.up, '向上滚动楼层', '⌃', () => this.stack.scrollBy({ top: -118 }));
    button(this.down, '向下滚动楼层', '⌄', () => this.stack.scrollBy({ top: 118 }));
    const key = this.key;
    key.textContent = '层 · 有货';
    button(this.planar, '进入当前层平面图', '平面图', () => openPlan(Number(this.planar.dataset.floor)));
    this.nav.append(this.home, key, this.up, this.stack, this.down, this.planar);
    this.stack.className = 'level-list';
    this.home.className = this.planar.className = 'ant-btn ant-btn-default ant-btn-sm';
    this.up.className = this.down.className = 'ant-btn ant-btn-text ant-btn-sm';
    this.machine.className = 'ant-input ant-input-sm';
    for (let i = count - 1; i >= 0; i--) {
      const node = document.createElement('button');
      const label = levelName(names[i], i, lang);
      button(node, '透视聚焦 ' + label, (i + 1) + 'F', () => this.change(i));
      node.className = 'app-tile';
      node.dataset.level = String(i + 1);
      node.append(this.badges[i] = document.createElement('small'));
      this.stack.append(this.buttons[i] = node);
    }
    this.stack.onkeydown = event => {
      const i = this.buttons.indexOf(event.target as HTMLButtonElement);
      if (i < 0) return;
      const target = event.key === 'Home' ? count - 1 : event.key === 'End' ? 0 :
        event.key === 'ArrowUp' ? i + 1 : event.key === 'ArrowDown' ? i - 1 : -1;
      if (this.buttons[target]) {
        event.preventDefault(); this.buttons[target].focus();
      }
    };
    if (lifts.length) {
      this.machine.setAttribute('aria-label', '单独查看提升机井道');
      this.machine.append(new Option('井道', ''));
      lifts.forEach(id => this.machine.append(new Option(id, id)));
      this.machine.onchange = () => this.change(-1, this.machine.value);
      this.nav.append(this.machine, this.status);
    }
    this.localize();
    host.append(this.nav);
    this.mode(-1);
  }

  private localize(): void {
    this.locale = this.lang?.current || '';
    const en = /^en/i.test(this.locale);
    this.nav.setAttribute('aria-label', en ? '3D floor index' : '透视分层');
    this.home.textContent = en ? 'All' : '全库';
    this.home.setAttribute('aria-label', en ? 'Show entire warehouse' : '显示全库透视');
    this.key.textContent = en ? 'F · Used' : '层 · 有货';
    this.up.setAttribute('aria-label', en ? 'Scroll levels up' : '向上滚动楼层');
    this.down.setAttribute('aria-label', en ? 'Scroll levels down' : '向下滚动楼层');
    this.planar.textContent = en ? '2D' : '平面图';
    this.planar.setAttribute('aria-label', en ? 'Open floor plan' : '进入当前层平面图');
    this.machine.setAttribute('aria-label', en ? 'Show a lift shaft' : '单独查看提升机井道');
    if (this.machine.options.length) this.machine.options[0].text = en ? 'Lift' : '井道';
    this.buttons.forEach((button,i) => {
      const label = levelName(this.names[i], i, this.lang);
      button.setAttribute('aria-label', (en ? 'Focus ' : '透视聚焦 ') + label);
    });
  }

  mode(index: number, shaft = ''): void {
    const all = index < 0 && !shaft;
    this.home.setAttribute('aria-pressed', String(all));
    this.home.classList.toggle('ant-btn-primary', all);
    this.home.classList.toggle('ant-btn-default', !all);
    this.planar.hidden = index < 0;
    // The live monitor repeats mode() on every packet. Never override a manual scroll
    // unless the inspected floor actually changed.
    const recenter = this.planar.dataset.floor !== String(index);
    this.planar.dataset.floor = String(index);
    this.machine.value = shaft;
    this.status.hidden = !shaft;
    this.buttons.forEach((btn, i) => {
      btn.setAttribute('aria-pressed', String(index === i));
      btn.classList.toggle('is-on', index === i);
    });
    const current = this.buttons[index];
    if (recenter && current) this.stack.scrollTop = current.offsetTop - .5 * (this.stack.clientHeight - current.offsetHeight);
  }

  update(rows: FloorBadge[], status: string): void {
    if ((this.lang?.current || '') !== this.locale) this.localize();
    const en = /^en/i.test(this.locale);
    rows.forEach(({ occupied, alarms }, i) => {
      const node = this.badges[i];
      const label = alarms ? '! ' + alarms : occupied === null ? '·' : String(occupied);
      if (node.textContent !== label) node.textContent = label;
      node.classList.toggle('alarm', alarms > 0);
      const title = en ? (i + 1) + 'F · Occupied ' + (occupied ?? 'unknown') + ' · Alerts ' + alarms :
        (i + 1) + 'F · 有货货位 ' + (occupied ?? '未知') + ' · 异常设备 ' + alarms;
      if (this.buttons[i].title !== title) {
        this.buttons[i].title = title;
        node.setAttribute('aria-label', title);
      }
    });
    if (en) status = status.replace('故障', 'Fault').replace('未知', 'Unknown').replace('层间', 'Between');
    if (this.status.textContent !== status) this.status.textContent = status;
    const scroll = this.stack.scrollHeight > this.stack.clientHeight + 2;
    if (this.up.hidden === scroll) this.up.hidden = this.down.hidden = !scroll;
  }

  dispose(): void { this.nav.remove(); }
}
