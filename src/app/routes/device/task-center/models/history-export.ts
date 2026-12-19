import { localStamp, stamp } from './flow.model';
import { businessStatusMeta, businessTypeMeta, JOB_KIND_LABELS } from './status-meta';

/** 导出的历史种类：车任务 / 车任务分段 / 业务控制单 */
export type HistoryKind = 'task' | 'segment' | 'control';
export interface HistoryBatch { truncated: boolean; items: Record<string, any>[]; }
type Translate = (key: string) => string;

const KEY = 'routes.device.kernelFlow.';
/** 列名即接口字段名，表头取 history.columns.字段名 */
const COLUMNS: Record<HistoryKind, readonly string[]> = {
  task: ['taskNo', 'rmsId', 'barcode', 'startCell', 'endCell', 'kind', 'createdAt', 'startAt', 'endAt', 'seconds',
    'segments', 'moveSeconds', 'orderId', 'jobId'],
  segment: ['rmsId', 'taskNo', 'barcode', 'seq', 'kind', 'fromCell', 'toCell', 'state', 'sentAt', 'startAt', 'endAt', 'seconds',
    'jobId', 'taskId'],
  control: ['controlId', 'manageId', 'barcode', 'type', 'status', 'startCode', 'endCode', 'beginAt', 'endAt', 'seconds',
    'device', 'material', 'batch', 'error', 'remark']
};

/** 物理帧的动作 / 状态名，没有收录的显示原值。 */
export function frameText(group: 'kinds' | 'states', value: string, t: Translate): string {
  const key = `${KEY}deviceTasks.${group}.${value}`;
  const text = t(key);
  return text === key ? value : text;
}

/** 带时区的换成本机时间，不带时区的是站点墙钟，原样显示到秒。 */
function timeText(value: string): string {
  return /(Z|[+-]\d\d:\d\d)$/.test(value) ? stamp(value, true) : localStamp(value, true)?.slice(0, 19) ?? '';
}

export function historySheet(kind: HistoryKind, items: HistoryBatch['items'], t: Translate): { headers: string[]; rows: unknown[][] } {
  const cell = (row: Record<string, any>, name: string): unknown => {
    const value = row[name];
    if (value == null) return '';
    if (name.endsWith('At')) return timeText(String(value));
    if (kind === 'segment' && name === 'kind') return frameText('kinds', String(value), t);
    if (name === 'state') return frameText('states', String(value), t);
    if (name === 'kind') return JOB_KIND_LABELS[value] ?? value;
    if (name === 'type') return businessTypeMeta(value).label;
    if (name === 'status') return businessStatusMeta(value, row['endAt']).label;
    return value;
  };
  return {
    headers: COLUMNS[kind].map(name => t(`${KEY}history.columns.${name}`)),
    rows: items.map(row => COLUMNS[kind].map(name => cell(row, name)))
  };
}
