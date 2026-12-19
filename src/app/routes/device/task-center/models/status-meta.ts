import type { ManualActionType, PillTone, TaskSeverity } from './task-center.models';

export interface StatusMeta {
  label: string;
  tone: PillTone;
  running?: boolean;
}

export const SEVERITY_LABELS: Record<TaskSeverity, string> = {
  active: '执行中',
  blocked: '受阻等待',
  error: '异常待处理',
  done: '已完成',
  idle: '待执行'
};

export const MANUAL_ACTION_LABELS: Record<ManualActionType, string> = {
  Move: '指定格位移车',
  PickUp: '原地顶升取货',
  DropOff: '原地放下放货',
  CancelJob: '取消内核作业',
  CancelRoute: '撤回当前路线',
  Reset: '复位四向车',
  SelfRecover: '内核自恢复',
  PauseDispatch: '暂停派车',
  ResumeDispatch: '恢复派车',
  Disable: '停用四向车',
  Enable: '启用四向车',
  QuarantineCell: '隔离货位',
  ReleaseCell: '解除货位隔离',
  RegisterPosition: '登记单车位置',
  RegisterAllPositions: '全车一键登记位置'
};

export const USER_OP_LABELS: Record<string, string> = {
  ...MANUAL_ACTION_LABELS,
  ResumeRequest: '恢复中断请求'
};

export function userOpLabel(action: string): string {
  return Object.hasOwn(USER_OP_LABELS, action) ? USER_OP_LABELS[action] : action || '人工操作';
}

export const JOB_KIND_LABELS: Record<string, string> = {
  Transport: '搬运',
  Relocation: '移位',
  Charging: '充电',
  Charge: '充电',
  Move: '移车',
  ManualMove: '人工移车',
  Inbound: '入库',
  Outbound: '出库',
  Transfer: '越库',
  ChangeLayer: '换层',
  Reposition: '移车'
};

export const BUSINESS_TYPE_META: Record<string, { label: string; tone: PillTone }> = {
  '1': { label: '入库', tone: 'blue' },
  '2': { label: '出库', tone: 'orange' },
  '3': { label: '移库', tone: 'cyan' },
  '4': { label: '越库', tone: 'purple' },
  '5': { label: '换层', tone: 'green' }
};

export const BUSINESS_STATUS_META: Record<string, StatusMeta> = {
  '0': { label: '待处理', tone: 'gray' },
  '7': { label: '入库扫码/下发', tone: 'purple', running: true },
  '10': { label: '已接收/拆段', tone: 'cyan', running: true },
  '11': { label: '设备执行中', tone: 'blue', running: true },
  '12': { label: '四向车完成待回执', tone: 'blue' },
  '900': { label: '已取消', tone: 'gray' },
  '999': { label: '已完成', tone: 'green' }
};

export function businessTypeMeta(type: string | number | null | undefined): { label: string; tone: PillTone } {
  const key = String(type ?? '').trim();
  return Object.hasOwn(BUSINESS_TYPE_META, key) ? BUSINESS_TYPE_META[key] : { label: key || '其他业务', tone: 'gray' };
}

export function businessStatusMeta(status: string | number | null | undefined, endTime?: string | null): StatusMeta {
  const key = String(status ?? '').trim();
  if (key === '999') {
    if (!endTime || endTime.startsWith('0001-') || !Number.isFinite(Date.parse(endTime))) {
      return { label: '完成时间待核', tone: 'gray' };
    }
  }
  return Object.hasOwn(BUSINESS_STATUS_META, key) ? BUSINESS_STATUS_META[key] : { label: key || '未知状态', tone: 'gray' };
}

export const EQUIPMENT_STATE_META: Record<string, StatusMeta> = {
  Created: { label: '已创建', tone: 'gray' },
  Ready: { label: '就绪', tone: 'gray' },
  ReadyAm: { label: '等待放行', tone: 'orange', running: true },
  Sent: { label: '已下发 PLC', tone: 'purple', running: true },
  Running: { label: '运行中', tone: 'blue', running: true },
  Completed: { label: '已完成', tone: 'green' },
  Error: { label: '异常', tone: 'red' }
};

export function equipmentStateMeta(state: string | null | undefined, errorText?: string | null): StatusMeta {
  const key = String(state ?? '').trim();
  if (key === 'Ready' && errorText) {
    return { label: '就绪受阻', tone: 'orange' };
  }
  return Object.hasOwn(EQUIPMENT_STATE_META, key) ? EQUIPMENT_STATE_META[key] : { label: key || '未知', tone: 'gray' };
}

export function severityFromFlowTone(tone: 'error' | 'hold' | 'done' | 'history' | 'normal'): { severity: TaskSeverity; pillTone: PillTone } {
  switch (tone) {
    case 'error':
      return { severity: 'error', pillTone: 'red' };
    case 'hold':
      return { severity: 'blocked', pillTone: 'orange' };
    case 'done':
      return { severity: 'done', pillTone: 'green' };
    case 'history':
      return { severity: 'done', pillTone: 'gray' };
    default:
      return { severity: 'active', pillTone: 'blue' };
  }
}

export function vehicleStateLabel(state: string): string {
  const map: Record<string, string> = {
    idle: '空闲',
    running: '运行',
    charging: '充电',
    hand: '手动',
    finished: '完成',
    error: '故障',
    offline: '离线',
    disabled: '停用',
    warning: '告警',
    wait: '等待',
    pause: '暂停'
  };
  const key = (state || '').trim().toLowerCase();
  return Object.hasOwn(map, key) ? map[key] : state || '未知';
}

export function vehicleStateTone(state: string): PillTone {
  const key = (state || '').trim().toLowerCase();
  if (key === 'running') return 'green';
  if (key === 'idle') return 'blue';
  if (key === 'charging') return 'purple';
  if (key === 'hand' || key === 'warning' || key === 'wait' || key === 'pause') return 'orange';
  if (key === 'error') return 'red';
  return 'gray';
}
