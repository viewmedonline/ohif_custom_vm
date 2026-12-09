/** Geometry uses DICOM LPS millimetres. Direction contains the three column axes. */
export type Vec3 = [number, number, number];
export type DentalVolume = {
  dimensions: Vec3;
  spacing: Vec3;
  origin: Vec3;
  direction: [Vec3, Vec3, Vec3];
  scalarData: Float32Array;
  studyUID: string;
  seriesUID: string;
  frameOfReferenceUID: string;
  geometryKey: string;
};
export type DentalSlice = {
  imageId: string;
  position: Vec3;
  orientation: number[];
  pixelSpacing: [number, number];
  rows: number;
  columns: number;
  studyUID: string;
  seriesUID: string;
  frameOfReferenceUID: string;
};
export type ArcSample = { point: Vec3; tangent: Vec3; distance: number };
export type DentalRaster = { width: number; height: number; pixels: Float32Array };
export const add = (a: Vec3, b: Vec3): Vec3 => a.map((v, i) => v + b[i]) as Vec3;
export const sub = (a: Vec3, b: Vec3): Vec3 => a.map((v, i) => v - b[i]) as Vec3;
export const scale = (a: Vec3, s: number): Vec3 => a.map(v => v * s) as Vec3;
export const dot = (a: Vec3, b: Vec3) => a.reduce((s, v, i) => s + v * b[i], 0);
export const cross = (a: Vec3, b: Vec3): Vec3 =>
  [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const length = (a: Vec3, b: Vec3) => Math.hypot(...sub(a, b));
export function normalize(a: Vec3): Vec3 {
  const n = Math.hypot(...a);
  if (!Number.isFinite(n) || n < 1e-8) throw new Error('Vector geométrico degenerado.');
  return scale(a, 1 / n);
}
export function angle(a: Vec3, vertex: Vec3, b: Vec3): number {
  return Math.acos(Math.max(-1, Math.min(1, dot(normalize(sub(a, vertex)), normalize(sub(b, vertex)))))) * 180 / Math.PI;
}
const finite = (v: number[], n: number) => v?.length === n && v.every(Number.isFinite);

/** Rejects tilt/shear, missing/duplicate slices and nonuniform spacing, never repairs silently. */
export function buildGeometry(slices: DentalSlice[]): Omit<DentalVolume, 'scalarData'> & { slices: DentalSlice[] } {
  if (slices.length < 3) throw new Error('Se necesitan al menos tres cortes paralelos.');
  const first = slices[0];
  if (!finite(first.orientation, 6)) throw new Error('Orientación DICOM ausente o inválida.');
  const x = first.orientation.slice(0, 3) as Vec3;
  const y = first.orientation.slice(3, 6) as Vec3;
  if (Math.abs(Math.hypot(...x) - 1) > 1e-4 || Math.abs(Math.hypot(...y) - 1) > 1e-4 || Math.abs(dot(x, y)) > 1e-4) {
    throw new Error('Ejes DICOM no ortonormales.');
  }
  const z = normalize(cross(x, y));
  if (!first.studyUID || !first.seriesUID || !first.frameOfReferenceUID) throw new Error('Faltan identificadores DICOM de geometría.');
  for (const s of slices) {
    if (!finite(s.position, 3) || !finite(s.orientation, 6) || !finite(s.pixelSpacing, 2) ||
        s.pixelSpacing.some(v => v <= 0) || !Number.isInteger(s.rows) || !Number.isInteger(s.columns) ||
        s.rows < 2 || s.columns < 2) throw new Error('Geometría DICOM incompleta.');
    if (s.rows !== first.rows || s.columns !== first.columns ||
        s.studyUID !== first.studyUID || s.seriesUID !== first.seriesUID || s.frameOfReferenceUID !== first.frameOfReferenceUID ||
        s.orientation.some((v, i) => Math.abs(v - first.orientation[i]) > 1e-4) ||
        s.pixelSpacing.some((v, i) => Math.abs(v - first.pixelSpacing[i]) > 1e-5)) {
      throw new Error('La serie contiene geometrías o referencias incompatibles.');
    }
  }
  const ordered = [...slices].sort((a, b) => dot(a.position, z) - dot(b.position, z));
  const spacingZ = dot(sub(ordered[1].position, ordered[0].position), z);
  if (spacingZ <= 1e-4) throw new Error('Cortes duplicados o sin separación.');
  const tolerance = Math.max(0.001, spacingZ * 0.01);
  ordered.forEach((s, i) => {
    const expected = add(ordered[0].position, scale(z, spacingZ * i));
    if (length(s.position, expected) > tolerance) throw new Error('Cortes ausentes, inclinados o espaciado irregular: serie no compatible.');
  });
  const geometry = {
    dimensions: [first.columns, first.rows, slices.length] as Vec3,
    spacing: [first.pixelSpacing[1], first.pixelSpacing[0], spacingZ] as Vec3,
    origin: ordered[0].position,
    direction: [x, y, z] as [Vec3, Vec3, Vec3],
    studyUID: first.studyUID,
    seriesUID: first.seriesUID,
    frameOfReferenceUID: first.frameOfReferenceUID,
  };
  return { ...geometry, geometryKey: JSON.stringify(geometry), slices: ordered };
}
export function indexToWorld(v: DentalVolume, p: Vec3): Vec3 {
  return v.direction.reduce((result, axis, i) => add(result, scale(axis, p[i] * v.spacing[i])), [...v.origin] as Vec3);
}
export function worldToIndex(v: DentalVolume, p: Vec3): Vec3 {
  const d = sub(p, v.origin);
  return v.direction.map((axis, i) => dot(d, axis) / v.spacing[i]) as Vec3;
}
/** NaN marks outside volume, not a fabricated intensity. */
export function sampleTrilinear(v: DentalVolume, world: Vec3): number {
  const p = worldToIndex(v, world);
  if (p.some((n, i) => !Number.isFinite(n) || n < -1e-6 || n > v.dimensions[i] - 1 + 1e-6)) return NaN;
  const q = p.map((n, i) => Math.max(0, Math.min(v.dimensions[i] - 1, n)));
  const lo = q.map(Math.floor), hi = lo.map((n, i) => Math.min(n + 1, v.dimensions[i] - 1));
  const f = q.map((n, i) => n - lo[i]);
  let value = 0;
  for (let z = 0; z < 2; z++) for (let y = 0; y < 2; y++) for (let x = 0; x < 2; x++) {
    const ix = x ? hi[0] : lo[0], iy = y ? hi[1] : lo[1], iz = z ? hi[2] : lo[2];
    value += v.scalarData[ix + v.dimensions[0] * (iy + v.dimensions[1] * iz)] *
      (x ? f[0] : 1 - f[0]) * (y ? f[1] : 1 - f[1]) * (z ? f[2] : 1 - f[2]);
  }
  return value;
}
/** Piecewise-linear centreline, explicitly no undocumented spline overshoot. */
export function resampleArc(points: Vec3[], stepMm = 0.5): ArcSample[] {
  if (points.length < 2 || points.length > 2048 || !Number.isFinite(stepMm) || stepMm <= 0 ||
      points.some(p => !finite(p, 3))) throw new Error('Arco o separación inválidos.');
  const lengths = points.slice(1).map((p, i) => length(points[i], p));
  if (lengths.some(d => d < 0.01)) throw new Error('El arco tiene puntos coincidentes.');
  const total = lengths.reduce((a, b) => a + b, 0);
  if (total / stepMm > 4096) throw new Error('Demasiadas muestras en el arco.');
  const cumulative = [0];
  lengths.forEach(d => cumulative.push(cumulative[cumulative.length - 1] + d));
  const count = Math.ceil(total / stepMm);
  return Array.from({ length: count + 1 }, (_, n) => {
    const distance = Math.min(n * stepMm, total);
    let i = 0;
    while (i < lengths.length - 1 && cumulative[i + 1] < distance) i++;
    const tangent = normalize(sub(points[i + 1], points[i]));
    return { point: add(points[i], scale(tangent, distance - cumulative[i])), tangent, distance };
  });
}
export function transversePoint(sample: ArcSample, up: Vec3, horizontalMm: number, verticalMm: number): Vec3 {
  const horizontal = normalize(cross(sample.tangent, normalize(up)));
  return add(add(sample.point, scale(horizontal, horizontalMm)), scale(normalize(up), verticalMm));
}
export type RasterOptions = {
  width: number; height: number; pixelSpacing: number; thicknessMm?: number; signal?: AbortSignal;
  onProgress?: (fraction: number) => void;
};
function validateRaster(o: RasterOptions) {
  if (![o.width, o.height].every(n => Number.isInteger(n) && n > 0 && n <= 4096) ||
      o.width * o.height > 4e6 || !Number.isFinite(o.pixelSpacing) || o.pixelSpacing <= 0 ||
      !Number.isFinite(o.thicknessMm ?? 0) || (o.thicknessMm ?? 0) < 0 || (o.thicknessMm ?? 0) > 50) {
    throw new Error('Dimensiones o grosor de reconstrucción fuera de límites.');
  }
}
export async function renderRaster(o: RasterOptions, sample: (x: number, y: number) => number): Promise<DentalRaster> {
  validateRaster(o);
  const pixels = new Float32Array(o.width * o.height);
  for (let y = 0; y < o.height; y++) {
    if (o.signal?.aborted) throw new DOMException('Reconstrucción cancelada', 'AbortError');
    for (let x = 0; x < o.width; x++) pixels[y * o.width + x] = sample(x, y);
    if (y % 8 === 0) { o.onProgress?.(y / o.height); await new Promise(r => setTimeout(r, 0)); }
  }
  o.onProgress?.(1);
  return { width: o.width, height: o.height, pixels };
}
function slab(v: DentalVolume, point: Vec3, normal: Vec3, thickness = 0) {
  const n = Math.max(1, Math.min(101, Math.ceil(thickness / Math.min(...v.spacing)) + 1));
  let total = 0, valid = 0;
  for (let i = 0; i < n; i++) {
    const s = sampleTrilinear(v, add(point, scale(normal, n === 1 ? 0 : thickness * (i / (n - 1) - 0.5))));
    if (Number.isFinite(s)) { total += s; valid++; }
  }
  return valid ? total / valid : NaN;
}
/** Columns follow arc samples; rows cover the acquisition z direction, top to bottom. */
export async function renderCPR(v: DentalVolume, samples: ArcSample[], o: RasterOptions): Promise<DentalRaster> {
  if (samples.length !== o.width || !samples.length) throw new Error('Ancho CPR incompatible con el arco.');
  const up = v.direction[2];
  return renderRaster(o, (x, y) => {
    const s = samples[x];
    const centreIndex = worldToIndex(v, s.point);
    const point = add(s.point, scale(up, (v.dimensions[2] - 1) * v.spacing[2] - y * o.pixelSpacing - centreIndex[2] * v.spacing[2]));
    return slab(v, point, normalize(cross(s.tangent, up)), o.thicknessMm);
  });
}
export async function renderTransverse(v: DentalVolume, sample: ArcSample, o: RasterOptions): Promise<DentalRaster> {
  return renderRaster(o, (x, y) => slab(v, transversePoint(sample, v.direction[2],
    (x - (o.width - 1) / 2) * o.pixelSpacing, ((o.height - 1) / 2 - y) * o.pixelSpacing),
    sample.tangent, o.thicknessMm));
}
export const distanceMm = length;
export const angleDegrees = angle;