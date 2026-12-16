import type {CadPoint3D} from './vendor/cad/core/types';
/** Pure geometry helpers for mine design properties (no DOM, easy to test). */
export type P = CadPoint3D;
const EPS = 1e-9;
const zOf = (p: P) => p.z ?? 0;

export const horizontalDistance = (a: P, b: P) => Math.hypot(b.x - a.x, b.y - a.y);
export const slopeDistance = (a: P, b: P) => Math.hypot(b.x - a.x, b.y - a.y, zOf(b) - zOf(a));
export const rise = (a: P, b: P) => zOf(b) - zOf(a);

/** Azimuth in degrees, 0–360, measured clockwise from North (+Y). Undefined for vertical/degenerate segments. */
export function azimuth(a: P, b: P): number | undefined {
  const dx = b.x - a.x, dy = b.y - a.y;
  if (Math.hypot(dx, dy) < EPS) return undefined;
  const deg = Math.atan2(dx, dy) * 180 / Math.PI;
  return deg < 0 ? deg + 360 : deg;
}

/** Signed gradient in the direction a → b. Undefined when there is no horizontal run. */
export function gradient(a: P, b: P): {percent: number; degrees: number} | undefined {
  const run = horizontalDistance(a, b);
  if (run < EPS) return undefined;
  const dz = rise(a, b);
  return {percent: dz / run * 100, degrees: Math.atan2(dz, run) * 180 / Math.PI};
}

export interface SegmentInfo { index: number; start: P; end: P; horizontal: number; length3d: number; rise: number; azimuth?: number; slope?: {percent: number; degrees: number} }
export function segmentCount(points: P[], closed: boolean) { return points.length < 2 ? 0 : points.length - 1 + (closed && points.length > 2 ? 1 : 0); }
export function segmentInfo(points: P[], index: number, closed: boolean): SegmentInfo | undefined {
  if (index < 0 || index >= segmentCount(points, closed)) return undefined;
  const start = points[index], end = points[(index + 1) % points.length];
  return {index, start, end, horizontal: horizontalDistance(start, end), length3d: slopeDistance(start, end), rise: rise(start, end), azimuth: azimuth(start, end), slope: gradient(start, end)};
}

export interface PolylineSummary { vertices: number; closed: boolean; length2d: number; length3d: number; zMin: number; zMax: number; rise: number; averageSlope?: {percent: number; degrees: number}; start: P; end: P; area?: number; perimeter?: number }
export function polylineSummary(points: P[], closed: boolean): PolylineSummary | undefined {
  if (!points.length) return undefined;
  let length2d = 0, length3d = 0;
  for (let i = 0; i < segmentCount(points, closed); i++) { const a = points[i], b = points[(i + 1) % points.length]; length2d += horizontalDistance(a, b); length3d += slopeDistance(a, b); }
  let zMin=Infinity,zMax=-Infinity;
  for(const p of points){const z=zOf(p);zMin=Math.min(zMin,z);zMax=Math.max(zMax,z);}
  const start = points[0], end = closed ? points[0] : points[points.length - 1];
  const dz = closed ? 0 : rise(start, end);
  const result: PolylineSummary = {vertices: points.length, closed, length2d, length3d, zMin, zMax, rise: dz, start, end: points[points.length - 1]};
  if (!closed && length2d > EPS) result.averageSlope = {percent: dz / length2d * 100, degrees: Math.atan2(dz, length2d) * 180 / Math.PI};
  if (closed && points.length > 2) { result.area = planArea(points); result.perimeter = length2d; }
  return result;
}

/** Shoelace area in plan (XY), translated to the first vertex to keep precision at UTM coordinates. */
export function planArea(points: P[]) {
  const o = points[0]; let sum = 0;
  for (let i = 0; i < points.length; i++) { const a = points[i], b = points[(i + 1) % points.length]; sum += (a.x - o.x) * (b.y - o.y) - (b.x - o.x) * (a.y - o.y); }
  return Math.abs(sum) / 2;
}

export interface VertexInfo { index: number; point: P; chainage2d: number; chainage3d: number; previous?: SegmentInfo; next?: SegmentInfo }
export function vertexInfo(points: P[], index: number, closed: boolean): VertexInfo | undefined {
  if (index < 0 || index >= points.length) return undefined;
  let chainage2d = 0, chainage3d = 0;
  for (let i = 0; i < index; i++) { chainage2d += horizontalDistance(points[i], points[i + 1]); chainage3d += slopeDistance(points[i], points[i + 1]); }
  const count = segmentCount(points, closed);
  const previousIndex = index > 0 ? index - 1 : closed && count > 2 ? count - 1 : -1;
  return {index, point: points[index], chainage2d, chainage3d, previous: previousIndex >= 0 ? segmentInfo(points, previousIndex, closed) : undefined, next: index < count ? segmentInfo(points, index, closed) : undefined};
}

export interface SurfaceSummary { triangles: number; vertices: number; planArea: number; area3d: number; min: P; max: P }
export function surfaceSummary(points: P[], triangles: number[]): SurfaceSummary {
  const used = new Set<number>(); let plan = 0, area = 0;
  const min = {x: Infinity, y: Infinity, z: Infinity}, max = {x: -Infinity, y: -Infinity, z: -Infinity};
  for (let i = 0; i + 2 < triangles.length; i += 3) {
    const [a, b, c] = [triangles[i], triangles[i + 1], triangles[i + 2]].map(j => { used.add(j); return points[j]; });
    const u = [b.x - a.x, b.y - a.y, zOf(b) - zOf(a)], v = [c.x - a.x, c.y - a.y, zOf(c) - zOf(a)];
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    area += Math.hypot(n[0], n[1], n[2]) / 2; plan += Math.abs(n[2]) / 2;
  }
  for (const j of used) { const p = points[j]; for (const k of ['x', 'y', 'z'] as const) { const value = k === 'z' ? zOf(p) : p[k]; min[k] = Math.min(min[k], value); max[k] = Math.max(max[k], value); } }
  return {triangles: Math.floor(triangles.length / 3), vertices: used.size, planArea: plan, area3d: area, min, max};
}

/** Distance, rise, azimuth and slope between two picked points (a → b). */
export function pairInfo(a: P, b: P) { return {horizontal: horizontalDistance(a, b), length3d: slopeDistance(a, b), rise: rise(a, b), azimuth: azimuth(a, b), slope: gradient(a, b)}; }

const number = (digits: number, grouping = true) => new Intl.NumberFormat('es-PE', {minimumFractionDigits: digits, maximumFractionDigits: digits, useGrouping: grouping});
const lengthFormat = number(3), coordinateFormat = number(3, false), angleFormat = number(2);
/** Lengths, areas and volumes: 3 decimals with thousands separator. */
export const formatLength = (n: number) => lengthFormat.format(n);
/** Survey coordinates: 3 decimals, no grouping so they copy cleanly into other software. */
export const formatCoordinate = (n: number) => coordinateFormat.format(n);
export const formatAngle = (n: number) => angleFormat.format(n);
export const formatSlope = (s?: {percent: number; degrees: number}) => s ? `${angleFormat.format(s.percent)} % · ${angleFormat.format(s.degrees)}°` : '—';
export const formatAzimuth = (n?: number) => n === undefined ? '—' : `${angleFormat.format(n)}°`;
export const coordinateText = (p: P) => `${formatCoordinate(p.x)}\t${formatCoordinate(p.y)}\t${formatCoordinate(zOf(p))}`;
