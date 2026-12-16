/** Presentation data only: no device ID can be manufactured from a grid. */
export type ChargerEdge = 'x' | '-x' | 'y' | '-y';
export const chargerEdges: Readonly<Record<ChargerEdge, [number, number]>> = {
  x: [1, 0], '-x': [-1, 0], y: [0, 1], '-y': [0, -1]
};
export interface ChargerMarker {
  cell: string;
  deviceId: string | null;
  x: number;
  y: number;
  yaw: number;
  screenAngle: number;
}

/** Optional layout.view.chargers: [{cell:'01-01-02', deviceId:'actual-id', edge:'-x'}].
 * Exactly one ID per cell and one cell per ID; edge controls presentation only. */
export function chargerSettings(view: any, cell: string): { deviceId: string | null; edge: ChargerEdge | null } {
  const specs = Array.isArray(view?.chargers) ? view.chargers : [];
  const matching = specs.filter(item => item?.cell === cell);
  const item = matching.length === 1 ? matching[0] : null;
  const id = typeof item?.deviceId === 'string' ? item.deviceId.trim() : '';
  const registered = /^[1-9][0-9]{0,9}$/.test(id) && Number(id) <= 2147483647 &&
    specs.filter(s => s?.deviceId === id).length === 1;
  const edge = typeof item?.edge === 'string' && Object.hasOwn(chargerEdges, item.edge) ? item.edge : null;
  return { deviceId: registered ? id : null, edge };
}
