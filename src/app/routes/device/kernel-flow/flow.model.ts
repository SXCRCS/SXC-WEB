export interface FlowStep {
  id: string;
  title: string;
  state: 'Done' | 'Current' | 'Waiting' | 'Error' | 'Pending' | 'Unknown';
  beganAtUtc: string | null;
  finishedAtUtc: string | null;
  beganAtLocal?: string | null;
  finishedAtLocal?: string | null;
  category?: string | null;
  reason: string | null;
  evidence: string;
  localTime?: string | null;
  archived?: boolean;
}

export interface Flow {
  flowId: string;
  scope: 'Live' | 'History' | 'Business';
  origin?: 'AutomaticBusiness';
  controlId?: string;
  controlStatus?: number | null;
  originTable?: 'IO_CONTROL' | 'IO_CONTROL_HIS';
  completedAtLocal?: string | null;
  beganAtLocal?: string | null;
  scannedAtLocal?: string | null;
  scanDevice?: string | null;
  flowPattern?: string | null;
  barcode?: string | null;
  manageId?: string | null;
  materialName?: string | null;
  errorText?: string | null;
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
export type StatusBucket = 'error' | 'hold' | 'active' | 'done';

export function verifiedManual(f: Flow): boolean {
  return f.scope === 'Live' && f.kind === 'ManualMove' && f.jobId == null && f.claimVersion == null &&
    f.requestId === f.flowId && Number.isInteger(f.assignedVehicle) && f.assignedVehicle > 0 &&
    /^MAN-[1-9]\d*-[0-9a-f]{32}$/.test(f.flowId) && String(f.assignedVehicle) === f.flowId.split('-')[1];
}

export const originLabels = { Verified: '链路完整', Partial: '部分留痕', Missing: '过程已归档', Ambiguous: '关联待核' };

function business(f: Flow): boolean {
  const steps = f.steps ?? [];
  const hasScanHead = steps[0]?.id === 'scan' && steps[1]?.id === 'management';
  const bodyStart = hasScanHead ? 2 : 1;
  return f.scope === 'Business' && f.origin === 'AutomaticBusiness' && typeof f.controlId === 'string'
    && /^\d+$/.test(f.controlId) && f.flowId === 'CTRL:' + f.controlId
    && ['IO_CONTROL', 'IO_CONTROL_HIS'].includes(f.originTable) && Object.hasOwn(originLabels, f.linkState)
    && ['Inbound', 'Outbound', 'Relocation', 'Transfer', 'ChangeLayer', 'Other'].includes(f.kind)
    && ['Pending', 'Accepted', 'Executing', 'VehicleExecuting', 'VehicleCompleted', 'Cancelled', 'Completed', 'Unknown'].includes(f.status)
    && (f.status !== 'Completed' || (f.controlStatus === 999 && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/.test(f.completedAtLocal)))
    && (hasScanHead || steps[0]?.id === 'management') && steps.at(-1)?.id === 'receipt'
    && steps.slice(bodyStart, -1).every(step => /^(device|kernel):/.test(step?.id))
    && f.recovery?.allowed === false && f.recovery.action == null;
}

export function readSnapshot(value: unknown, source: Source | 'legacy' = 'legacy'): FlowSnapshot {
  const s = value as FlowSnapshot;
  const ids = new Set<string>();
  const valid = s && (s.mode === 'Business') === (source === 'business') && text(s.mode) && validTime(s.generatedAtUtc) && Array.isArray(s.items) && s.items.every(f => {
    if (!f || !text(f.flowId) || ids.has(f.flowId) || (source === 'business' ? !business(f) : !['Live', 'History'].includes(f.scope))
      || !text(f.kind) || !text(f.status) || !Array.isArray(f.steps) || !Array.isArray(f.events)
      || !f.eta || !f.recovery || (f.blocker && (!Array.isArray(f.blocker.blockerIds) || (f.blocker.rmsId != null && f.blocker.rmsId !== f.assignedVehicle)))
      || !f.events.every(e => !!e && typeof e.message === 'string')
      || new Set(f.steps.map(n => n?.id)).size !== f.steps.length
      || !f.steps.every(n => n && text(n.id) && text(n.title) && Object.hasOwn(stepLabels, n.state))) return false;
    ids.add(f.flowId);
    return true;
  });
  if (!valid) throw new Error('任务追踪数据格式不完整，已停用操作。');
  if (source === 'manual') {
    return {
      ...s,
      items: s.items.filter(verifiedManual).map(f => ({
        ...f,
        steps: f.steps.map(step => step.id === 'submit' ? { ...step, title: '人工发起移车' } : step)
      }))
    };
  }
  if (source === 'kernel') return { ...s, items: s.items.filter(f => !verifiedManual(f)) };
  return s;
}

export const stepLabels: Record<FlowStep['state'], string> = {
  Done: '已完成', Current: '执行中', Waiting: '等待中', Error: '异常', Pending: '待执行', Unknown: '待核实'
};

const kinds: Record<string, string> = {
  Transport: '搬运', Relocation: '移位', Charging: '充电', Charge: '充电', Move: '移车', ManualMove: '人工移车',
  Inbound: '入库', Outbound: '出库', Transfer: '越库', ChangeLayer: '换层', Reposition: '移车', Store: '入库', Retrieve: '出库'
};

const statuses: Record<string, string> = {
  Pending: '待接收', Accepted: '已接收', VehicleExecuting: '执行中', VehicleCompleted: '待回执',
  New: '待派车', Claimed: '已派车', Dispatched: '执行中', Queued: '排队中', PickedUp: '已取货', InService: '服务中',
  Completed: '已完成', Closing: '收尾中', Cancelled: '已取消', ManualRequired: '需人工处理',
  Planning: '规划中', Executing: '执行中', Rejected: '已拒绝', Unreachable: '目标不可达', Superseded: '已替代', Dropped: '已撤回',
  Running: '执行中', Moving: '行驶中', Blocked: '受阻等待', Held: '暂停', Waiting: '等待中',
  Failed: '执行失败', Error: '异常', Fault: '设备故障', Offline: '车辆离线', Idle: '空闲', Unknown: '状态待核'
};

const eventTypes: Record<string, string> = {
  Created: '作业登记',
  Claimed: '车辆认领',
  Dispatched: '任务下发',
  MoveSubmitted: '下发移动指令',
  PickedUp: '取货完成',
  InService: '作业执行中',
  Completed: '作业完成',
  Cancelled: '作业取消',
  ManualRequired: '转人工确认',
  Blocked: '巷道受阻',
  Fault: '设备故障',
  Rejected: '请求被拒',
  RouteAssigned: '路线分配',
  Arrived: '到达目标'
};

export const eventTypeLabel = (type: string) => Object.hasOwn(eventTypes, type) ? eventTypes[type] : type;
export const kindLabel = (f: Flow) => f.scope === 'Business' && f.kind === 'Relocation' ? '移库' : f.scope === 'Business' && f.kind === 'Other' ? '其他业务' : Object.hasOwn(kinds, f.kind) ? kinds[f.kind] : f.kind;
export const statusLabel = (f: Flow) => Object.hasOwn(statuses, f.status) ? statuses[f.status] : f.status;

function preciseAction(f: Flow): FlowStep | undefined {
  if (f.scope !== 'Business' || f.linkState !== 'Verified' || !text(f.jobId) || !text(f.claimVersion) || !text(f.requestId)) return;
  const segment = [1, 2].find(n => f.requestId.endsWith(':' + f.jobId + ':S' + n + ':C' + f.claimVersion));
  if (!segment) return;
  const actions = f.steps.filter(n => n.state === 'Current' && /^kernel:[0-9]+:[12]$/.test(n.id));
  return actions.length === 1 && actions[0].id.endsWith(':' + segment) ? actions[0] : undefined;
}

export const activeNode = (f: Flow) => f.scope === 'Business' && ['Completed', 'Cancelled'].includes(f.status)
  ? f.steps.find(n => n.id === 'receipt')
  : f.steps.find(n => n.state === 'Error') ?? preciseAction(f) ??
  f.steps.find(n => n.state === 'Current' || n.state === 'Waiting') ?? [...f.steps].reverse().find(n => n.state === 'Done');

export function tone(f: Flow): 'error' | 'hold' | 'done' | 'history' | 'normal' {
  if (['Error', 'Failed', 'Fault', 'ManualRequired', 'Rejected', 'Unreachable', 'Dropped', 'Cancelled'].includes(f.status) || f.steps.some(s => s.state === 'Error') || text(f.errorText)) return 'error';
  if (f.blocker || ['Blocked', 'Waiting', 'Queued', 'Held', 'New', 'Pending'].includes(f.status) || activeNode(f)?.state === 'Waiting') return 'hold';
  if (f.status === 'Completed') return 'done';
  if (f.scope === 'History') return 'history';
  return 'normal';
}

export function statusBucket(f: Flow): StatusBucket {
  const t = tone(f);
  if (t === 'error') return 'error';
  if (t === 'hold') return 'hold';
  if (t === 'done' || t === 'history') return 'done';
  return 'active';
}

export function priorityRank(f: Flow): number {
  const b = statusBucket(f);
  return b === 'error' ? 0 : b === 'hold' ? 1 : b === 'active' ? 2 : 3;
}

export function isArchivedComplete(f: Flow): boolean {
  return f.scope === 'Business' && f.status === 'Completed' && f.linkState === 'Missing';
}

/** 面向客户的清晰流程图节点：对已完结且无设备段留痕的旧业务单，按任务类型展示简洁的完结轨迹，避免大面积问号干扰。 */
export function displaySteps(f: Flow): FlowStep[] {
  if (!isArchivedComplete(f)) return f.steps;
  const scan = f.steps.find(s => s.id === 'scan');
  const start = f.steps.find(s => s.id === 'management') ?? f.steps[0];
  const end = f.steps.at(-1);
  const startTitle = f.kind === 'Inbound' ? 'WMS 下发任务'
    : f.kind === 'Outbound' ? '获取 WMS 任务'
      : f.kind === 'Relocation' ? '移库任务下发'
        : f.kind === 'Transfer' ? '越库任务下发'
          : f.kind === 'ChangeLayer' ? '换层任务下发' : '任务下发';
  const execTitle = f.kind === 'Inbound' ? '输送与车执行'
    : f.kind === 'Outbound' ? '车执行与输送'
      : f.kind === 'Relocation' ? '四向车执行'
        : f.kind === 'ChangeLayer' ? '提升机 / 车执行' : '设备执行';
  const out: FlowStep[] = [];
  if (f.kind === 'Inbound' && scan && text(f.scannedAtLocal)) {
    out.push({
      ...scan,
      state: 'Done',
      localTime: localStamp(f.scannedAtLocal)
    });
  }
  out.push(
    {
      id: start.id,
      title: startTitle,
      state: 'Done',
      beganAtUtc: start.beganAtUtc,
      finishedAtUtc: start.finishedAtUtc,
      beganAtLocal: start.beganAtLocal ?? f.beganAtLocal ?? null,
      finishedAtLocal: start.finishedAtLocal ?? null,
      localTime: localStamp(f.beganAtLocal),
      reason: start.reason,
      evidence: start.evidence
    },
    {
      id: 'archived:exec',
      title: execTitle,
      state: 'Done',
      archived: true,
      beganAtUtc: null,
      finishedAtUtc: null,
      localTime: durationText(f) ? `耗时 ${durationText(f)}` : '过程已归档',
      reason: '该历史业务单完结时未留存分段快照；新执行的任务将完整保留输送、提升机与四向车各段起止时间。',
      evidence: '已完成单据 · 旧单分段已归档'
    },
    {
      id: end?.id ?? 'receipt',
      title: '业务完成',
      state: 'Done',
      beganAtUtc: end?.beganAtUtc ?? null,
      finishedAtUtc: end?.finishedAtUtc ?? null,
      beganAtLocal: end?.beganAtLocal ?? null,
      finishedAtLocal: end?.finishedAtLocal ?? f.completedAtLocal ?? null,
      localTime: localStamp(f.completedAtLocal),
      reason: end?.reason ?? '业务单已完成',
      evidence: end?.evidence ?? `${f.originTable} · CONTROL_STATUS=999`
    }
  );
  return out;
}

export function splitPoint(raw: string | null | undefined): { warehouse: string | null; code: string } | null {
  if (!text(raw)) return null;
  const parts = raw.split(' / ');
  if (parts.length === 2 && parts[0].trim() && parts[1].trim()) {
    return { warehouse: parts[0].trim(), code: parts[1].trim() };
  }
  return { warehouse: null, code: raw.trim() };
}

export function formatPoint(raw: string | null | undefined, multiWarehouse: boolean): string {
  const p = splitPoint(raw);
  if (!p) return '—';
  return multiWarehouse && p.warehouse ? `${p.warehouse}# · ${p.code}` : p.code;
}

export const stamp = (v: string | null | undefined, full = false) => {
  if (!validTime(v)) return '—';
  const d = new Date(v);
  const pad = (n: number) => String(n).padStart(2, '0');
  return (full ? d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' : '') +
    pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds());
};

export function localStamp(v: string | null | undefined, full = false): string | null {
  if (!text(v)) return null;
  const clean = v.replace('T', ' ').trim();
  if (full) return clean;
  return clean.length >= 19 ? clean.slice(11, 19) : clean;
}

function formatSeconds(totalSeconds: number): string {
  const s = Math.max(0, Math.round(totalSeconds));
  if (s < 60) return `${s} 秒`;
  const h = Math.floor(s / 3600);
  const m = Math.floor(s / 60) % 60;
  const rem = s % 60;
  return (h ? `${h} 小时 ` : '') + (m ? `${m} 分 ` : '') + (rem ? `${rem} 秒` : '');
}

export function stepStartTime(step: FlowStep, full = false): string | null {
  if (text(step.beganAtLocal)) return localStamp(step.beganAtLocal, full);
  if (validTime(step.beganAtUtc)) return stamp(step.beganAtUtc, full);
  return null;
}

export function stepEndTime(step: FlowStep, full = false): string | null {
  if (text(step.finishedAtLocal)) return localStamp(step.finishedAtLocal, full);
  if (validTime(step.finishedAtUtc)) return stamp(step.finishedAtUtc, full);
  return null;
}

export function stepDuration(step: FlowStep): string | null {
  if (text(step.beganAtLocal) && text(step.finishedAtLocal)) {
    const start = Date.parse(step.beganAtLocal);
    const end = Date.parse(step.finishedAtLocal);
    if (Number.isFinite(start) && Number.isFinite(end) && end > start && (end - start) < 86400_000 * 7) {
      return formatSeconds((end - start) / 1000);
    }
  }
  if (validTime(step.beganAtUtc) && validTime(step.finishedAtUtc)) {
    const start = Date.parse(step.beganAtUtc);
    const end = Date.parse(step.finishedAtUtc);
    if (Number.isFinite(start) && Number.isFinite(end) && end > start && (end - start) < 86400_000 * 7) {
      return formatSeconds((end - start) / 1000);
    }
  }
  return null;
}

export function stepClock(step: FlowStep): string | null {
  if (step.archived) return step.localTime || '过程已归档';
  if (step.id === 'receipt') return stepEndTime(step) || step.localTime || null;
  if (step.id === 'scan') return stepStartTime(step) || (step.state === 'Unknown' ? '未采集' : null);
  return stepStartTime(step) || stepEndTime(step) || step.localTime || null;
}

export function scanToWmsText(f: Flow): string | null {
  if (f.kind !== 'Inbound' || !text(f.scannedAtLocal) || !text(f.beganAtLocal)) return null;
  const start = Date.parse(f.scannedAtLocal);
  const end = Date.parse(f.beganAtLocal);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start || (end - start) > 86400_000) return null;
  return formatSeconds((end - start) / 1000);
}

export function durationText(f: Flow): string | null {
  const originLocal = f.kind === 'Inbound' && text(f.scannedAtLocal) ? f.scannedAtLocal : f.beganAtLocal;
  if (text(originLocal) && text(f.completedAtLocal)) {
    const start = Date.parse(originLocal);
    const end = Date.parse(f.completedAtLocal);
    if (Number.isFinite(start) && Number.isFinite(end) && end >= start) {
      return formatSeconds((end - start) / 1000);
    }
  }
  const firstTime = f.steps.map(s => s.beganAtUtc || s.finishedAtUtc).find(validTime);
  const lastTime = [...f.steps].reverse().map(s => s.finishedAtUtc || s.beganAtUtc).find(validTime) || (validTime(f.updatedAtUtc) ? f.updatedAtUtc : null);
  if (firstTime && lastTime) {
    const diff = (Date.parse(lastTime) - Date.parse(firstTime)) / 1000;
    if (Number.isFinite(diff) && diff >= 0 && diff < 86400 * 7) return formatSeconds(diff);
  }
  return null;
}

export function estimate(f: Flow): string | null {
  if (f.scope === 'History' || f.status === 'Completed') return null;
  const n = f.eta?.seconds;
  if (typeof n !== 'number' || !Number.isFinite(n) || n < 0) return null;
  const seconds = Math.ceil(n);
  if (!seconds) return '即将到达';
  return '约 ' + formatSeconds(seconds);
}

export function primaryTitle(f: Flow): string {
  if (f.scope === 'Business') {
    return text(f.barcode) ? `托盘 ${f.barcode}` : `业务单 #${f.controlId}`;
  }
  if (f.assignedVehicle != null) return `${f.assignedVehicle} 号车`;
  return f.status === 'New' ? '待分配车辆' : (f.jobId || '车辆作业');
}

export function summaryLine(f: Flow): string {
  if (f.blocker) {
    const cars = f.blocker.blockerIds.length ? `${f.blocker.blockerIds.join('、')} 号车` : '前方车辆';
    return `受阻 · ${cars}占用通道`;
  }
  if (tone(f) === 'error') {
    return text(f.errorText) ? f.errorText : (activeNode(f)?.reason || statusLabel(f));
  }
  const eta = estimate(f);
  if (eta) return (f.assignedVehicle != null ? `${f.assignedVehicle} 号车 · ` : '') + `预计 ${eta}`;
  if (f.status === 'Completed') {
    const dur = durationText(f);
    if (dur) return (f.assignedVehicle != null ? `${f.assignedVehicle} 号车 · ` : '') + `耗时 ${dur}`;
    return isArchivedComplete(f) ? '已完成 · 过程已归档' : (f.assignedVehicle != null ? `${f.assignedVehicle} 号车已完成` : '业务已完成');
  }
  if (f.assignedVehicle != null) return `${f.assignedVehicle} 号车 · ${activeNode(f)?.title || statusLabel(f)}`;
  return activeNode(f)?.title || statusLabel(f);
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
  const message = typeof error?.error?.message === 'string' ? error.error.message.trim().slice(0, 400) : '';
  const fallback = write ? '未确认系统是否已受理，请先核对记录，勿重复提交。' : '无法读取任务追踪数据，请稍后刷新。';
  if (error?.name === 'TimeoutError' || [408, 504].includes(error?.status)) return '请求超时。' + fallback;
  if (write && !(error?.status >= 400 && error?.status < 500)) {
    const detail = error?.error?.done === false ? message : '';
    return detail.includes('不要重复提交') || detail.includes('勿重复提交')
      ? detail : [detail, fallback].filter(Boolean).join(' · ');
  }
  if (error?.status === 401) return '登录已过期，请重新登录。';
  if (error?.status === 403) return message || (write ? '当前账户没有操作权限。' : '当前账户没有查看任务追踪的权限。');
  if ([404, 405].includes(error?.status)) return '当前服务未提供此接口。';
  if (error?.status === 409) return message || '任务状态已变化，请核对后重试。';
  if (error instanceof Error && error.message.startsWith('任务追踪数据格式')) return error.message;
  return message || fallback;
}
