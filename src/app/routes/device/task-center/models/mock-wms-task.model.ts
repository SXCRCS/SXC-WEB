/** 模拟出入库（入库 / 出库 / 移库）的数据模型。站台和货位由后端按 WMS 规则选，前端只展示和下发。 */

export type MockWmsTaskType = 1 | 2 | 3;
/** lane = 做满一条巷道再换，spread = 各巷道轮流，random = 随机 */
export type MockWmsPickStrategy = 'lane' | 'spread' | 'random';

export interface MockWmsStation {
  code: string;
  /** 四向车直接取放货的层间线口；否则是输送线的出入口 */
  direct: boolean;
}

export interface MockWmsSlot {
  /** 层-列-排，如 "02-05-07" */
  code: string;
  bay: number;
  loaded: boolean;
  /** 有没做完的任务 */
  busy: boolean;
}

export interface MockWmsLayer {
  layer: number;
  layers: number[];
  inbound: MockWmsStation[];
  outbound: MockWmsStation[];
  slots: MockWmsSlot[];
}

export interface MockWmsPlanRequest {
  layer: number;
  type: MockWmsTaskType;
  /** true = 只在 starts、ends 里选；false = 按 count、strategy、bay 自动选 */
  manual: boolean;
  count: number;
  strategy: MockWmsPickStrategy;
  bay: number | null;
  stations: string[];
  starts: string[];
  ends: string[];
}

export interface MockWmsPlan {
  tasks: { start: string; end: string }[];
  starts: string[];
  ends: string[];
  /** 手动指定、但不符合规则的货位 */
  skipped: string[];
  /** 有货位因为巷道里有不能同时做的单而没选 */
  conflict: boolean;
}

export interface MockWmsTaskPayloadItem {
  taskId: string;
  taskType: MockWmsTaskType;
  whArea: string;
  startNode: string;
  endNode: string;
  containerCode: string;
  batchNo: string;
  materialCode: string;
  materialName: string;
}

export interface MockWmsSubmitRequest {
  priority: number;
  tasks: MockWmsTaskPayloadItem[];
}

export interface MockWmsSubmitResult {
  ok: boolean;
  msg: string;
}

export interface MockWmsTaskDraft {
  start: string;
  end: string;
  taskId: string;
  containerCode: string;
  status: 'pending' | 'sending' | 'ok' | 'fail';
  message?: string;
}

export interface MockWmsTaskDialogData {
  defaultLayer: number;
  defaultWhArea: string;
  loadLayer: (layer: number) => Promise<MockWmsLayer>;
  plan: (req: MockWmsPlanRequest) => Promise<MockWmsPlan>;
  submitOne: (req: MockWmsSubmitRequest) => Promise<MockWmsSubmitResult>;
  onSubmitted: () => void;
}

/** WMS 接单接口的货位编码是 6 位「排列层」，站台号原样 */
export function toWmsNode(code: string): string {
  const m = /^(\d{2})-(\d{2})-(\d{2})$/.exec(code);
  return m ? `${m[3]}${m[2]}${m[1]}` : code;
}
