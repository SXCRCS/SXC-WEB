export interface FlowStep {
  id: string;
  title: string;
  state: 'Done' | 'Current' | 'Waiting' | 'Error' | 'Pending' | 'Unknown';
  beganAtUtc: string | null;
  finishedAtUtc: string | null;
  reason: string | null;
  evidence: string;
}

export interface Flow {
  flowId: string;
  scope: 'Live' | 'History' | 'Business';
  origin?: 'AutomaticBusiness';
  controlId?: string;
  controlStatus?: number | null;
  originTable?: 'IO_CONTROL' | 'IO_CONTROL_HIS';
  completedAtLocal?: string | null;
  linkState?: 'Verified' | 'Partial' | 'Missing' | 'Ambiguous';
  kind: string;
  jobId: string | null;
  status: string;
  assignedVehicle: number | null;
  source: string | null;
  destination: string | null;
  currentCell: string | null;
  routeId: string | null;
  claimVersion?: string | null;
  requestId?: string | null;
  confirmedStep: number | null;
  grantedStep: number | null;
  lastStep: number | null;
  updatedAtUtc: string | null;
  steps: FlowStep[];
  blocker: { rmsId?: number; blockerIds: number[]; kind: string; reason: string; cellCode: string | null } | null;
  eta: { seconds: number | null; reason: string; target: string | null };
  events: { atUtc: string; type: string; message: string }[];
  recovery: { allowed: boolean; action: string | null; reason: string; revision: string | null };
}

export interface FlowSnapshot { mode: string; generatedAtUtc: string; items: Flow[] }
export interface RecoveryRequest { flowId: string; action: string; revision: string; reason: string }
export interface RecoveryReceipt { done: boolean; message: string; operationId: string | null }

const text = (v: unknown): v is string => typeof v === 'string' && !!v.trim();
const validTime = (s: unknown): s is string => text(s) && /(Z|[+-]\d\d:\d\d)$/i.test(s) && Number.isFinite(Date.parse(s));

/** 只在查询边界校验必需的结构。无恢复授权、证据不足均按只读处理。 */
export type Source = 'business' | 'manual' | 'kernel';

export function verifiedManual(f: Flow): boolean {
  return f.scope === 'Live' && f.kind === 'ManualMove' && f.jobId == null && f.claimVersion == null &&
    f.requestId === f.flowId && Number.isInteger(f.assignedVehicle) && f.assignedVehicle > 0 &&
    /^MAN-[1-9]\d*-[0-9a-f]{32}$/.test(f.flowId) && String(f.assignedVehicle) === f.flowId.split('-')[1];
}

export const originLabels = {Verified:'关联已核实', Partial:'部分关联', Missing:'缺失关联', Ambiguous:'关联冲突'};
function business(f: Flow): boolean {
  return f.scope === 'Business' && f.origin === 'AutomaticBusiness' && typeof f.controlId === 'string'
    && /^\d+$/.test(f.controlId) && f.flowId === 'CTRL:' + f.controlId
    && ['IO_CONTROL','IO_CONTROL_HIS'].includes(f.originTable) && Object.hasOwn(originLabels, f.linkState)
    && ['Inbound','Outbound','Relocation','Other'].includes(f.kind)
    && ['Pending','Accepted','Executing','VehicleExecuting','VehicleCompleted','Cancelled','Completed','Unknown'].includes(f.status)
    && (f.status !== 'Completed' || (f.controlStatus === 999 && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/.test(f.completedAtLocal)))
    && f.steps?.[0]?.id === 'management' && f.steps.at(-1)?.id === 'receipt'
    && f.steps.slice(1,-1).every(step => /^(device|kernel):/.test(step?.id))
    && f.recovery?.allowed === false && f.recovery.action == null;
}

export function readSnapshot(value: unknown, source: Source | 'legacy' = 'legacy'): FlowSnapshot {
  const s = value as FlowSnapshot;
  const ids = new Set<string>();
  const valid = s && (s.mode === 'Business') === (source === 'business') && text(s.mode) && validTime(s.generatedAtUtc) && Array.isArray(s.items) && s.items.every(f => {
    if (!f || !text(f.flowId) || ids.has(f.flowId) || (source === 'business' ? !business(f) : !['Live','History'].includes(f.scope))
      || !text(f.kind) || !text(f.status) || !Array.isArray(f.steps) || !Array.isArray(f.events)
      || !f.eta || !f.recovery || (f.blocker && (!Array.isArray(f.blocker.blockerIds) || (f.blocker.rmsId != null && f.blocker.rmsId !== f.assignedVehicle)))
      || !f.events.every(e => !!e && typeof e.message === 'string')
      || new Set(f.steps.map(n => n?.id)).size !== f.steps.length
      || !f.steps.every(n => n && text(n.id) && text(n.title) && Object.hasOwn(stepLabels, n.state))) return false;
    ids.add(f.flowId);
    return true;
  });
  if (!valid) throw new Error('任务流数据格式不完整，已停用恢复。');
  if (source === 'manual') {
    return { ...s, items:s.items.filter(verifiedManual).map(f => ({
      ...f, steps:f.steps.map(step => step.id === 'submit' ? { ...step, title:'操作员发起 · 指定车辆' } : step)
    })) };
  }
  if (source === 'kernel') return { ...s, items:s.items.filter(f => !verifiedManual(f)) };
  return s;
}

export const stepLabels: Record<FlowStep['state'], string> = {
  Done: '完成', Current: '执行中', Waiting: '等待', Error: '异常', Pending: '未开始', Unknown: '未确认'
};

const kinds: Record<string, string> = {
  Transport:'搬运', Relocation:'移位', Charging:'充电', Charge:'充电', Move:'移车', ManualMove:'手动移车',
  Inbound:'入库', Outbound:'出库', Transfer:'移库', Reposition:'移车', Store:'入库', Retrieve:'出库'
};
const statuses: Record<string, string> = {
  Pending:'待接收', Accepted:'已接收', VehicleExecuting:'车辆执行中', VehicleCompleted:'车辆环节完成',
  New:'待派车', Claimed:'已派车', Dispatched:'已下发', Queued:'排队中', PickedUp:'已取货', InService:'服务中',
  Completed:'已完成', Closing:'收尾中', Cancelled:'已取消', ManualRequired:'待人工介入',
  Planning:'规划中', Executing:'执行中', Rejected:'已拒绝', Unreachable:'不可达', Superseded:'已替代', Dropped:'已撤下',
  Running:'执行中', Moving:'行驶中', Blocked:'阻挡中', Held:'暂停', Waiting:'等待中',
  Failed:'失败', Error:'异常', Fault:'故障', Offline:'离线', Idle:'空闲', Unknown:'未确认'
};
export const kindLabel = (f: Flow) => f.scope === 'Business' && f.kind === 'Relocation' ? '移库' : f.scope === 'Business' && f.kind === 'Other' ? '其他业务' : Object.hasOwn(kinds, f.kind) ? kinds[f.kind] : f.kind;
export const statusLabel = (f: Flow) => f.scope === 'Business' && f.status === 'Completed' ? '业务已完成' : Object.hasOwn(statuses, f.status) ? statuses[f.status] : f.status;
function preciseAction(f: Flow): FlowStep | undefined {
  if (f.scope !== 'Business' || f.linkState !== 'Verified' || !text(f.jobId) || !text(f.claimVersion) || !text(f.requestId)) return;
  const segment = [1, 2].find(n => f.requestId.endsWith(':' + f.jobId + ':S' + n + ':C' + f.claimVersion));
  if (!segment) return;
  const actions = f.steps.filter(n => n.state === 'Current' && /^kernel:[0-9]+:[12]$/.test(n.id));
  return actions.length === 1 && actions[0].id.endsWith(':' + segment) ? actions[0] : undefined;
}

export const activeNode = (f: Flow) => f.scope === 'Business' && ['Completed','Cancelled'].includes(f.status)
  ? f.steps.find(n => n.id === 'receipt')
  : f.steps.find(n => n.state === 'Error') ?? preciseAction(f) ??
  f.steps.find(n => n.state === 'Current' || n.state === 'Waiting') ?? [...f.steps].reverse().find(n => n.state === 'Done');

export function tone(f: Flow) {
  if (f.scope === 'History') return 'history';
  if (['Error','Failed','Fault','ManualRequired','Rejected','Unreachable','Dropped'].includes(f.status) || f.steps.some(s => s.state === 'Error')) return 'error';
  if (f.blocker || ['Blocked','Waiting','Queued','Held','New'].includes(f.status) || activeNode(f)?.state === 'Waiting') return 'hold';
  if (f.status === 'Completed') return 'done';
  return 'normal';
}

export const stamp = (v: string | null | undefined, full = false) => {
  if (!validTime(v)) return '未记录';
  const d = new Date(v);
  const pad = (n: number) => String(n).padStart(2,'0');
  return (full ? d.getFullYear() + '-' + pad(d.getMonth()+1) + '-' + pad(d.getDate()) + ' ' : '') +
    pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds());
};

export function estimate(f: Flow): string {
  if (f.scope === 'History') return '历史记录';
  if (f.scope === 'Business' && (!text(f.eta?.target) || !text(f.eta?.reason))) return '暂不可估';
  const n = f.eta.seconds;
  if (typeof n !== 'number' || !Number.isFinite(n) || n < 0) return '暂不可估';
  const seconds = Math.ceil(n);
  if (!seconds) return '不足 1 秒';
  const [h, m, s] = [Math.floor(seconds/3600), Math.floor(seconds/60)%60, seconds%60];
  return '约 ' + (h ? h + ' 小时 ' : '') + (m ? m + ' 分 ' : '') + (s ? s + ' 秒' : '');
}

/** 页面无权推导恢复资格；在服务端授权之上再收紧至本次仿真原请求。 */
export function canRecover(s: FlowSnapshot | null, f: Flow): boolean {
  return s?.mode === 'ManualSim' && verifiedManual(f) &&
    f.status === 'ManualRequired' && f.requestId === f.flowId && Number.isInteger(f.assignedVehicle) &&
    f.assignedVehicle >= 1001 && f.assignedVehicle <= 1013 &&
    f.recovery.allowed === true && f.recovery.action === 'ResumeRequest' && text(f.recovery.revision) &&
    /^MAN-\d+-[0-9a-f]{32}$/.test(f.flowId) && f.flowId.split('-')[1] === String(f.assignedVehicle) &&
    /^[0-9A-F]{64}$/.test(f.recovery.revision);
}

export function problem(error: any, write = false): string {
  const message = typeof error?.error?.message === 'string' ? error.error.message.trim().slice(0,400) : '';
  const fallback = write ? '未确认内核是否已受理。请先核对操作记录，勿重复提交。' : '无法读取内核任务流，请重新刷新。';
  if (error?.name === 'TimeoutError' || [408,504].includes(error?.status)) return '请求超时。' + fallback;
  if (write && !(error?.status >= 400 && error?.status < 500)) {
    const detail = error?.error?.done === false ? message : '';
    return detail.includes('不要重复提交') || detail.includes('勿重复提交')
      ? detail : [detail, fallback].filter(Boolean).join(' · ');
  }
  if (error?.status === 401) return '登录已过期，请重新登录。';
  if (error?.status === 403) return message || (write ? '当前账户没有恢复权限。' : '当前账户没有查看任务流的权限。');
  if ([404,405].includes(error?.status)) return '当前服务未提供此接口。';
  if (error?.status === 409) return message || '任务状态已变化，请核对后重试。';
  if (error instanceof Error && error.message.startsWith('任务流数据格式')) return error.message;
  return message || fallback;
}
