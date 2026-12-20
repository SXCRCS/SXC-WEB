export type ChargerEdge = 'x' | '-x' | 'y' | '-y';
export const chargerEdges: Readonly<Record<ChargerEdge, [number, number]>> = {
  x: [1, 0], '-x': [-1, 0], y: [0, 1], '-y': [0, -1]
};
export interface ChargerMarker {
  cell: string;
  x: number;
  y: number;
  yaw: number;
  screenAngle: number;
}

/** Optional layout.view.chargers: [{cell:'01-01-02', edge:'-x'}]. edge controls presentation only. */
export function chargerEdge(view: any, cell: string): ChargerEdge | null {
  const specs = Array.isArray(view?.chargers) ? view.chargers : [];
  const matching = specs.filter(item => item?.cell === cell);
  const item = matching.length === 1 ? matching[0] : null;
  return typeof item?.edge === 'string' && Object.hasOwn(chargerEdges, item.edge) ? item.edge : null;
}
