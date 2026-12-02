import type { CadBounds, CadPoint2D, CadPoint3D } from './types.js';

export function emptyBounds(): CadBounds {
  return { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
}

export function boundsValid(bounds: CadBounds): boolean {
  return Number.isFinite(bounds.minX) && Number.isFinite(bounds.minY) && Number.isFinite(bounds.maxX) && Number.isFinite(bounds.maxY)
    && bounds.maxX >= bounds.minX && bounds.maxY >= bounds.minY;
}

export function includePoint(bounds: CadBounds, point: CadPoint2D | CadPoint3D): void {
  if (!isFinitePoint(point)) return;
  bounds.minX = Math.min(bounds.minX, point.x);
  bounds.minY = Math.min(bounds.minY, point.y);
  bounds.maxX = Math.max(bounds.maxX, point.x);
  bounds.maxY = Math.max(bounds.maxY, point.y);
}

export function includeCircle(bounds: CadBounds, center: CadPoint2D, radius: number): void {
  if (!isFinitePoint(center) || !Number.isFinite(radius)) return;
  const r = Math.abs(radius);
  includePoint(bounds, { x: center.x - r, y: center.y - r });
  includePoint(bounds, { x: center.x + r, y: center.y + r });
}

export function mergeBounds(target: CadBounds, source: CadBounds): void {
  if (!boundsValid(source)) return;
  includePoint(target, { x: source.minX, y: source.minY });
  includePoint(target, { x: source.maxX, y: source.maxY });
}

export function paddedBounds(bounds: CadBounds, ratio = 0.02, minimum = 1e-6): CadBounds {
  if (!boundsValid(bounds)) return { minX: -10, minY: -10, maxX: 10, maxY: 10 };
  const padX = Math.max((bounds.maxX - bounds.minX) * ratio, minimum);
  const padY = Math.max((bounds.maxY - bounds.minY) * ratio, minimum);
  return { minX: bounds.minX - padX, minY: bounds.minY - padY, maxX: bounds.maxX + padX, maxY: bounds.maxY + padY };
}

export function isFinitePoint(p: unknown): p is CadPoint3D {
  return !!p && typeof p === 'object'
    && Number.isFinite((p as CadPoint2D).x)
    && Number.isFinite((p as CadPoint2D).y);
}

export function xy(p: CadPoint2D | CadPoint3D): CadPoint2D {
  return { x: p.x, y: p.y };
}

export function normalizeAngleRadians(value: number): number {
  let out = value;
  while (out < 0) out += Math.PI * 2;
  while (out >= Math.PI * 2) out -= Math.PI * 2;
  return out;
}

export function degreesToRadians(value: number): number {
  return value * Math.PI / 180;
}

export function arcPoints(center: CadPoint2D, radius: number, startAngle: number, endAngle: number, ccw = true, segments = 64): CadPoint2D[] {
  if (!isFinitePoint(center) || !Number.isFinite(radius)) return [];
  let start = startAngle;
  let end = endAngle;
  if (!Number.isFinite(start) || !Number.isFinite(end)) return [];

  if (Math.abs(start) > Math.PI * 2 + 1e-6 || Math.abs(end) > Math.PI * 2 + 1e-6) {
    start = degreesToRadians(start);
    end = degreesToRadians(end);
  }

  if (ccw && end < start) end += Math.PI * 2;
  if (!ccw && start < end) start += Math.PI * 2;
  const sweep = end - start;
  const count = Math.max(8, Math.min(256, Math.ceil(Math.abs(sweep) / (Math.PI * 2) * segments)));
  const pts: CadPoint2D[] = [];
  for (let i = 0; i <= count; i++) {
    const t = start + sweep * (i / count);
    pts.push({ x: center.x + Math.cos(t) * radius, y: center.y + Math.sin(t) * radius });
  }
  return pts;
}

export function ellipsePoints(center: CadPoint2D, majorAxisEndPoint: CadPoint2D, ratio = 1, startAngle = 0, endAngle = Math.PI * 2, segments = 96): CadPoint2D[] {
  if (!isFinitePoint(center) || !isFinitePoint(majorAxisEndPoint)) return [];
  const major = Math.hypot(majorAxisEndPoint.x, majorAxisEndPoint.y);
  if (!Number.isFinite(major) || major <= 0) return [];
  const minor = major * (Number.isFinite(ratio) && ratio > 0 ? ratio : 1);
  const rotation = Math.atan2(majorAxisEndPoint.y, majorAxisEndPoint.x);
  let start = Number.isFinite(startAngle) ? startAngle : 0;
  let end = Number.isFinite(endAngle) ? endAngle : Math.PI * 2;
  if (Math.abs(start) > Math.PI * 2 + 1e-6 || Math.abs(end) > Math.PI * 2 + 1e-6) {
    start = degreesToRadians(start);
    end = degreesToRadians(end);
  }
  if (end < start) end += Math.PI * 2;
  const count = Math.max(12, Math.min(256, Math.ceil(Math.abs(end - start) / (Math.PI * 2) * segments)));
  const pts: CadPoint2D[] = [];
  const cosR = Math.cos(rotation);
  const sinR = Math.sin(rotation);
  for (let i = 0; i <= count; i++) {
    const t = start + (end - start) * (i / count);
    const x = Math.cos(t) * major;
    const y = Math.sin(t) * minor;
    pts.push({ x: center.x + x * cosR - y * sinR, y: center.y + x * sinR + y * cosR });
  }
  return pts;
}

/** DXF bulge = tan(signed sweep / 4), including arcs greater than 180°. */
export function bulgeArc(p1: CadPoint2D, p2: CadPoint2D, bulge = 0) {
  const dx = p2.x - p1.x, dy = p2.y - p1.y, chord = Math.hypot(dx, dy);
  if (!Number.isFinite(bulge) || bulge === 0 || !Number.isFinite(chord) || chord === 0) return undefined;
  const sweep = 4 * Math.atan(bulge), offset = chord / 4 * (1 / bulge - bulge);
  const radius = chord / 4 * (Math.abs(bulge) + 1 / Math.abs(bulge));
  if (!Number.isFinite(radius) || !Number.isFinite(offset)) return undefined;
  const ux = dx / chord, uy = dy / chord;
  const center = { x: p1.x + dx / 2 - uy * offset, y: p1.y + dy / 2 + ux * offset };
  const startAngle = Math.atan2(-uy * chord / 2 - ux * offset, -ux * chord / 2 + uy * offset);
  const point = (t: number): CadPoint2D => {
    if (t === 0) return xy(p1);
    if (t === 1) return xy(p2);
    const a = sweep * t, oneMinusCos = 2 * Math.sin(a / 2) ** 2;
    // Work relative to the first vertex. Avoid subtracting large circle-centre
    // coordinates for shallow arcs in mine coordinate systems.
    const x = chord / 2 * oneMinusCos + offset * Math.sin(a);
    const y = offset * oneMinusCos - chord / 2 * Math.sin(a);
    return { x: p1.x + ux * x - uy * y, y: p1.y + uy * x + ux * y };
  };
  return { center, radius, sweep, startAngle, length: radius * Math.abs(sweep), point };
}

/** Exact endpoints plus any cardinal extrema lying on the authored arc. */
export function bulgeExtrema(p1: CadPoint2D, p2: CadPoint2D, bulge = 0): CadPoint2D[] {
  const arc = bulgeArc(p1, p2, bulge), out = [xy(p1), xy(p2)];
  if (!arc) return out;
  const turn = Math.PI * 2, sweep = Math.abs(arc.sweep);
  for (let i = 0; i < 4; i++) {
    const angle = i * Math.PI / 2;
    const delta = ((arc.sweep > 0 ? angle - arc.startAngle : arc.startAngle - angle) % turn + turn) % turn;
    if (delta <= sweep) out.push(arc.point(delta / sweep));
  }
  return out;
}

/** Display-only density. Original vertices and bulges are never resampled. */
export function curveSegmentsForPixels(radius: number, scale: number, tolerance = 0.25): number {
  const pixels = Math.abs(radius * scale);
  if (!Number.isFinite(pixels)) return 4096;
  if (pixels <= tolerance) return 32;
  const step = 4 * Math.asin(Math.sqrt(Math.min(1, tolerance / (2 * pixels))));
  return Math.max(32, Math.min(4096, Math.ceil(2 * Math.PI / step)));
}

export function bulgeToPolylinePoints(p1: CadPoint2D, p2: CadPoint2D, bulge = 0, segments = 256): CadPoint2D[] {
  const arc = bulgeArc(p1, p2, bulge);
  if (!arc) return [xy(p1), xy(p2)];
  const count = Math.max(2, Math.min(4096, Math.ceil(Math.abs(arc.sweep) / (2 * Math.PI) * segments)));
  return Array.from({length: count + 1}, (_, i) => arc.point(i / count));
}

export function stripMTextFormatting(text: string): string {
  let out='';
  for(let i=0;i<text.length;i++){
    const c=text[i];if(c==='{'||c==='}')continue;
    if(c!=='\\'){out+=c;continue;}
    const cmd=text[++i];if(cmd===undefined){out+='\\';break;}
    if(cmd==='\\'||cmd==='{'||cmd==='}'){out+=cmd;continue;}
    if(cmd==='P'){out+='\n';continue;}if(cmd==='~'){out+=' ';continue;}
    if('LlOoKk'.includes(cmd))continue;
    if(cmd==='U'&&text[i+1]==='+'){const hex=text.slice(i+2,i+6);if(/^[0-9a-f]{4}$/i.test(hex)){out+=String.fromCharCode(parseInt(hex,16));i+=5;continue;}}
    if('ACcFfHQTWSp'.includes(cmd)){const end=text.indexOf(';',i+1);if(end>=0){if(cmd==='S')out+=text.slice(i+1,end).replace(/[\^#]/g,'/');i=end;continue;}}
    out+='\\'+cmd;
  }
  return out.replace(/\t/g,'    ').trim();
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

