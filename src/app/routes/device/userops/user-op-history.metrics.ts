export interface UserOpRow {
  opType: string;
  targetType: string;
  targetId: string | null;
  operatorId: string | null;
  reason: string | null;
  authorizationState: string;
  cell: string | null;
  layer: number | null;
  message: string | null;
  requestedAtUtc: string;
}

export type UserOpPreset = 'today' | 'last7' | 'month' | 'year' | 'all';

export interface OperatorRankItem {
  rank: number;
  operatorId: string;
  displayName: string;
  initial: string;
  total: number;
  done: number;
  rejected: number;
  sharePercent: number;
  shareText: string;
  barWidthPercent: number;
  doneRatio: number;
  topOpType: string;
  topOpLabel: string;
  topOpCount: number;
}

export interface OpTypeStatItem {
  opType: string;
  label: string;
  count: number;
  sharePercent: number;
  shareText: string;
  barWidthPercent: number;
  tone: OpTone;
}

export interface UserOpStatsReport {
  totalCount: number;
  serverTotal: number;
  doneCount: number;
  rejectedCount: number;
  successRateText: string;
  operatorCount: number;
  truncated: boolean;
  operators: OperatorRankItem[];
  topActions: OpTypeStatItem[];
}

export type OpTone = 'red' | 'orange' | 'blue' | 'cyan' | 'green';

const pad2 = (n: number) => String(n).padStart(2, '0');
const DAY_MS = 86_400_000;

export function addDaysKey(dateKey: string, delta: number): string {
  const d = new Date(Date.parse(`${dateKey}T00:00:00Z`) + delta * DAY_MS);
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
}

export function formatPct(part: number, total: number): string {
  if (!total) return '—';
  const v = (part / total) * 100;
  if (v > 0 && v < 0.1) return '<0.1%';
  if (v < 100 && v > 99.9) return '>99.9%';
  return `${v.toFixed(1)}%`;
}

export function opActionTone(opType: string): OpTone {
  switch (opType) {
    case 'CancelJob':
    case 'CancelRoute':
    case 'ClearOrphan':
      return 'red';
    case 'Disable':
    case 'DisableCharger':
    case 'QuarantineCell':
    case 'UnbindJob':
    case 'PauseDispatch':
      return 'orange';
    case 'Enable':
    case 'EnableCharger':
    case 'ReleaseCell':
    case 'ResumeDispatch':
    case 'ResumeRequest':
      return 'green';
    case 'PickUp':
    case 'DropOff':
    case 'SetCellGoods':
    case 'ChangeEnd':
      return 'cyan';
    default:
      return 'blue';
  }
}

export function buildUserOpStats(
  rows: readonly UserOpRow[],
  serverTotal: number,
  unknownOperatorLabel: string,
  opLabelFn: (opType: string) => string
): UserOpStatsReport {
  let doneCount = 0;
  let rejectedCount = 0;

  const opMap = new Map<string, {
    total: number;
    done: number;
    rejected: number;
    byType: Map<string, number>;
  }>();
  const actionMap = new Map<string, number>();

  for (const r of rows) {
    const isDone = r.authorizationState === 'Done';
    if (isDone) doneCount++;
    else rejectedCount++;

    const opKey = (r.operatorId ?? '').trim();
    let entry = opMap.get(opKey);
    if (!entry) {
      entry = { total: 0, done: 0, rejected: 0, byType: new Map<string, number>() };
      opMap.set(opKey, entry);
    }
    entry.total++;
    if (isDone) entry.done++;
    else entry.rejected++;
    entry.byType.set(r.opType, (entry.byType.get(r.opType) ?? 0) + 1);

    actionMap.set(r.opType, (actionMap.get(r.opType) ?? 0) + 1);
  }

  const totalCount = rows.length;
  const sortedOps = [...opMap.entries()].sort((a, b) => {
    if (b[1].total !== a[1].total) return b[1].total - a[1].total;
    return a[0].localeCompare(b[0], 'zh-CN', { numeric: true });
  });
  const maxOpTotal = sortedOps[0]?.[1].total ?? 1;

  const operators: OperatorRankItem[] = sortedOps.map(([operatorId, stat], idx) => {
    let topOpType = '';
    let topOpCount = 0;
    for (const [t, c] of stat.byType.entries()) {
      if (c > topOpCount) {
        topOpType = t;
        topOpCount = c;
      }
    }
    const displayName = operatorId || unknownOperatorLabel;
    return {
      rank: idx + 1,
      operatorId,
      displayName,
      initial: displayName.slice(0, 1).toUpperCase(),
      total: stat.total,
      done: stat.done,
      rejected: stat.rejected,
      sharePercent: totalCount ? (stat.total / totalCount) * 100 : 0,
      shareText: formatPct(stat.total, totalCount),
      barWidthPercent: (stat.total / maxOpTotal) * 100,
      doneRatio: stat.total ? (stat.done / stat.total) * 100 : 0,
      topOpType,
      topOpLabel: topOpType ? opLabelFn(topOpType) : '—',
      topOpCount
    };
  });

  const sortedActions = [...actionMap.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8);
  const maxAction = sortedActions[0]?.[1] ?? 1;

  const topActions: OpTypeStatItem[] = sortedActions.map(([opType, count]) => ({
    opType,
    label: opLabelFn(opType),
    count,
    sharePercent: totalCount ? (count / totalCount) * 100 : 0,
    shareText: formatPct(count, totalCount),
    barWidthPercent: (count / maxAction) * 100,
    tone: opActionTone(opType)
  }));

  return {
    totalCount,
    serverTotal,
    doneCount,
    rejectedCount,
    successRateText: formatPct(doneCount, totalCount),
    operatorCount: sortedOps.filter(([id]) => !!id).length,
    truncated: serverTotal > rows.length,
    operators,
    topActions
  };
}
