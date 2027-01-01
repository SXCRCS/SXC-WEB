import { extractTier } from '../models/duration.util';
import {
  canRecover,
  Flow,
  FlowSnapshot,
  kindLabel,
  statusLabel,
  tone,
  verifiedManual
} from '../models/flow.model';
import {
  businessStatusMeta,
  businessTypeMeta,
  equipmentStateMeta,
  JOB_KIND_LABELS,
  parseTaskWait,
  rmsTaskKindLabel,
  severityFromFlowTone,
  userOpLabel
} from '../models/status-meta';
import type { HistoryBatch } from '../models/history-export';
import type {
  KernelSiteRuntime,
  BusinessOrderItem,
  EquipmentTaskItem,
  KernelDeviceTaskItem,
  KernelUserOpItem,
  KernelVehicleSummary,
  PillTone,
  ShuttleTaskTicket,
  ShuttleTaskView
} from '../models/task-center.models';

function str(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function intOrNull(value: unknown): number | null {
  return value != null && Number.isInteger(Number(value)) ? Number(value) : null;
}

/** 内核只读接口均直接返回数组（camelCase）。 */
function listFrom(raw: unknown): any[] {
  return Array.isArray(raw) ? raw : [];
}

const TERMINAL_STATUSES = new Set([
  'Completed', 'Cancelled', 'Canceled', 'Rejected', 'Dropped', 'Superseded', 'Ended', 'Done'
]);

const JOB_STATUS_LABELS: Record<string, string> = {
  New: '待派车',
  Pending: '待接收',
  Claimed: '已派车',
  Dispatched: '执行中',
  Queued: '排队中',
  Executing: '执行中',
  Moving: '行驶中',
  PickedUp: '已取货',
  InService: '充电中',
  Closing: '自动取消终止',
  Completed: '已完成',
  Cancelled: '已取消',
  Canceled: '已取消',
  ManualRequired: '需人工处理',
  Blocked: '受阻等待',
  Waiting: '等待中',
  Held: '暂停',
  Error: '异常',
  Failed: '执行失败'
};

function resolveJobSeverity(status: string) {
  if (['Error', 'Failed', 'ManualRequired', 'Rejected', 'Unreachable', 'Dropped', 'Cancelled', 'Canceled'].includes(status)) {
    return { severity: 'error' as const, pillTone: 'red' as const };
  }
  if (['Blocked', 'Waiting', 'Held', 'New', 'Pending', 'Queued'].includes(status)) {
    return { severity: 'blocked' as const, pillTone: 'orange' as const };
  }
  if (status === 'Completed' || status === 'Done') {
    return { severity: 'done' as const, pillTone: 'green' as const };
  }
  return { severity: 'active' as const, pillTone: 'blue' as const };
}

/** 调度页顶部的状态标签：列表只列未结束的作业，所以不含已完成、已取消。 */
export const JOB_STATUS_CHIPS: readonly { label: string; tone: PillTone }[] =
  ['ManualRequired', 'New', 'Claimed', 'Queued', 'Dispatched', 'PickedUp', 'InService', 'Closing']
    .map(status => ({ label: JOB_STATUS_LABELS[status], tone: resolveJobSeverity(status).pillTone }));

/** GET /api/kernel/vehicles */
/** 站点运行态：字段名与后端 KernelSiteRuntimeView 一致；站点未运行过时后端返回空。 */
export function normalizeSiteRuntime(raw: unknown): KernelSiteRuntime | null {
  if (!raw || typeof raw !== 'object') return null;
  const item = raw as Record<string, unknown>;
  return {
    siteId: String(item['siteId'] ?? ''),
    runState: String(item['runState'] ?? ''),
    paused: item['paused'] === true,
    unreported: Array.isArray(item['unreported']) ? item['unreported'].filter(Number.isInteger) : []
  };
}

export function normalizeVehicles(raw: unknown): KernelVehicleSummary[] {
  return listFrom(raw)
    .filter(item => Number.isInteger(item?.rmsId))
    .map(item => ({
      rmsId: item.rmsId,
      state: str(item.vehicleState) ?? 'Unknown',
      tier: intOrNull(item.lastLayer),
      currentCell: str(item.currentCell),
      online: item.online === true,
      enabled: typeof item.enabled === 'boolean' ? item.enabled : null,
      jobId: str(item.jobId),
      routeId: str(item.currentRouteId),
      confirmedStep: intOrNull(item.confirmedStep),
      grantedStep: intOrNull(item.grantedStep),
      wait: str(item.wait?.code) ? item.wait : null
    }))
    .sort((a, b) => a.rmsId - b.rmsId);
}

/**
 * GET /api/kernel/user-ops
 * targetType 取值见后端 KernelManualCommandHandler：vehicle（车号）/ cell（格码）/ job（作业号）/ site（站点，无单独对象）。
 */
export function normalizeUserOps(raw: unknown): KernelUserOpItem[] {
  return listFrom(raw).map(item => {
    const action = str(item.opType) ?? 'Unknown';
    const targetType = str(item.targetType);
    const targetId = str(item.targetId);
    return {
      id: String(item.operationId ?? item.opId),
      action,
      actionLabel: userOpLabel(action),
      vehicleId: targetType === 'vehicle' ? intOrNull(targetId) : null,
      cell: targetType === 'cell' ? targetId : null,
      jobId: targetType === 'job' ? targetId : null,
      operatorId: str(item.operatorId),
      reason: str(item.reason),
      done: item.authorizationState === 'Done',
      createdAt: String(item.requestedAtUtc ?? '')
    };
  });
}

/** GET /api/kernel/device-tasks */
export function normalizeDeviceTasks(raw: unknown): KernelDeviceTaskItem[] {
  return listFrom(raw).map(item => ({
    taskId: String(item.taskId),
    rmsId: intOrNull(item.rmsId),
    jobId: str(item.jobId),
    routeId: str(item.routeId),
    axis: intOrNull(item.axis),
    wireCommandId: str(item.wireCommandId),
    taskNo: str(item.taskNo),
    barcode: str(item.barcode),
    kind: str(item.kind) ?? '--',
    state: str(item.state) ?? '--',
    active: item.active === true,
    seq: Number(item.seq),
    fromCell: str(item.fromCell),
    toCell: str(item.toCell),
    createdAt: String(item.createdAtUtc ?? ''),
    startedAt: str(item.startedAtUtc),
    finishedAt: str(item.finishedAtUtc),
    seconds: typeof item.seconds === 'number' ? item.seconds : null
  }));
}

/** GET /api/kernel/task-history 与 /api/control/history：只校验外形，列由 historySheet 取。 */
export function normalizeHistory(raw: unknown): HistoryBatch {
  const batch = raw as HistoryBatch | null;
  if (!Array.isArray(batch?.items)) throw new Error('任务追踪数据格式不正确，未导出。');
  return { truncated: batch.truncated === true, items: batch.items };
}

/** 作业上的四向车工单字段（GET /api/kernel/jobs 的 taskNo / relativeTaskNo / palletBarcode / taskLevel / taskKind）。 */
function ticketOf(job: any): ShuttleTaskTicket | null {
  if (job?.taskNo == null) return null;
  const relative = job.relativeTaskNo != null && Number(job.relativeTaskNo) > 0 ? String(job.relativeTaskNo) : null;
  const taskKind = intOrNull(job.taskKind);
  return {
    taskNo: String(job.taskNo),
    relativeTaskNo: relative,
    palletBarcode: str(job.palletBarcode),
    taskLevel: intOrNull(job.taskLevel),
    taskKind,
    taskKindLabel: rmsTaskKindLabel(taskKind),
    taskStatus: intOrNull(job.taskStatus),
    wait: parseTaskWait(job.remark)
  };
}

/** 合并 flows 快照与 GET /api/kernel/jobs，只留未结束的；jobs 中未出现在 flows 里的作业单独成行。 */
export function mergeShuttleTasks(
  snapshot: FlowSnapshot | null,
  jobsRaw: unknown,
  vehicles: KernelVehicleSummary[]
): ShuttleTaskView[] {
  const flows = snapshot?.items ?? [];
  const jobs = listFrom(jobsRaw).filter(job => str(job?.jobId));
  const vehicleById = new Map(vehicles.map(v => [v.rmsId, v]));
  const jobById = new Map<string, any>(jobs.map(job => [job.jobId, job]));

  const seenJobIds = new Set<string>();
  const out: ShuttleTaskView[] = [];

  for (const flow of flows) {
    const isManual = verifiedManual(flow);
    const job = flow.jobId ? jobById.get(flow.jobId) ?? null : null;
    if (flow.jobId) seenJobIds.add(flow.jobId);
    if (TERMINAL_STATUSES.has(flow.status)) continue;

    const vehicleId = flow.assignedVehicle ?? intOrNull(job?.claimedBy);
    const vehicleMeta = vehicleId != null ? vehicleById.get(vehicleId) : undefined;
    const sourceCell = str(job?.pickupCellCode) ?? str(flow.source);
    const destCell = str(job?.dropoffCellCode) ?? str(flow.destination);
    const currentCell = str(flow.currentCell) ?? vehicleMeta?.currentCell ?? null;
    const tier =
      extractTier(currentCell) ??
      extractTier(sourceCell) ??
      extractTier(destCell) ??
      vehicleMeta?.tier ??
      intOrNull(job?.pickupLayer);

    // 后端把所有内核作业的留痕都标成 History（含未结束的），颜色按作业状态取。
    const { severity, pillTone } = flow.scope === 'History' ? resolveJobSeverity(flow.status) : severityFromFlowTone(tone(flow));
    const hasRoute = !!flow.routeId && (flow.lastStep ?? 0) > 0;
    const canCancelJob = !isManual && !!flow.jobId;
    const canCancelRoute = hasRoute && vehicleId != null;

    let cancelBlockedReason = '';
    if (isManual) cancelBlockedReason = '人工移车无内核作业，可直接撤回路径或复位';
    else if (!flow.jobId) cancelBlockedReason = '未绑定内核作业单号';

    const startedStep = flow.steps.find(s => s.beganAtUtc || s.beganAtLocal);
    const startedAt = startedStep?.beganAtUtc || startedStep?.beganAtLocal || flow.beganAtLocal || flow.updatedAtUtc;

    out.push({
      // 行 key：有 jobId 一律用 jobId（作业进出 flows 窗口时选中行不丢），否则用 flowId。
      id: flow.jobId ?? flow.flowId,
      flowId: flow.flowId,
      jobId: flow.jobId,
      controlId: flow.controlId ?? (job?.controlId != null ? String(job.controlId) : null),
      barcode: str(job?.barcode) ?? str(flow.barcode),
      ticket: ticketOf(job),
      kind: flow.kind,
      kindLabel: kindLabel(flow),
      status: flow.status,
      statusLabel: statusLabel(flow),
      tone: pillTone,
      severity,
      isManual,
      assignedVehicle: vehicleId,
      segment: intOrNull(job?.segment),
      tier,
      sourceCell,
      destCell,
      currentCell,
      confirmedStep: flow.confirmedStep,
      grantedStep: flow.grantedStep,
      lastStep: flow.lastStep,
      createdAt: str(job?.orderTimeUtc),
      startedAt,
      updatedAt: flow.updatedAtUtc,
      errorText: str(flow.errorText),
      blocker: flow.blocker
        ? {
            rmsId: flow.blocker.rmsId,
            blockerIds: flow.blocker.blockerIds ?? [],
            kind: flow.blocker.kind,
            reason: flow.blocker.reason,
            cellCode: flow.blocker.cellCode
          }
        : null,
      etaText: flow.eta?.seconds != null && flow.eta.seconds >= 0 ? `约 ${Math.ceil(flow.eta.seconds)} 秒` : null,
      steps: flow.steps,
      events: flow.events,
      recovery: flow.recovery,
      canRecoverFlow: canRecover(snapshot, flow),
      canCancelJob,
      canCancelRoute,
      cancelBlockedReason,
      rawFlow: flow
    });
  }

  for (const job of jobs) {
    const jobId: string = job.jobId;
    if (seenJobIds.has(jobId)) continue;
    const status = str(job.status) ?? 'New';
    const kind = str(job.kind) ?? 'Transport';
    const vehicleId = intOrNull(job.claimedBy);
    const vehicleMeta = vehicleId != null ? vehicleById.get(vehicleId) : undefined;
    // 车辆正在执行本作业时，才借用车辆上的路线与段许可。
    const runningVehicle = vehicleMeta?.jobId === jobId ? vehicleMeta : undefined;
    const sourceCell = str(job.pickupCellCode);
    const destCell = str(job.dropoffCellCode);
    const currentCell = vehicleMeta?.currentCell ?? null;
    const tier = extractTier(currentCell) ?? vehicleMeta?.tier ?? intOrNull(job.pickupLayer);
    const { severity, pillTone } = resolveJobSeverity(status);

    out.push({
      id: jobId,
      flowId: `JOB:${jobId}`,
      jobId,
      controlId: job.controlId != null ? String(job.controlId) : null,
      barcode: str(job.barcode),
      ticket: ticketOf(job),
      kind,
      kindLabel: JOB_KIND_LABELS[kind] ?? kind,
      status,
      statusLabel: JOB_STATUS_LABELS[status] ?? status,
      tone: pillTone,
      severity,
      isManual: false,
      assignedVehicle: vehicleId,
      segment: intOrNull(job.segment),
      tier,
      sourceCell,
      destCell,
      currentCell,
      confirmedStep: runningVehicle?.confirmedStep ?? null,
      grantedStep: runningVehicle?.grantedStep ?? null,
      lastStep: null,
      createdAt: str(job.orderTimeUtc),
      startedAt: str(job.orderTimeUtc),
      updatedAt: str(job.updatedAtUtc),
      errorText: null,
      blocker: null,
      etaText: null,
      steps: [],
      events: [],
      recovery: { allowed: false, action: null, reason: '', revision: null },
      canRecoverFlow: false,
      canCancelJob: true,
      canCancelRoute: !!runningVehicle?.routeId,
      cancelBlockedReason: '',
      rawFlow: null
    });
  }

  return out;
}

/** 业务控制单列表；流程留痕由 attachBusinessFlows 按 controlId 另行挂上。 */
export function normalizeBusinessOrders(controlRaw: unknown): { total: number; items: BusinessOrderItem[] } {
  const res = controlRaw as Record<string, any> | null;
  const rows = Array.isArray(res?.['items']) ? res['items'] : [];
  const total = Number.isSafeInteger(res?.['total']) ? Number(res['total']) : rows.length;

  const items: BusinessOrderItem[] = rows.map((row: any) => {
    const controlId = String(row?.controlID ?? row?.controlId ?? '');
    const tMeta = businessTypeMeta(row?.type);
    const sMeta = businessStatusMeta(row?.status, row?.endTime);
    return {
      controlId,
      manageId: str(row?.manageID ?? row?.manageId),
      barcode: String(row?.barcode ?? ''),
      type: String(row?.type ?? ''),
      typeLabel: tMeta.label,
      typeTone: tMeta.tone,
      status: String(row?.status ?? ''),
      statusLabel: sMeta.label,
      statusTone: sMeta.tone,
      startCode: String(row?.startCode ?? ''),
      endCode: String(row?.endCode ?? ''),
      beginTime: str(row?.beginTime),
      endTime: str(row?.endTime),
      materialName: str(row?.materialName),
      goodsBarcode: str(row?.goodsBrarcode ?? row?.goodsBarcode),
      controlBatch: str(row?.controlBatch),
      remark: str(row?.remark),
      errorText: str(row?.errorText),
      flow: null
    };
  });

  return { total, items };
}

/** 历史任务记录：/api/control/history 的 OrderHistory → 业务单视图（IO_CONTROL_HIS 字段名不同）。 */
export function normalizeBusinessHistory(rows: readonly Record<string, any>[]): BusinessOrderItem[] {
  return rows.map((row: any) => {
    const controlId = String(row?.controlId ?? '');
    const tMeta = businessTypeMeta(row?.type);
    const endTime = str(row?.endAt);
    const sMeta = businessStatusMeta(row?.status, endTime);
    return {
      controlId,
      manageId: str(row?.manageId),
      barcode: String(row?.barcode ?? ''),
      type: String(row?.type ?? ''),
      typeLabel: tMeta.label,
      typeTone: tMeta.tone,
      status: String(row?.status ?? ''),
      statusLabel: sMeta.label,
      statusTone: sMeta.tone,
      startCode: String(row?.startCode ?? ''),
      endCode: String(row?.endCode ?? ''),
      beginTime: str(row?.beginAt),
      endTime,
      materialName: str(row?.material),
      goodsBarcode: null,
      controlBatch: str(row?.batch),
      remark: str(row?.remark),
      errorText: str(row?.error),
      flow: null
    };
  });
}

/** 本页控制单号（正整数，去重，至多 100 个），用于 flows/business?controlIds=。 */
export function businessControlIds(items: BusinessOrderItem[]): number[] {
  const ids = items.map(o => Number(o.controlId)).filter(id => Number.isSafeInteger(id) && id > 0);
  return [...new Set(ids)].slice(0, 100);
}

/** 按 controlId 把业务留痕挂到控制单上。 */
export function attachBusinessFlows(items: BusinessOrderItem[], flows: Flow[]): BusinessOrderItem[] {
  const flowByControl = new Map(flows.filter(f => f.controlId).map(f => [String(f.controlId), f]));
  return items.map(o => ({ ...o, flow: flowByControl.get(o.controlId) ?? null }));
}

export function normalizeEquipmentTasks(
  raw: unknown,
  i18nMap: Record<string, string>,
  translate: (key: string) => string
): { total: number; items: EquipmentTaskItem[] } {
  const res = raw as Record<string, any> | null;
  const rows = Array.isArray(res?.['items']) ? res['items'] : [];
  const total = Number.isSafeInteger(res?.['total']) ? Number(res['total']) : rows.length;

  const items: EquipmentTaskItem[] = rows.map((row: any) => {
    const rawType = String(row?.type ?? '');
    const typeKey = i18nMap[rawType] || rawType;
    const translated = typeKey.startsWith('routes.') ? translate(typeKey) : typeKey;
    const typeLabel = translated && translated !== typeKey ? translated : rawType;

    let errorText: string | null = null;
    if (row?.error) {
      try {
        const parsed = typeof row.error === 'string' ? JSON.parse(row.error) : row.error;
        if (parsed?.error) {
          // 没发出去的原因存的是错误码（如 09011），换成文字；语言文件里没有的原样显示
          const reason = String(parsed.error);
          const reasonKey = `server.${reason}`;
          const reasonText = /^\d{5}$/.test(reason) ? translate(reasonKey) : reasonKey;
          errorText = reasonText !== reasonKey ? reasonText : reason;
          if (row.state === 'Error' && parsed.device) errorText += `（${parsed.device}）`;
        } else if (typeof row.error === 'string') {
          errorText = row.error;
        }
      } catch {
        errorText = typeof row.error === 'string' ? row.error : null;
      }
    }

    const sMeta = equipmentStateMeta(row?.state, errorText);
    const state = String(row?.state ?? '');
    const isLanewayVirtual = rawType === 'LanewayVirtual';
    const number = str(row?.number != null ? String(row.number) : null);
    const completed = state === 'Completed';
    return {
      id: Number(row?.id ?? 0),
      task: String(row?.task ?? ''),
      number: number === '0' ? null : number,
      type: rawType,
      typeLabel,
      isLanewayVirtual,
      state,
      stateLabel: sMeta.label,
      stateTone: sMeta.tone,
      stateRunning: !!sMeta.running,
      originalDevice: String(row?.originalDevice ?? ''),
      destinationDevice: String(row?.destinationDevice ?? ''),
      originalCoordinate: String(row?.originalCoordinate ?? ''),
      destinationCoordinate: String(row?.destinationCoordinate ?? ''),
      // 后端 ViewModel 属性名即为 currenLocation（缺 t），按原样读取
      currentLocation: String(row?.currenLocation ?? ''),
      barcode: String(row?.barcode ?? ''),
      priority: intOrNull(row?.priority),
      order: intOrNull(row?.index),
      parameters: String(row?.parameters ?? ''),
      sendCount: intOrNull(row?.sendCount),
      remark: String(row?.remark ?? ''),
      createTime: str(row?.createTime),
      startedTime: str(row?.startedTime),
      completedTime: str(row?.completedTime),
      updateTime: str(row?.updateTime),
      canResend: !isLanewayVirtual && !completed && number != null && number !== '0',
      canFinish: !completed,
      errorText
    };
  });

  return { total, items };
}
