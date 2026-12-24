export interface RoleItem {
  id: number;
  name: string;
  remark?: string | null;
}

export interface UserRoleRef {
  id: number;
  name: string;
}

export interface UserItem {
  id: number;
  name: string;
  account: string;
  role?: UserRoleRef[];
  avatar?: string | null;
}

export interface LogOperator {
  name: string;
  avatar?: string | null;
}

export interface LogItem {
  id?: number;
  time: string;
  message: string;
  request: string;
  data?: string | null;
  ipAddress: string;
  operator?: LogOperator | null;
}

export interface RawMenuNode {
  data: {
    id: number;
    name: string;
    type: 'Menu' | 'UI';
    media?: string;
  };
  children?: RawMenuNode[];
}

export interface PermMediaFlags {
  monitor?: boolean;
  tablet?: boolean;
  mobile?: boolean;
}

export interface PermTreeNode {
  id: number;
  name: string;
  type: 'Menu' | 'UI';
  media: PermMediaFlags;
  depth: number;
  parentId: number | null;
  expanded: boolean;
  disabled: boolean;
  hasChildren: boolean;
  children: PermTreeNode[];
  menuChildren: PermTreeNode[];
  uiChildren: PermTreeNode[];
}

export type HttpMethodTone = 'blue' | 'green' | 'orange' | 'red' | 'slate';

export interface ParsedRequestLine {
  method: string;
  tone: HttpMethodTone;
  path: string;
}

export function extractServerError(
  err: any,
  translate: (key: string) => string
): { status: number; message: string; keepOpen: boolean } {
  const status = Number(err?.status ?? 0);
  const code = err?.error?.errorMessage;
  if (status === 409) {
    return {
      status,
      message: code ? `${translate(`server.${code}`)} (${code})` : translate('shared.notification.fail'),
      keepOpen: true
    };
  }
  if (status === 410) {
    return {
      status,
      message: code ? `${translate(`server.${code}`)} (${code})` : translate('shared.notification.fail'),
      keepOpen: false
    };
  }
  if (status === 422) {
    return {
      status,
      message: code ? `${translate(`server.${code}`)} (${code})` : translate('shared.notification.fail'),
      keepOpen: false
    };
  }
  return {
    status,
    message: code ? `${translate(`server.${code}`)} (${code})` : translate('shared.notification.fail'),
    keepOpen: false
  };
}

export function buildQueryString(params: Record<string, string | number | null | undefined>): string {
  const parts: string[] = [];
  for (const [k, v] of Object.entries(params)) {
    if (v === null || v === undefined || v === '') continue;
    parts.push(`${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`);
  }
  return parts.join('&');
}

const pad2 = (n: number) => String(n).padStart(2, '0');

export function formatLocalDateTime(raw: string | null | undefined): string {
  if (!raw) return '—';
  const d = new Date(raw);
  if (!Number.isFinite(d.getTime())) return String(raw);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
}

export function localDateKey(d: Date = new Date()): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

export function parseRequestLine(req: string | null | undefined): ParsedRequestLine {
  const text = (req ?? '').trim();
  const match = /^(GET|POST|PUT|DELETE|PATCH)\s+(.+)$/i.exec(text);
  if (!match) {
    return { method: '', tone: 'slate', path: text || '—' };
  }
  const method = match[1].toUpperCase();
  const path = match[2].trim();
  let tone: HttpMethodTone = 'slate';
  if (method === 'GET') tone = 'blue';
  else if (method === 'POST') tone = 'green';
  else if (method === 'PUT' || method === 'PATCH') tone = 'orange';
  else if (method === 'DELETE') tone = 'red';
  return { method, tone, path };
}

export function prettyJson(raw: string, formatter: (s: string, indent: number) => string): string {
  try {
    return formatter(raw, 2);
  } catch {
    return raw;
  }
}

export function textInitial(name: string | null | undefined): string {
  const trimmed = (name ?? '').trim();
  return trimmed ? trimmed.slice(0, 1).toUpperCase() : '?';
}

export function parseMediaFlags(media: string | undefined): PermMediaFlags {
  if (typeof media !== 'string' || !media.trim()) return {};
  const flags: PermMediaFlags = {};
  for (const part of media.split(',')) {
    const key = part.trim();
    if (key === 'monitor' || key === 'tablet' || key === 'mobile') {
      flags[key] = true;
    }
  }
  return flags;
}

export function buildPermTree(
  rawChildren: RawMenuNode[],
  permissionSet: Set<number>
): { roots: PermTreeNode[]; nodeMap: Map<number, PermTreeNode>; allIds: number[] } {
  const nodeMap = new Map<number, PermTreeNode>();
  const allIds: number[] = [];

  const convert = (raw: RawMenuNode, depth: number, parentId: number | null): PermTreeNode | null => {
    if (!raw?.data) return null;
    const node: PermTreeNode = {
      id: raw.data.id,
      name: raw.data.name,
      type: raw.data.type,
      media: parseMediaFlags(raw.data.media),
      depth,
      parentId,
      expanded: true,
      disabled: raw.data.type === 'UI' && parentId !== null && !permissionSet.has(parentId),
      hasChildren: false,
      children: [],
      menuChildren: [],
      uiChildren: []
    };
    nodeMap.set(node.id, node);
    allIds.push(node.id);

    if (Array.isArray(raw.children) && raw.children.length) {
      for (const childRaw of raw.children) {
        const child = convert(childRaw, depth + 1, node.id);
        if (!child) continue;
        node.children.push(child);
        if (child.type === 'UI') node.uiChildren.push(child);
        else node.menuChildren.push(child);
      }
    }
    node.hasChildren = node.children.length > 0;
    return node;
  };

  const roots: PermTreeNode[] = [];
  for (const raw of rawChildren ?? []) {
    const node = convert(raw, 0, null);
    if (node) roots.push(node);
  }
  return { roots, nodeMap, allIds };
}

export function collectDescendants(node: PermTreeNode): PermTreeNode[] {
  const out: PermTreeNode[] = [];
  const stack = [...node.children];
  while (stack.length) {
    const cur = stack.pop()!;
    out.push(cur);
    if (cur.children.length) {
      stack.push(...cur.children);
    }
  }
  return out;
}

export function isNodeChecked(node: PermTreeNode, selected: Set<number>): boolean {
  if (node.type === 'UI') return selected.has(node.id);
  const menuDesc = collectDescendants(node).filter(n => n.type === 'Menu');
  if (!menuDesc.length) return selected.has(node.id);
  return menuDesc.some(n => selected.has(n.id));
}

export function isNodeIndeterminate(node: PermTreeNode, selected: Set<number>): boolean {
  if (node.type === 'UI') return false;
  const menuDesc = collectDescendants(node).filter(n => n.type === 'Menu');
  if (!menuDesc.length) return false;
  const anySelected = menuDesc.some(n => selected.has(n.id));
  const allSelected = menuDesc.every(n => selected.has(n.id));
  return anySelected && !allSelected;
}

/** 级联选中：父子菜单联动，菜单未选时它下面的 UI 权限不可选 */
export function togglePermNode(
  node: PermTreeNode,
  selected: Set<number>,
  nodeMap: Map<number, PermTreeNode>
): void {
  if (node.disabled) return;

  const nowSelected = !selected.has(node.id);
  if (nowSelected) selected.add(node.id);
  else selected.delete(node.id);

  const descendants = collectDescendants(node);
  if (descendants.length) {
    if (nowSelected) {
      for (const d of descendants) {
        if (d.type === 'Menu') selected.add(d.id);
        if (d.type === 'UI') d.disabled = false;
      }
    } else {
      for (const d of descendants) {
        selected.delete(d.id);
        if (d.type === 'UI') d.disabled = true;
      }
    }
  }

  if (node.type === 'Menu') {
    let parentId = node.parentId;
    while (parentId !== null) {
      const parent = nodeMap.get(parentId);
      if (!parent) break;
      const shouldSelect = isNodeChecked(parent, selected);
      if (shouldSelect) {
        selected.add(parent.id);
      } else {
        selected.delete(parent.id);
      }
      parentId = parent.parentId;
    }
  }
}

export function syncUiDisabledStates(roots: PermTreeNode[], selected: Set<number>): void {
  const walk = (node: PermTreeNode) => {
    for (const child of node.children) {
      if (child.type === 'UI') {
        child.disabled = !selected.has(node.id);
        if (child.disabled) selected.delete(child.id);
      }
      walk(child);
    }
  };
  for (const r of roots) walk(r);
}

export function setsEqual(a: Set<number>, b: Set<number>): boolean {
  if (a.size !== b.size) return false;
  for (const v of a) {
    if (!b.has(v)) return false;
  }
  return true;
}

const ROLE_TONES = ['blue', 'green', 'purple', 'cyan', 'orange'] as const;
export type RolePillTone = typeof ROLE_TONES[number];

export function roleToneById(id: number): RolePillTone {
  return ROLE_TONES[Math.abs(id) % ROLE_TONES.length];
}
