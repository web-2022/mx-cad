import {measurementNumber,displayUnit,inputToSource,measurementFactor} from './measurement-units';
const formatLength=(n:number,power=1)=>measurementNumber(n,power);
const formatCoordinate=(n:number)=>measurementNumber(n,1,false);
const coordinateText=(p:{x:number;y:number;z?:number})=>[p.x,p.y,p.z??0].map(formatCoordinate).join('\t');
import type {Pick, Point, Shape} from './geometry';
import {formatAngle, formatAzimuth, formatSlope, pairInfo, polylineSummary, segmentCount, segmentInfo, surfaceSummary, vertexInfo} from './mining-metrics.ts';

/** Everything the panel needs from the CAD tools, so the renderer stays free of viewer internals. */
export interface PanelContext {
  unit: string;
  activeLayer: string;
  authored(pick: Pick): Shape;
  layers(): string[];
  colorEditor(shapes: Shape[]): HTMLElement | undefined;
  selectWhole(pick: Pick): void;
  setLayer(shapes: Shape[], layer: string): void;
  moveVertex(shape: Shape, index: number, point: Point): void;
}

const ANCHOR_TYPES = ['TEXT', 'MTEXT', 'ATTRIB', 'ATTDEF', 'INSERT', 'DIMENSION'];
const MAX_VERTEX_ROWS = 500;
const typeName = (s: Shape) => s.surface ? `${s.type} · superficie` : s.type;
const isSession = (s: Shape) => s.origin === 'Sesión';

function element<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string) {
  const node = document.createElement(tag); if (className) node.className = className; if (text !== undefined) node.textContent = text; return node;
}
function group(host: HTMLElement, title: string, open = true) {
  const details = element('details', 'prop-group'); details.open = open;
  details.append(element('summary', undefined, title));
  const dl = element('dl'); details.append(dl); host.append(details);
  return {details, dl};
}
function row(dl: HTMLElement, label: string, value: string | Node) {
  const line = element('div'), dt = element('dt', undefined, label), dd = element('dd');
  if (typeof value === 'string') dd.textContent = value; else dd.append(value);
  line.append(dt, dd); dl.append(line); return dd;
}
function copyButton(label: string, text: () => string) {
  const button = element('button', 'prop-copy', label); button.type = 'button';
  button.onclick = async () => {
    const value = text();
    try { await navigator.clipboard.writeText(value); }
    catch { const area = element('textarea'); area.value = value; document.body.append(area); area.select(); document.execCommand('copy'); area.remove(); }
    button.textContent = 'Copiado ✓'; setTimeout(() => { button.textContent = label; }, 1200);
  };
  return button;
}
function coordinateRows(dl: HTMLElement, p: Point, prefix = '') {
  row(dl, `${prefix}Este (X)`, formatCoordinate(p.x));
  row(dl, `${prefix}Norte (Y)`, formatCoordinate(p.y));
  row(dl, `${prefix}Cota (Z)`, formatCoordinate(p.z ?? 0));
}
const pointLine = (p: Point) => `${formatCoordinate(p.x)} / ${formatCoordinate(p.y)} / ${formatCoordinate(p.z ?? 0)}`;

/** Point represented by a pick, when the pick is a single location (point entity or vertex). */
export function pickPoint(pick: Pick, authored: Shape): Point | undefined {
  if (pick.kind === 'vertex') return pick.shape.surface && pick.world ? pick.shape.surface.points[pick.index!] : authored.nodes[pick.index!];
  if (pick.kind === 'entity' && authored.points.length === 1 && !authored.surface) return authored.points[0];
}
/** Vertices that define the entity (no arc densification) and whether picks can address them one by one. */
export function editableVertices(s: Shape) { return s.points.length > 1 && !s.approximate && !s.surface && !ANCHOR_TYPES.includes(s.type); }

function general(host: HTMLElement, shapes: Shape[], ctx: PanelContext) {
  const {dl} = group(host, 'General');
  const types = new Set(shapes.map(typeName));
  if (shapes.length > 1) row(dl, 'Tipo', types.size === 1 ? [...types][0] : 'Varios');
  const identifiers=new Set(shapes.map(s=>String(s.entity?.handle??s.entity?.id??s.id)));
  row(dl,'Identificador',identifiers.size===1?[...identifiers][0]:'Varios');
  const layers = new Set(shapes.map(s => s.layer));
  if (shapes.every(isSession)) {
    const select = element('select'); select.setAttribute('aria-label', 'Layer de la selección');
    const names = [...new Set([...ctx.layers(), ...layers])];
    if (layers.size > 1) select.append(Object.assign(element('option', undefined, 'Varios'), {value: '', disabled: true}));
    for (const name of names) select.append(Object.assign(element('option', undefined, name), {value: name}));
    select.value = layers.size === 1 ? [...layers][0] : '';
    select.onchange = () => { if (select.value) ctx.setLayer(shapes, select.value); };
    row(dl, 'Layer', select);
  } else row(dl, 'Layer', layers.size === 1 ? [...layers][0] : 'Varios');
  const editor = ctx.colorEditor(shapes);
  if (editor) row(dl, 'Color', editor);
  const origins = new Set(shapes.map(s => s.origin));
  row(dl, 'Origen', origins.size === 1 ? [...origins][0] : 'Varios');
  if (shapes.some(s => s.approximate)) host.append(element('p', 'small-note', 'Arcos y círculos se miden con segmentos aproximados.'));
}

function vertexList(host: HTMLElement, vertices: Point[], open: boolean) {
  const {details} = group(host, `Vértices (${vertices.length.toLocaleString('es-PE')}) · Este / Norte / Cota`, open);
  const list = element('div', 'vertex-list');
  for (const [i, p] of vertices.slice(0, MAX_VERTEX_ROWS).entries()) list.append(element('div', undefined, `${i + 1}   ${pointLine(p)}`));
  if (vertices.length > MAX_VERTEX_ROWS) list.append(element('div', undefined, `… ${vertices.length - MAX_VERTEX_ROWS} vértices más (usa Copiar)`));
  details.append(list, copyButton('Copiar vértices', () => vertices.map(coordinateText).join('\n')));
}

function entity(host: HTMLElement, pick: Pick, ctx: PanelContext) {
  const s = ctx.authored(pick), u = ctx.unit;
  if (s.surface) {
    const m = surfaceSummary(s.surface.points, s.surface.triangles);
    const {dl} = group(host, 'Medidas');
    row(dl, 'Triángulos', m.triangles.toLocaleString('es-PE'));
    row(dl, 'Vértices', m.vertices.toLocaleString('es-PE'));
    row(dl, 'Área en planta', `${formatLength(m.planArea,2)} ${u}²`);
    row(dl, 'Área superficial 3D', `${formatLength(m.area3d,2)} ${u}²`);
    const g = group(host, 'Geometría · extensión');
    row(g.dl, 'Este mín / máx', `${formatCoordinate(m.min.x)} / ${formatCoordinate(m.max.x)}`);
    row(g.dl, 'Norte mín / máx', `${formatCoordinate(m.min.y)} / ${formatCoordinate(m.max.y)}`);
    row(g.dl, 'Cota mín / máx', `${formatCoordinate(m.min.z ?? 0)} / ${formatCoordinate(m.max.z ?? 0)}`);
    host.append(element('p', 'small-note', 'El volumen del conjunto cerrado aparece en Representación 3D.'));
    return;
  }
  if (s.points.length === 1) {
    const {dl, details} = group(host, ANCHOR_TYPES.includes(s.type) ? 'Punto de inserción' : 'Coordenadas');
    coordinateRows(dl, s.points[0]); details.append(copyButton('Copiar coordenadas', () => coordinateText(s.points[0])));
    return;
  }
  const m = polylineSummary(s.points, s.closed)!;
  const {dl} = group(host, 'Medidas');
  row(dl, 'Estado', s.closed ? 'Cerrada' : 'Abierta');
  row(dl, 'Vértices', s.nodes.length.toLocaleString('es-PE'));
  row(dl, 'Longitud 2D (horizontal)', `${formatLength(m.length2d)} ${u}`);
  row(dl, 'Longitud 3D (real)', `${formatLength(m.length3d)} ${u}`);
  if (segmentCount(s.points, s.closed) === 1) {
    const seg = segmentInfo(s.points, 0, false)!;
    row(dl, 'Azimut', formatAzimuth(seg.azimuth));
  }
  row(dl, 'Cota mín / máx', `${formatCoordinate(m.zMin)} / ${formatCoordinate(m.zMax)}`);
  if (!s.closed) { row(dl, 'Desnivel (inicio → fin)', `${formatLength(m.rise)} ${u}`); row(dl, 'Pendiente promedio', formatSlope(m.averageSlope)); }
  else row(dl, 'Desnivel (máx − mín)', `${formatLength(m.zMax - m.zMin)} ${u}`);
  if (m.area !== undefined) { row(dl, 'Área XY (en planta)', `${formatLength(m.area,2)} ${u}²`); row(dl, 'Perímetro 2D', `${formatLength(m.perimeter!)} ${u}`); }
  const g = group(host, 'Geometría');
  row(g.dl, 'Inicio', pointLine(s.nodes[0]));
  if (!s.closed) row(g.dl, 'Fin', pointLine(s.nodes.at(-1)!));
  vertexList(host, s.nodes, s.nodes.length <= 12);
}

function whole(host: HTMLElement, pick: Pick, ctx: PanelContext, label: string) {
  const s = ctx.authored(pick), m = polylineSummary(s.points, s.closed)!, u = ctx.unit;
  const {dl, details} = group(host, label, false);
  row(dl, 'Longitud 2D', `${formatLength(m.length2d)} ${u}`); row(dl, 'Longitud 3D', `${formatLength(m.length3d)} ${u}`); row(dl, 'Vértices', String(s.nodes.length));
  const button = element('button', 'prop-copy', 'Seleccionar entidad completa'); button.type = 'button'; button.onclick = () => ctx.selectWhole(pick); details.append(button);
}

function segment(host: HTMLElement, pick: Pick, ctx: PanelContext) {
  const s = ctx.authored(pick), u = ctx.unit, info = segmentInfo(s.nodes, pick.index!, s.closed);
  if (!info) return entity(host, {...pick, kind: 'entity'}, ctx);
  const {dl} = group(host, 'Medidas del segmento');
  row(dl, 'Longitud horizontal', `${formatLength(info.horizontal)} ${u}`);
  row(dl, 'Longitud inclinada', `${formatLength(info.length3d)} ${u}`);
  row(dl, 'Desnivel', `${formatLength(info.rise)} ${u}`);
  row(dl, 'Azimut', formatAzimuth(info.azimuth));
  row(dl, 'Pendiente', formatSlope(info.slope));
  const g = group(host, 'Geometría');
  row(g.dl, `Inicio (v${info.index + 1})`, pointLine(info.start));
  row(g.dl, `Fin (v${(info.index + 1) % s.nodes.length + 1})`, pointLine(info.end));
  g.details.append(copyButton('Copiar extremos', () => [info.start, info.end].map(coordinateText).join('\n')));
  whole(host, pick, ctx, 'Entidad completa');
}

function vertex(host: HTMLElement, pick: Pick, ctx: PanelContext) {
  const s = ctx.authored(pick), u = ctx.unit, p = pickPoint(pick, s);
  if (!p) return;
  const {dl, details} = group(host, 'Coordenadas');
  if (isSession(pick.shape) && !pick.shape.surface) {
    for (const [label, key] of [['Este (X)', 'x'], ['Norte (Y)', 'y'], ['Cota (Z)', 'z']] as const) {
      const input = element('input'); input.type = 'number'; input.step = 'any'; input.value = String((p[key]??0)*(measurementFactor()??1)); input.setAttribute('aria-label', label);
      input.onchange = () => { const value = Number(input.value); if (Number.isFinite(value)) ctx.moveVertex(pick.shape, pick.index!, {...p, [key]: inputToSource(value)}); };
      row(dl, label, input);
    }
  } else coordinateRows(dl, p);
  details.append(copyButton('Copiar coordenadas', () => coordinateText(p)));
  if (s.surface) return;
  const info = vertexInfo(s.nodes, pick.index!, s.closed);
  if (!info) return;
  const m = group(host, 'Medidas');
  row(m.dl, 'Distancia acumulada 2D', `${formatLength(info.chainage2d)} ${u}`);
  row(m.dl, 'Distancia acumulada 3D', `${formatLength(info.chainage3d)} ${u}`);
  row(m.dl, 'Pendiente segmento anterior', info.previous ? formatSlope(info.previous.slope) : '—');
  row(m.dl, 'Pendiente segmento siguiente', info.next ? formatSlope(info.next.slope) : '—');
  whole(host, pick, ctx, 'Entidad completa');
}

function multiple(host: HTMLElement, picks: Pick[], ctx: PanelContext) {
  const u = ctx.unit, counts = new Map<string, number>();
  const kind = {entity: 'entidad', segment: 'segmento', vertex: 'vértice'} as const;
  for (const p of picks) { const key = `${p.shape.type} (${kind[p.kind]})`; counts.set(key, (counts.get(key) ?? 0) + 1); }
  general(host, [...new Set(picks.map(p => p.shape))], ctx);
  const {dl} = group(host, 'Medidas');
  for (const [key, n] of counts) row(dl, key, String(n));
  let l2 = 0, l3 = 0, lines = 0;
  for (const p of picks) {
    const s = ctx.authored(p);
    if (p.kind === 'segment') { const info = segmentInfo(s.nodes, p.index!, s.closed); if (info) { l2 += info.horizontal; l3 += info.length3d; lines++; } }
    else if (p.kind === 'entity' && s.points.length > 1 && !s.surface) { const m = polylineSummary(s.points, s.closed)!; l2 += m.length2d; l3 += m.length3d; lines++; }
  }
  if (lines) { row(dl, 'Suma longitud 2D', `${formatLength(l2)} ${u}`); row(dl, 'Suma longitud 3D', `${formatLength(l3)} ${u}`); }
  const points = picks.map(p => pickPoint(p, ctx.authored(p)));
  if (picks.length === 2 && points.every(Boolean)) {
    const [a, b] = points as Point[], r = pairInfo(a, b);
    const g = group(host, 'Entre los 2 puntos (1 → 2)');
    row(g.dl, 'Distancia horizontal', `${formatLength(r.horizontal)} ${u}`);
    row(g.dl, 'Distancia inclinada', `${formatLength(r.length3d)} ${u}`);
    row(g.dl, 'Desnivel', `${formatLength(r.rise)} ${u}`);
    row(g.dl, 'Azimut', formatAzimuth(r.azimuth));
    row(g.dl, 'Pendiente', formatSlope(r.slope));
  }
}

const pickTitle = (pick: Pick, s: Shape) => {
  if (pick.kind === 'segment') return `${typeName(s)} · Segmento ${pick.index! + 1} de ${segmentCount(s.nodes, s.closed)}`;
  if (pick.kind === 'vertex') return `${typeName(s)} · Vértice ${pick.index! + 1}`;
  return typeName(s);
};

export function renderSelection(host: HTMLElement, picks: Pick[], ctx: PanelContext) {
  ctx={...ctx,unit:displayUnit()};
  host.replaceChildren();
  if (!picks.length) {
    host.append(element('p', 'small-note', `Sin selección · Layer activo: ${ctx.activeLayer || '—'}`));
    host.append(element('p', 'small-note', 'Clic: seleccionar entidad. Los vértices requieren activar Editar vértices en General. Mayús + clic suma a la selección. Esc limpia.'));
    return;
  }
  if (picks.length > 1) { host.append(element('h3', 'prop-title', `${picks.length} elementos seleccionados`)); multiple(host, picks, ctx); return; }
  const [pick] = picks;
  host.append(element('h3', 'prop-title', pickTitle(pick, ctx.authored(pick))));
  general(host, [pick.shape], ctx);
  if (pick.kind === 'segment') segment(host, pick, ctx);
  else if (pick.kind === 'vertex') vertex(host, pick, ctx);
  else entity(host, pick, ctx);
  if (isSession(pick.shape)) host.append(element('p', 'small-note', 'Trazo temporal. Descarga DXF para conservarlo; no modifica el plano original.'));
}

/** Short label for the hover tooltip in the viewer. */
export function hoverLabel(pick: Pick, authored: Shape) {
  if (pick.kind === 'vertex') { const p = pickPoint(pick, authored); return p ? `Vértice ${pick.index! + 1} · ${pointLine(p)}` : 'Vértice'; }
  if (pick.kind === 'segment') { const info = segmentInfo(authored.nodes, pick.index!, authored.closed); return info ? `Segmento ${pick.index! + 1} · ${formatLength(info.horizontal)} · ${formatAngle(info.slope?.percent ?? 0)} %` : 'Segmento'; }
  return `${authored.type} · ${authored.layer}`;
}
