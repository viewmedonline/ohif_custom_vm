export type Point = [number, number, number];
export type Arc = { id: string; name: string; points: Point[] };
export type Measurement = {
  id: string; name: string; kind: 'length' | 'angle'; points: Point[];
  plane: 'axial' | 'transverse'; planePosition: number; arcId?: string;
};
export type DentalState = {
  arcs: Arc[]; selectedArc: string; measurements: Measurement[];
  slice: number; position: number; thickness: number; separation: number;
  width: number; level: number;
};
export const sessions = new Map<string, DentalState>();
export const MAX_DENTAL_SESSIONS = 8;
export const unsavedSessions = new Set<string>();
export function clearDentalSessions() {
  sessions.clear();
  unsavedSessions.clear();
}
export function confirmLeavingDentalViewer() {
  return unsavedSessions.size === 0 || window.confirm(
    'Hay anotaciones dentales sin exportar. Salir de este visor borrará las sesiones dentales en memoria. ¿Continuar sin exportarlas?'
  );
}
export const freshState = (): DentalState => ({
  arcs: [], selectedArc: '', measurements: [], slice: 0, position: 0,
  thickness: 1, separation: 1, width: 2000, level: 500,
});
export const copyState = (s: DentalState): DentalState => JSON.parse(JSON.stringify(s));
export function parseState(text: string, identity: object, geometry: object): DentalState {
  if (text.length > 2_000_000) throw new Error('Archivo demasiado grande (máximo 2 MB).');
  const document = JSON.parse(text);
  if (document.format !== 'viewmed-dental' || document.version !== 1 ||
    document.units !== 'mm' || document.coordinates !== 'DICOM-LPS' ||
    JSON.stringify(document.identity) !== JSON.stringify(identity) ||
    JSON.stringify(document.geometry) !== JSON.stringify(geometry)) {
    throw new Error('Archivo incompatible: versión, estudio, serie o geometría diferentes.');
  }
  const s = document.state;
  const bounded = (v: unknown, min: number, max: number) =>
    typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;
  const name = (s: unknown) => typeof s === 'string' && s.length > 0 && s.length <= 120;
  const point = (p: unknown) => Array.isArray(p) && p.length === 3 &&
    p.every(v => bounded(v, -100000, 100000));
  if (!s || !Array.isArray(s.arcs) || s.arcs.length > 100 ||
    !Array.isArray(s.measurements) || s.measurements.length > 1000 ||
    !s.arcs.every(a => name(a.id) && name(a.name) && Array.isArray(a.points) &&
      a.points.length <= 256 && a.points.every(point)) ||
    !s.measurements.every(m => name(m.id) && name(m.name) &&
      ['length', 'angle'].includes(m.kind) && ['axial', 'transverse'].includes(m.plane) &&
      bounded(m.planePosition, 0, 100000) &&
      Array.isArray(m.points) && m.points.length === (m.kind === 'angle' ? 3 : 2) &&
      m.points.every(point) && (m.plane !== 'transverse' || s.arcs.some(a => a.id === m.arcId))) ||
    !bounded(s.slice, 0, 100000) || !Number.isInteger(s.slice) ||
    !bounded(s.position, 0, 100000) || !bounded(s.thickness, 0, 20) ||
    !bounded(s.separation, 0.1, 20) || !bounded(s.width, 1, 100000) ||
    !bounded(s.level, -100000, 100000) ||
    (s.selectedArc !== '' && !s.arcs.some(a => a.id === s.selectedArc)) ||
    new Set(s.arcs.map(a => a.id)).size !== s.arcs.length ||
    new Set(s.measurements.map(m => m.id)).size !== s.measurements.length) {
    throw new Error('Anotaciones inválidas o valores fuera de límites.');
  }
  // Reconstruct only the schema fields; unknown properties are never retained.
  return {
    arcs: s.arcs.map(a => ({ id: a.id, name: a.name, points: a.points.map(p => [...p]) })),
    selectedArc: s.selectedArc,
    measurements: s.measurements.map(m => ({
      id: m.id, name: m.name, kind: m.kind, points: m.points.map(p => [...p]),
      plane: m.plane, planePosition: m.planePosition, arcId: m.arcId,
    })),
    slice: s.slice, position: s.position, thickness: s.thickness,
    separation: s.separation, width: s.width, level: s.level,
  };
}
export function serializeState(state: DentalState, identity: object, geometry: object) {
  return JSON.stringify({
    format: 'viewmed-dental', version: 1, units: 'mm', coordinates: 'DICOM-LPS',
    identity, geometry, state,
  }, null, 2);
}
export const length = (a: Point, b: Point) => Math.hypot(...a.map((v, i) => v - b[i]));
export function measure(m: Measurement): string {
  if (m.kind === 'length') return `${length(m.points[0], m.points[1]).toFixed(2)} mm`;
  const [a, b, c] = m.points;
  const ab = length(a, b), bc = length(b, c);
  if (ab < 0.001 || bc < 0.001) return 'Ángulo degenerado';
  const dot = a.reduce((sum, v, i) => sum + (v - b[i]) * (c[i] - b[i]), 0);
  return `${(Math.acos(Math.max(-1, Math.min(1, dot / ab / bc))) * 180 / Math.PI).toFixed(1)}°`;
}