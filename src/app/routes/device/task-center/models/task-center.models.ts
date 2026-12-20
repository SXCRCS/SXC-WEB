import type { Flow, FlowStep } from './flow.model';

export type ShuttleTaskScope = 'active' | 'history';
/** 调度台左栏视图：按任务列表看 / 按车队卡片看 */
export type ShuttleViewMode = 'task' | 'fleet';
/** 任务类别胶囊：异常受阻 / 搬运 / 充电 / 人工移车 */
export type ShuttleKindFilter = 'all' | 'alert' | 'transport' | 'charge' | 'manual';
/** 右侧详情子页签 */
export type ShuttleDetailTab = 'route' | 'chain' | 'audit';
export type TaskSeverity = 'active' | 'blocked' | 'error' | 'done' | 'idle';
export type PillTone = 'gray' | 'orange' | 'purple' | 'cyan' | 'blue' | 'green' | 'red';

export type ManualActionType =
  | 'Move'
  | 'PickUp'
  | 'DropOff'
  | 'CancelJob'
  | 'CancelRoute'
  | 'Reset'
  | 'SelfRecover'
  | 'PauseDispatch'
  | 'ResumeDispatch'
  | 'Disable'
  | 'Enable'
  | 'QuarantineCell'
  | 'ReleaseCell'
  | 'RegisterPosition'
  | 'RegisterAllPositions';

export interface ManualCommandRequest {
  action: ManualActionType;
  vehicle?: number;
  cell?: string;
  jobId?: string;
  backMm?: number;
  immediate?: boolean;
  reason?: string;
}

export interface CommandReceipt {
  outcome: 'ok' | 'refused' | 'unconfirmed';
  silent?: boolean;
  message: string;
  operationId?: string | null;
  code?: string;
}

export interface ShuttleTaskBlocker {
  rmsId?: number;
  blockerIds: number[];
  kind: string;
  reason: string;
  cellCode: string | null;
}

export interface ShuttleTaskTicket {
  taskNo: string | null;
  /** 业务单号 Relative_task_no；-1（无关联业务单）归为空 */
  relativeTaskNo: string | null;
  palletBarcode: string | null;
  taskLevel: number | null;
  taskKind: number | null;
  /** task_kind 的中文名 */
  taskKindLabel: string | null;
}

export interface ShuttleTaskView {
  id: string;
  flowId: string;
  jobId: string | null;
  controlId: string | null;
  barcode: string | null;
  /** 四向车工单（rms_tasks / rms_tasks_his）；LYR- / PRK- 等内核自生作业没有工单，均为空 */
  ticket: ShuttleTaskTicket | null;
  kind: string;
  kindLabel: string;
  status: string;
  statusLabel: string;
  tone: PillTone;
  severity: TaskSeverity;
  isManual: boolean;
  scope: 'Live' | 'History';
  assignedVehicle: number | null;
  tier: number | null;
  sourceCell: string | null;
  destCell: string | null;
  currentCell: string | null;
  confirmedStep: number | null;
  grantedStep: number | null;
  lastStep: number | null;
  startedAt: string | null;
  updatedAt: string | null;
  errorText: string | null;
  blocker: ShuttleTaskBlocker | null;
  etaText: string | null;
  steps: FlowStep[];
  events: { atUtc: string; type: string; message: string }[];
  recovery: { allowed: boolean; action: string | null; reason: string; revision: string | null };
  canRecoverFlow: boolean;
  canCancelJob: boolean;
  canCancelRoute: boolean;
  cancelBlockedReason: string;
  rawFlow: Flow | null;
}

/** 四向车设备指令（GET /api/kernel/device-tasks 的一行，实时表与历史表同形）。 */
export interface KernelDeviceTaskItem {
  taskId: string;
  rmsId: number | null;
  jobId: string | null;
  /** 路线号 route_id */
  routeId: string | null;
  /** 所在轨 axis：0 主轨 / 1 子轨 */
  axis: number | null;
  /** 下发 PLC 指令号 wire_command_id */
  wireCommandId: string | null;
  taskNo: string | null;
  barcode: string | null;
  /** 帧类型 */
  kind: string;
  state: string;
  active: boolean;
  seq: number;
  fromCell: string | null;
  toCell: string | null;
  /** 下发时刻 */
  createdAt: string;
  /** 车确认接收、开始动的时刻 */
  startedAt: string | null;
  finishedAt: string | null;
  /** 整段用时（秒），未结束为空 */
  seconds: number | null;
}

/** 人工操作留痕（GET /api/kernel/user-ops 的一行），车号/格号/作业号由 targetType+targetId 解析。 */
export interface KernelUserOpItem {
  id: string;
  action: string;
  actionLabel: string;
  vehicleId: number | null;
  cell: string | null;
  jobId: string | null;
  operatorId: string | null;
  reason: string | null;
  /** authorizationState === 'Done'；否则（Rejected）按失败展示 */
  done: boolean;
  createdAt: string;
}

/** 内核车辆快照（GET /api/kernel/vehicles 的一行）。 */
/** 站点运行态（GET /api/kernel/site-runtime），用于顶栏内核状态胶囊与暂停派车。 */
export interface KernelSiteRuntime {
  siteId: string;
  runState: string;
  paused: boolean;
}

export interface KernelVehicleSummary {
  rmsId: number;
  state: string;
  tier: number | null;
  currentCell: string | null;
  online: boolean;
  /** 车辆当前执行的作业与路线，用于判断作业行能否撤回路线 */
  jobId: string | null;
  routeId: string | null;
  confirmedStep: number | null;
  grantedStep: number | null;
}

export interface BusinessOrderItem {
  controlId: string;
  barcode: string;
  type: string;
  typeLabel: string;
  typeTone: PillTone;
  status: string;
  statusLabel: string;
  statusTone: PillTone;
  startCode: string;
  endCode: string;
  beginTime: string | null;
  endTime: string | null;
  materialName: string | null;
  goodsBarcode: string | null;
  controlBatch: string | null;
  remark: string | null;
  errorText: string | null;
  flow: Flow | null;
}

export interface EquipmentTaskItem {
  id: number;
  task: string;
  number: string | null;
  type: string;
  typeLabel: string;
  isLanewayVirtual: boolean;
  state: string;
  stateLabel: string;
  stateTone: PillTone;
  stateRunning: boolean;
  originalDevice: string;
  destinationDevice: string;
  originalCoordinate: string;
  destinationCoordinate: string;
  /** 托盘当前位置 CURRENT_LOCATION */
  currentLocation: string;
  barcode: string;
  /** 任务优先级 TASK_LEVEL / 任务序号 TASK_ORDER */
  priority: number | null;
  order: number | null;
  /** 任务参数 TASK_PARAMS（原样文本） */
  parameters: string;
  /** 发送次数 SEND_COUNT */
  sendCount: number | null;
  remark: string;
  createTime: string | null;
  startedTime: string | null;
  completedTime: string | null;
  updateTime: string | null;
  /** 可手动重发：非四向车虚段、已下发过 PLC（有任务号）且未完成；四向车由内核自动重发 */
  canResend: boolean;
  /** 可推进完成 / 取消：未完成 */
  canFinish: boolean;
  errorText: string | null;
}
