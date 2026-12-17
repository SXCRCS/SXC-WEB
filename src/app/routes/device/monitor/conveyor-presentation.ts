export interface ConveyorFrameSpec { roller: string; transfer: string; }
export interface ConveyorFrame extends ConveyorFrameSpec {
  layer: number;
  x: number; y: number; width: number; depth: number; alongX: boolean;
}

/** Presentation only: never remap IDs, add cells or join equipment commands. */
export function conveyorFrames(layout: any): ConveyorFrame[] {
  const source = layout?.view?.conveyorFrames;
  const devices = new Map<string, any>((layout?.device || []).map((d: any) => [String(d.id), d]));
  if (!Array.isArray(source)) return [];
  const out: ConveyorFrame[] = [], used = new Set<string>();
  const near = (a: number, b: number) => Math.abs(a - b) < 0.001;
  const axis = (d: any) => typeof d.pos?.d === 'string' && d.pos.d.replace(/^-/, '');
  for (const spec of source as ConveyorFrameSpec[]) {
    if (!spec || typeof spec.roller !== 'string' || typeof spec.transfer !== 'string' ||
        spec.roller === spec.transfer || used.has(spec.roller) || used.has(spec.transfer)) continue;
    const a = devices.get(spec.roller), b = devices.get(spec.transfer);
    if (!a || !b || a.type !== 'conveyor' || b.type !== 'conveyor' || a.model === 'transfer' || a.model === 'dispenser' || b.model !== 'transfer') continue;
    if (!Number.isInteger(a.layer) || a.layer < 1 || a.layer > 2 ** 30 || (a.layer & (a.layer - 1)) !== 0 || a.layer !== b.layer) continue;
    if (![a,b].every(v => [v.pos?.x,v.pos?.y,v.pos?.z,v.size?.x,v.size?.y].every(Number.isFinite) && v.size.x > 0 && v.size.y > 0)) continue;
    const dir = axis(a);
    if ((dir !== 'x' && dir !== 'y') || dir !== axis(b) || !near(a.pos.z,b.pos.z)) continue;
    const other = dir === 'x' ? 'y' : 'x', [first,last] = a.pos[dir] < b.pos[dir] ? [a,b] : [b,a];
    if (!near(a.pos[other],b.pos[other]) || !near(a.size[other],b.size[other])) continue;
    const gap = last.pos[dir] - first.pos[dir] - first.size[dir];
    const allowance = Math.max(0, (Number(layout.axis?.step) || 11) - (Number(layout.axis?.cell) || 10));
    if (gap < -0.001 || gap > allowance + 0.001) continue;
    const length = last.pos[dir] + last.size[dir] - first.pos[dir];
    out.push({roller: String(a.id), transfer: String(b.id), layer: Math.log2(a.layer), x: first.pos.x, y: first.pos.y,
      width: dir === 'x' ? length : a.size.x, depth: dir === 'x' ? a.size.y : length, alongX: dir === 'x'});
    used.add(String(a.id)); used.add(String(b.id));
  }
  return out;
}
