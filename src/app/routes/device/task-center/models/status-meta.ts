import type { KernelDeviceTaskItem, ManualActionType, PillTone, ShuttleTaskView, TaskSeverity, TaskWait } from './task-center.models';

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
  RegisterAllPositions: '全车一键登记位置',
  ResendJob: '重发当前任务',
  UnbindJob: '确认与车解绑',
  RebindJob: '重新绑定车辆',
  ChangeEnd: '改终点',
  GoCharge: '去充电',
  EndCharge: '结束充电'
};

export const USER_OP_LABELS: Record<string, string> = {
  ...MANUAL_ACTION_LABELS,
  DisableCharger: '停用充电位',
  EnableCharger: '启用充电位',
  MoveToLayer: '移车到指定层',
  SetCellGoods: '设置货位有无货',
  ClearOrphan: '清除遗留任务',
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

/** 四向车工单类型 rms_tasks.task_kind */
export const RMS_TASK_KIND_LABELS: Record<number, string> = {
  0: '倒库',
  1: '入库',
  2: '出库',
  3: '移库',
  4: '站台移库',
  5: '换层',
  97: '开始充电',
  98: '结束充电',
  99: '前往充电',
  100: '手工避让'
};

export function rmsTaskKindLabel(kind: number | null | undefined): string | null {
  return kind != null && Object.hasOwn(RMS_TASK_KIND_LABELS, kind) ? RMS_TASK_KIND_LABELS[kind] : kind != null ? String(kind) : null;
}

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
  Sent: { label: '已下发 PLC', tone: 'purple', running: true },
  Running: { label: '运行中', tone: 'blue', running: true },
  Completed: { label: '已完成', tone: 'green' },
  Error: { label: '异常', tone: 'red' }
};

const EQUIPMENT_BLOCKED_META: StatusMeta = { label: '就绪受阻', tone: 'orange' };

/** 固定设备任务页顶部的状态颜色说明，与列表状态胶囊同源。 */
export const EQUIPMENT_STATE_LEGEND: readonly (StatusMeta & { hint: string })[] = [
  { ...EQUIPMENT_STATE_META['Created'], hint: '指令已生成，等待前序段完成' },
  { ...EQUIPMENT_STATE_META['Ready'], hint: '发送条件满足，等待下发 PLC' },
  { ...EQUIPMENT_BLOCKED_META, hint: '发送检测不满足（前方设备未就绪等），满足后自动下发' },
  { ...EQUIPMENT_STATE_META['Sent'], hint: '已写入 PLC，等待设备执行' },
  { ...EQUIPMENT_STATE_META['Running'], hint: '设备执行中' },
  { ...EQUIPMENT_STATE_META['Error'], hint: '设备报错，需要人工处理' },
  { ...EQUIPMENT_STATE_META['Completed'], hint: '设备段已完成' }
];

export function equipmentStateMeta(state: string | null | undefined, errorText?: string | null): StatusMeta {
  const key = String(state ?? '').trim();
  if (key === 'Ready' && errorText) {
    return EQUIPMENT_BLOCKED_META;
  }
  return Object.hasOwn(EQUIPMENT_STATE_META, key) ? EQUIPMENT_STATE_META[key] : { label: key || '未知', tone: 'gray' };
}

/** 作业的车号显示：没有车时按作业状态区分，只有待派车的才写“待派车”。 */
export function vehicleText(task: { assignedVehicle: number | null; status: string }): string {
  if (task.assignedVehicle != null) return `${task.assignedVehicle} 车`;
  if (task.status === 'New') return '待派车';
  return task.status === 'ManualRequired' ? '已解绑' : '--';
}

type StepTask = Pick<ShuttleTaskView, 'kind' | 'isManual' | 'segment' | 'status' | 'assignedVehicle' | 'ticket' | 'blocker'>;

/** 每单搬运固定的四步，序号就是工单状态 rms_tasks.status。 */
export const TRANSPORT_STEPS = ['空车去起点', '取货', '载货去终点', '放货'] as const;

/** 搬运作业当前第几步（1～4）；还没派车为 0，充电、移车等没有取送货的作业为 null。 */
export function stepNo(task: StepTask): number | null {
  if (task.isManual || task.kind !== 'Transport' || task.segment == null) return null;
  if (task.status === 'New') return 0;
  const step = task.ticket?.taskStatus;
  // 待人工时与后端同一口径：段 1 停在取货，段 2 停在送货或放货。
  if (task.status === 'ManualRequired') return task.segment === 1 ? 2 : step === 4 ? 4 : 3;
  if (step != null && step >= 1 && step <= 4) return step;
  return task.segment === 2 ? 3 : 1;
}

/** 等待原因的翻译键，后面接 rms_tasks.remark 里的 code */
export const TASK_WAIT_KEY = 'routes.device.kernelFlow.taskWait.';

/** 解析 rms_tasks.remark；不是等待原因（"-"、以前的文字备注）返回 null */
export function parseTaskWait(remark: unknown): TaskWait | null {
  if (typeof remark !== 'string' || !remark.startsWith('{')) return null;
  try {
    const wait = JSON.parse(remark);
    return typeof wait?.code === 'string' ? wait : null;
  } catch {
    return null;
  }
}

/** 还没开始送货的搬运作业可以改终点：待派车、待人工、驮着货等待 */
export function canChangeEnd(task: ShuttleTaskView): boolean {
  return !task.isManual && task.kind === 'Transport' && !!task.jobId
    && (task.status === 'New' || task.status === 'ManualRequired' || (task.status === 'PickedUp' && !!task.ticket?.wait && !task.ticket.wait.code.startsWith('traffic.')));
}

/** 列表里的当前步骤，如“第 3/4 步 · 载货去终点（执行中）”。 */
export function stepText(task: StepTask): string {
  const no = stepNo(task);
  if (no == null) return '';
  if (no === 0) return '等待派车';
  const state = task.status === 'ManualRequired' ? '待人工'
    : task.status === 'Closing' ? '自动取消终止'
    : task.ticket?.wait ? '等待中'
    : task.status === 'Queued' || task.blocker ? '等待放行'
    : '执行中';
  return `第 ${no}/4 步 · ${TRANSPORT_STEPS[no - 1]}（${state}）`;
}

export interface TransportStep {
  no: number;
  label: string;
  state: 'done' | 'current' | 'held' | 'todo';
  beganAt: string | null;
  endedAt: string | null;
  frames: KernelDeviceTaskItem[];
}

/** 把作业的设备指令按先后归到四步里：取货之前的行驶算第 1 步，取货完成之后的算第 3 步。 */
export function transportSteps(task: ShuttleTaskView, frames: readonly KernelDeviceTaskItem[]): TransportStep[] {
  const no = stepNo(task);
  if (no == null) return [];
  const byStep: KernelDeviceTaskItem[][] = [[], [], [], []];
  let at = 1;
  for (const f of frames.filter(x => x.jobId === task.jobId).sort((a, b) => a.createdAt.localeCompare(b.createdAt))) {
    // 升级前的取放货都记成“原地动作”，路线号以 SVC- 开头：第一次是取货，之后是放货。
    const service = f.kind === 'PickUp' || f.kind === 'DropOff' || (f.kind === 'InPlace' && !!f.routeId?.startsWith('SVC-'));
    if (service) {
      const pick = f.kind === 'PickUp' || (f.kind === 'InPlace' && at === 1);
      byStep[pick || at === 1 ? 1 : 3].push(f);
      at = pick ? (f.state === 'Completed' ? 3 : 1) : at;
    } else {
      byStep[at - 1].push(f);
    }
  }
  return TRANSPORT_STEPS.map((label, i) => {
    const own = byStep[i];
    const state = i + 1 < no ? 'done' : i + 1 > no ? 'todo' : task.status === 'ManualRequired' ? 'held' : 'current';
    return {
      no: i + 1, label, state, frames: own,
      beganAt: own[0] ? own[0].startedAt ?? own[0].createdAt : null,
      endedAt: state === 'done' ? own[own.length - 1]?.finishedAt ?? null : null
    };
  });
}

/** 重发前让人确认货在哪：问题和两个答案（货在车上 / 不在车上），系统按答案接着做或重做停住的步骤。 */
export function resendAsk(task: StepTask): { question: string; onCar: string; offCar: string } {
  switch (stepNo(task)) {
    case 2:
      return { question: '第 2 步取货没有完成。请到现场看：货在哪？', onCar: '货在车上，去终点', offCar: '货还在起点，重新取货' };
    case 4:
      return { question: '第 4 步放货没有完成。请到现场看：货在哪？', onCar: '货还在车上，重新放货', offCar: '货已放到终点，完成作业' };
    default:
      return { question: '第 3 步载货去终点没有完成。请到现场看：货在哪？', onCar: '货在车上，接着送', offCar: '货已放到终点，完成作业' };
  }
}

/** 取消作业前的确认文字：按后端 CancelJob 的实际处理写明后果。 */
export function cancelConfirmText(task: StepTask): string {
  if (task.isManual || task.kind !== 'Transport' || task.segment == null) return '确认取消该作业？';
  if (task.segment === 2 && task.assignedVehicle != null) return '车已取货，系统会拒绝取消并转为人工处理。仍要提交？';
  const order = '会同时删除设备指令组，并取消业务单。';
  return task.segment === 2
    ? `只作废作业，不会移动货物，系统也不知道货在哪；${order}已核对货物位置？`
    : `作业将作废；${order}确认取消？`;
}

/** 人工完成前的确认文字：系统不判断货在哪，只写明后果。whole = 完成整单 */
export function completeConfirmText(task: ShuttleTaskView, whole: boolean): string {
  const head = `控制单 #${task.controlId}（${task.barcode || '无条码'}），${task.sourceCell || '--'} → ${task.destCell || '--'}。`;
  const effect = whole ? '后面的输送任务会删除，整单按完成报给 WMS。'
    : isOutbound(task) ? '后面的输送任务会开始执行，请确认托盘已在输送机上。'
    : '整单按完成报给 WMS，WMS 会认为货已在终点。';
  return `${head}${effect}RCS 货位状态不会改，要手工改。确认完成？`;
}

/** 出库单在四向车之后还有输送段，完成要分“本段”和“整单” */
export function isOutbound(task: ShuttleTaskView): boolean {
  return task.ticket?.taskKind === 2;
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
