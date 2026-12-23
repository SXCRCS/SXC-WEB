import { I18nService } from '@app/core/services/i18n.service';

// 一键登记的结果汇总由后端拼成中文（RCS.Domain.Kernel SiteRuntime.RegisterAllPositions / VehicleLifecycle），
// 这里按已知句式拆开，用语言包模板重新拼成当前语言；认不出的句子原样保留。
// 后端句式改了要同步这里。

const KEY = 'routes.device.monitor.registerAllResult.';

type Rule = [RegExp, string, string[]];

// 每台车的说明（"车1001："之后的部分）
const DETAIL_RULES: Rule[] = [
  [/^人工停用 \/ 维护中，跳过$/, 'skipMaintenance', []],
  [/^车不在线，上次报的位置可能已过时，跳过$/, 'skipOffline', []],
  [/^本次运行还没收到车上报的位置，跳过$/, 'skipNoReport', []],
  [/^正在作业，跳过$/, 'skipWorking', []],
  [/^车正在动或处于手动，停稳并切回自动后再登记，跳过$/, 'skipMoving', []],
  [/^有排队中的移车请求，跳过$/, 'skipQueued', []],
  [/^已登记到 (.+?)，等待定位确认$/, 'registered', ['cell']],
  [/^已向适配层发出作废全部命令（请求 (.+?)），等确认后登记到 (.+?)（上限 (\d+) 拍）$/, 'invalidating', ['request', 'cell', 'ticks']],
  [/^上一条人工登记（(.+?)，请求 (.+?)）正等适配层确认作废，请等确认或超时后再登记$/, 'previousPending', ['cell', 'request']],
  [/^迁移被拒（见告警）$/, 'transitRejected', []]
];

// "拒绝人工登记到 X：原因；占用与状态不变" 中的原因
const REASON_RULES: Rule[] = [
  [/^(.+?) 不可通行$/, 'cellBlocked', ['cell']],
  [/^(.+?) 已被隔离$/, 'cellQuarantined', ['cell']],
  [/^(.+?) 在车(\d+) 的执行期占用内$/, 'cellOccupied', ['cell', 'other']],
  [/^适配层作废命令发送失败（(.*)），不能保证设备侧命令已全部作废$/, 'adapterSendFailed', ['error']],
  [/^适配层作废命令未确认（(.*)），不能保证设备侧命令已全部作废$/, 'adapterUnconfirmed', ['error']]
];

const SUMMARY = /^一键登记：成功 (\d+) 台，等待停稳确认 (\d+) 台，失败 (\d+) 台，跳过 (\d+) 台。/;
const REJECTED = /^拒绝人工登记到 (.+?)：(.+)；占用与状态不变$/;

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function applyRules(text: string, rules: Rule[], i18n: I18nService): string | null {
  for (const [pattern, key, names] of rules) {
    const m = pattern.exec(text);
    if (m) {
      const params: Record<string, string> = {};
      names.forEach((name, i) => params[name] = m[i + 1]);
      return i18n.translate(KEY + key, params);
    }
  }
  return null;
}

function translateDetail(text: string, i18n: I18nService): string {
  const known = applyRules(text, DETAIL_RULES, i18n);
  if (known !== null) {
    return known;
  }
  const rejected = REJECTED.exec(text);
  if (rejected) {
    const reason = applyRules(rejected[2], REASON_RULES, i18n) ?? rejected[2];
    return i18n.translate(KEY + 'rejected', { cell: rejected[1], reason });
  }
  return text;
}

/** 把后端汇总转成当前语言的 HTML（已转义），总数一行、每台车一行 */
export function formatRegisterAllSummary(text: string, i18n: I18nService): string {
  const lines: string[] = [];
  let rest = text.trim();
  const summary = SUMMARY.exec(rest);
  if (summary) {
    lines.push(i18n.translate(KEY + 'summary', {
      ok: summary[1], pending: summary[2], failed: summary[3], skipped: summary[4]
    }));
    rest = rest.slice(summary[0].length);
  }
  // 车与车之间用"；"分隔，但被拒原因里也有"；"，所以只在下一台车开头处切
  for (const part of rest.split(/；(?=车\d+：)/)) {
    const item = part.trim();
    if (!item) {
      continue;
    }
    const m = /^车(\d+)：(.*)$/.exec(item);
    lines.push(m
      ? i18n.translate(KEY + 'vehicle', { id: m[1], text: translateDetail(m[2], i18n) })
      : item);
  }
  return lines.map(escapeHtml).join('<br>');
}
