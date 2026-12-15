import {selectionColor} from './selection-style.ts';
import {measurementValue} from './measurement-units';
import {drawingPoint} from './coordinate-space';
import {EntityEdits} from './entity-edits';
import {angle,lineAngle} from './measurements';
import {ShapeIndex} from './shape-index';
import type { CadViewer } from './vendor/cad/index';
import { colorFromAci } from './vendor/cad/index';
import { closest, contains, distance, metrics, segments, shapesFromDocument, validPolygon, type Pick, type Point, type Shape } from './geometry';
import { editableVertices, hoverLabel, renderSelection } from './selection-panel';
import type { CadEntity } from './vendor/cad/index';

type Mode='select'|'pan'|'measure'|'angle'|'angle-lines'|'line'|'polygon';
const instructions:Record<Mode,string>={angle:'Ángulo XY: marca extremo, vértice y extremo. Esc limpia.', 'angle-lines':'Ángulo XY: selecciona dos líneas. Esc limpia.',select:'Clic: seleccionar entidad. General permite activar edición de vértices. Mayús + clic suma o quita. Arrastra a la derecha para contener o a la izquierda para cruzar; Alt quita. Esc limpia.',pan:'Arrastra para desplazar el plano. Usa la rueda para hacer zoom.',measure:'Marca dos puntos para medir. Esc cancela.',line:'Marca el inicio y el final de la línea. Esc cancela.',polygon:'Marca los vértices. Enter o clic en el primer vértice cierra. Esc cancela.'};
const ns='http://www.w3.org/2000/svg';
const samePick=(a?:Pick,b?:Pick)=>!!a&&!!b&&a.shape===b.shape&&a.kind===b.kind&&a.index===b.index;
interface LayerOptions { activeLayer(): string; visible(name: string): boolean; color(name: string): string; layers(): { name: string; color: string; isVisible: boolean }[]; created(name: string): void }
export class CadTools {
  readonly edits=new EntityEdits();
  private worldShapes=new Map<string,Shape>();
  private spatial(){return (document.getElementById('measure-space') as HTMLSelectElement)?.value==='3d';}
  private angleFirst?:Shape; private angleLabels:{p:Point;label:string}[]=[];
  private index=new ShapeIndex([]);
  private edgeCache=new WeakMap<Shape,ReturnType<typeof segments>>();
  private mode:Mode='select'; private snapPoint=false; private snapLine=false;
  private shapes:Shape[]=[]; private drawings:Shape[]=[]; private pending:Point[]=[];
  private deletedDrawings?:Shape[];
  private selected?:Shape; private picks:Pick[]=[]; private hover?:Pick; private cursor?:Point; private snapped?:Point;
  private down?:{x:number;y:number}; private frame=0; private serial=0;
  private svg:SVGSVGElement; private viewport:HTMLElement; private info:HTMLElement;
  constructor(private viewer:CadViewer, private layerOptions: LayerOptions) {
    this.viewport=document.getElementById('viewport')!;
    this.svg=document.createElementNS(ns,'svg');this.svg.classList.add('cad-overlay');this.svg.setAttribute('aria-hidden','true');this.viewport.append(this.svg);
    const dock=document.createElement('nav');dock.className='cad-dock panel';dock.setAttribute('aria-label','Herramientas CAD');
    dock.innerHTML=`<span class="dock-heading">CAD</span>${([['select','↖','Seleccionar'],['pan','✥','Mover'],['measure','↔','Medir'],['angle','∠','Ángulo 3 puntos'],['angle-lines','∡','Ángulo 2 líneas'],['line','╱','Línea'],['polygon','⬠','Polígono']] as const).map(([id,icon,label])=>`<button id="tool-${id}" class="dock-button" aria-pressed="${id==='select'}" title="${label}"><span>${icon}</span>${label}</button>`).join('')}<span class="dock-heading">SNAP</span><button id="snap-point" class="dock-button" aria-pressed="true" title="Ajustar a puntos, vértices y centros"><span>⊡</span>Punto</button><button id="snap-line" class="dock-button" aria-pressed="false" title="Ajustar al punto más cercano de una línea"><span>⊥</span>A línea</button><span class="dock-heading">TRAZOS</span><button id="finish-polygon" class="dock-button" title="Cerrar polígono (Enter)"><span>✓</span>Cerrar</button><button id="undo-drawing" class="dock-button" title="Deshacer vértice o último trazo"><span>↶</span>Deshacer</button><button id="save-drawings" class="dock-button" title="Descargar solo los trazos nuevos de sesión en DXF"><span>↓</span>DXF</button>`;
    document.querySelector('.body')!.append(dock);
    const selection=document.createElement('section');selection.className='selection-properties';
    selection.innerHTML='<div class="property-heading">OBJETO SELECCIONADO</div><div id="selection-info"><p class="small-note">Selecciona una entidad en el visor.</p></div>';
    document.querySelector('.properties .panel-content')!.prepend(selection);this.info=selection.querySelector('#selection-info')!;
    const hint=document.createElement('div');hint.className='cad-command';hint.id='cad-command';hint.setAttribute('role','status');this.viewport.append(hint);
    for(const mode of ['select','pan','measure','angle','angle-lines','line','polygon'] as Mode[])document.getElementById(`tool-${mode}`)!.onclick=()=>this.setMode(mode);
    document.getElementById('snap-point')!.onclick=()=>{this.snapPoint=!this.snapPoint;this.sync();};
    document.getElementById('snap-line')!.onclick=()=>{this.snapLine=!this.snapLine;this.sync();};
    document.getElementById('finish-polygon')!.onclick=()=>this.finish();
    document.getElementById('undo-drawing')!.onclick=()=>{if(this.pending.length)this.pending.pop();else if(this.deletedDrawings){this.drawings=this.deletedDrawings;this.deletedDrawings=undefined;}else{const removed=this.drawings.pop();if(this.picks.some(p=>p.shape===removed))this.setPicks(this.picks.filter(p=>p.shape!==removed));}this.redraw();this.sync();};
    const actions=document.createElement('div');actions.innerHTML='<button id="undo-property" title="Deshacer cambio de color">↶ Color</button><button id="redo-property" title="Rehacer cambio de color">↷ Color</button>';selection.append(actions);const measureSpace=document.createElement('select');measureSpace.id='measure-space';measureSpace.setAttribute('aria-label','Espacio de medición de ángulos');measureSpace.innerHTML='<option value="xy">Ángulos XY</option><option value="3d">Ángulos espaciales (puntos capturados)</option>';selection.append(measureSpace);
    document.getElementById('undo-property')!.onclick=()=>{if(this.edits.undo())this.changed();};document.getElementById('redo-property')!.onclick=()=>{if(this.edits.redo())this.changed();};
    document.getElementById('save-drawings')!.onclick=()=>this.download();
    this.viewport.addEventListener('pointerdown',e=>{if(this.viewport.classList.contains('file-view-hidden')||this.viewport.dataset.projectLocked==='true')return;
      if(this.viewport.dataset.view3d==='true')return;
      if(!(e.target instanceof HTMLCanvasElement))return;
      if(e.button!==0)return;
      this.down={x:e.clientX,y:e.clientY};
      if(e.button===0&&this.mode!=='pan'&&this.mode!=='select'){e.preventDefault();e.stopImmediatePropagation();}
    },true);
    this.viewport.addEventListener('pointerup',e=>{
      if(this.viewport.dataset.view3d==='true')return;
      if(e.button!==0||!this.down||Math.hypot(e.clientX-this.down.x,e.clientY-this.down.y)>4)return;
      if(!(e.target instanceof HTMLCanvasElement))return;
      this.down=undefined;this.click(this.pointer(e));
    },true);
    this.viewport.addEventListener('pointermove',e=>{
      if(this.viewport.dataset.view3d==='true')return;
      if(this.mode==='pan'||this.frame)return;
      if(this.mode==='select'){
        if(!(e.target instanceof HTMLCanvasElement)||e.buttons||this.viewport.dataset.projectLocked==='true'){if(this.hover){this.hover=undefined;this.redraw();}return;}
        const raw=this.pointer(e);
        this.frame=requestAnimationFrame(()=>{this.frame=0;const next=this.pickAt(raw);if(!samePick(next,this.hover)){this.hover=next;this.redraw();}});
        return;
      }
      const raw=this.pointer(e);
      this.frame=requestAnimationFrame(()=>{this.frame=0;this.cursor=this.snap(raw);this.redraw();});
    });
    this.viewport.addEventListener('pointerleave',()=>{this.snapped=undefined;this.cursor=undefined;this.hover=undefined;this.redraw();});
    window.addEventListener('keydown',e=>{
      if(this.viewport.dataset.projectLocked==='true'&&e.key!=='Escape')return;if(e.key==='Escape'){this.escape();return;}
      if(this.viewport.dataset.view3d==='true')return;
      if(e.target instanceof HTMLInputElement||e.target instanceof HTMLTextAreaElement)return;
      if(e.key==='Escape')this.escape();
      if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'){e.preventDefault();if(e.shiftKey?this.edits.redo():this.edits.undo())this.changed();}
      if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='y'){e.preventDefault();if(this.edits.redo())this.changed();}
      if(e.key==='Enter'&&this.mode==='polygon'){e.preventDefault();this.finish();}
      if(e.key==='Backspace'&&this.pending.length){e.preventDefault();this.pending.pop();this.redraw();}
    });
    new ResizeObserver(()=>this.redraw()).observe(this.viewport);
    this.sync();
  }
  escape(){this.down=undefined;if(this.frame){cancelAnimationFrame(this.frame);this.frame=0;}this.pending=[];this.angleFirst=undefined;this.angleLabels=[];this.drawings=this.drawings.filter(s=>s.type!=='MEDICION');this.select();this.setMode('select');document.getElementById('cad-command')!.textContent='';}
  layerDrawings(){return this.drawings;}
  captureMeasurements(){
    return {distances:this.drawings.filter(s=>s.type==='MEDICION'),angles:this.angleLabels};
  }
  restoreMeasurements(data?:ReturnType<CadTools['captureMeasurements']>){
    if(!data)return;
    const point=(p:Point)=>p&&[p.x,p.y,p.z??0].every(Number.isFinite);
    if(!Array.isArray(data.distances)||!Array.isArray(data.angles)||
       data.distances.some(s=>s.type!=='MEDICION'||typeof s.id!=='string'||!Array.isArray(s.points)||s.points.length!==2||!s.points.every(point))||
       data.angles.some(a=>typeof a.label!=='string'||!point(a.p)))throw Error('Medición inválida.');
    this.angleLabels=structuredClone(data.angles);
    for(const shape of data.distances){
      this.drawings.push(structuredClone(shape));
      this.serial=Math.max(this.serial,Number(shape.id.replace('session-',''))||0);
    }
    this.redraw();
  }
  projectDrawings(){return this.drawings.filter(s=>s.type!=='MEDICION').map(s=>({id:s.id,type:s.type,layer:s.layer,points:s.points,nodes:s.nodes,closed:s.closed,origin:s.origin}));}
  restoreProjectDrawings(drawings:Shape[]){if(!Array.isArray(drawings)||drawings.some(s=>!['LINE','POLIGONO','POLYGON','POLYLINE','LWPOLYLINE'].includes(s.type)||!Array.isArray(s.points)||s.points.length<2||s.points.some(p=>![p.x,p.y,p.z??0].every(Number.isFinite))))throw Error('Trazos de proyecto no válidos.');this.drawings=structuredClone(drawings);this.serial=Math.max(this.serial,...drawings.map(s=>Number(s.id.replace('session-',''))||0));this.redraw();this.sync();}
  sessionDrawings(){return this.drawings.filter(s=>s.type!=='MEDICION').map(s=>({...s,points:s.points.map(p=>drawingPoint(p,this.viewer.renderer.getSourceDocument()))}));}
  private changed(entities:(CadEntity|undefined)[]=this.picks.map(p=>p.shape.entity)){const doc=this.viewer.renderer.getSourceDocument(),state=this.viewer.renderer.getViewState(),previous=this.picks;if(this.viewport.dataset.view3d!=='true'){if(doc){this.viewer.renderer.setDocument(doc);this.viewer.renderer.setViewState(state);}this.refresh();}
    // Shapes are rebuilt after a document change: map each pick to its new shape (same id, else same entity).
    this.setPicks(previous.map(p=>p.world||p.shape.origin==='Sesión'?p:{...p,shape:this.shapes.find(s=>s.id===p.shape.id&&s.entity===p.shape.entity)??this.shapes.find(s=>s.entity===p.shape.entity)??p.shape}));
    for(const entity of new Set(entities.filter(Boolean)))this.viewport.dispatchEvent(new CustomEvent('mx:entityedit',{detail:{entity}}));}
  reset(lazy=false){this.edits.reset();this.angleLabels=[];this.drawings=[];this.deletedDrawings=undefined;this.pending=[];this.selected=undefined;this.picks=[];this.hover=undefined;this.cursor=undefined;this.snapped=undefined;this.setMode('select');if(lazy){this.shapes=[];this.worldShapes.clear();this.index=new ShapeIndex([]);}else this.refresh();this.select();}
  refresh(){const doc=this.viewer.getDocument(),source=this.viewer.renderer.getSourceDocument();this.shapes=doc?shapesFromDocument(doc):[];
    this.worldShapes=new Map((source?shapesFromDocument(source,{world3D:true}):[]).map(s=>[s.id,s]));
    if(source){const entities=new Map<string,import('./vendor/cad/index').CadEntity>();const visit=(list:import('./vendor/cad/index').CadEntity[])=>{for(const e of list){if(e.handle)entities.set(e.handle.toUpperCase(),e);if(e.attribs)visit(e.attribs);}};visit(source.entities);for(const block of Object.values(source.blocks))visit(block.entities);for(const shape of this.shapes)if(shape.entity?.handle)shape.entity=entities.get(shape.entity.handle.toUpperCase())??shape.entity;}
    this.index=new ShapeIndex(this.shapes);this.hover=undefined;const kept=this.picks.filter(p=>p.world||p.shape.origin==='Sesión'&&this.layerOptions.visible(p.shape.layer));if(kept.length!==this.picks.length)this.setPicks(kept);this.redraw();this.sync();}
  selectedEntity(){return this.selected?.rootEntity??this.selected?.entity;}
  selectAt(x:number,y:number,additive=false){const r=this.viewer.canvas.getBoundingClientRect();this.click(this.viewer.renderer.screenToWorld({x:x-r.left,y:y-r.top}),additive);}
  private pointer(e:PointerEvent){const r=this.viewer.canvas.getBoundingClientRect();return this.viewer.renderer.screenToWorld({x:e.clientX-r.left,y:e.clientY-r.top});}
  private tolerance(){const a=this.viewer.renderer.screenToWorld({x:0,y:0}),b=this.viewer.renderer.screenToWorld({x:10,y:0});return distance(a,b);}
  private snap(p:Point):Point{
    this.snapped=undefined;let best=this.tolerance(),found:Point|undefined;
    const candidates=this.candidates(p,best);
    if(this.snapPoint){for(const s of candidates)for(const n of s.nodes){const d=distance(p,n);if(d<best){best=d;found={...n,z:this.worldShapes.get(s.id)?.nodes[s.nodes.indexOf(n)]?.z??n.z??0};}}
      for(const n of this.pending){const d=distance(p,n);if(d<best){best=d;found=n;}}}
    // Prefer an exact vertex over a segment projection when both are in range.
    if(!found&&this.snapLine)for(const s of candidates)for(const [a,b]of this.edges(s)){const q=closest(p,a,b),d=distance(p,q);if(d<best){best=d;found=q;}}
    if(found){this.snapped=found;return {...found};}return {...p,z:this.spatial()?undefined:0};
  }
  draftCapture(x:number,y:number,mode:string,z:number){
    const r=this.viewer.canvas.getBoundingClientRect();
    const p=this.viewer.renderer.screenToWorld({x:x-r.left,y:y-r.top});
    const source=this.viewer.renderer.getSourceDocument();
    if(mode==='none')return {...drawingPoint(p,source),z};
    let best=this.tolerance(),found:Point|undefined;
    for(const shape of this.candidates(p,best)){
      const authored=this.worldShapes.get(shape.id)??shape;
      if(mode==='point'){
        shape.nodes.forEach((node,index)=>{
          const d=distance(p,node);
          if(d<best){best=d;found={...node,z:authored.nodes[index]?.z??node.z??0};}
        });
      }else if(mode==='line'){
        const worldEdges=this.edges(authored);
        this.edges(shape).forEach(([a,b],index)=>{
          const q=closest(p,a,b),d=distance(p,q);
          if(d>=best)return;
          const t=distance(a,q)/(distance(a,b)||1),edge=worldEdges[index];
          const start=edge?.[0].z??a.z??0,end=edge?.[1].z??b.z??0;
          best=d;found={...q,z:start+t*(end-start)};
        });
      }else if(shape.closed&&['3DFACE','SOLID','TRACE'].includes(shape.type)){
        const [a,...others]=shape.points;
        for(let i=0;i+1<others.length;i++){
          const [b,c]=others.slice(i,i+2);
          const denominator=(b.y-c.y)*(a.x-c.x)+(c.x-b.x)*(a.y-c.y);
          if(!denominator)continue;
          const u=((b.y-c.y)*(p.x-c.x)+(c.x-b.x)*(p.y-c.y))/denominator;
          const v=((c.y-a.y)*(p.x-c.x)+(a.x-c.x)*(p.y-c.y))/denominator;
          if(u<0||v<0||u+v>1)continue;
          const [az,bz,cz]=[0,i+1,i+2].map(j=>authored.points[j]?.z??0);
          found={...p,z:u*az+v*bz+(1-u-v)*cz};break;
        }
        if(found)break;
      }
    }
    if(!found)return;
    const q=drawingPoint(found,source);
    return {x:q.x,y:q.y,z:q.z??0};
  }
  setNavigationMode(mode:'select'|'pan'){this.setMode(mode);}
  getNavigationMode(){return this.mode;}
  private edges(s:Shape){let e=this.edgeCache.get(s);if(!e){e=segments(s);this.edgeCache.set(s,e);}return e;}
  private candidates(p:Point,r:number){return [...this.index.query(p.x,p.y,r),...this.drawings.filter(s=>this.layerOptions.visible(s.layer))];}
  private setMode(mode:Mode){this.mode=mode;this.angleFirst=undefined;this.pending=[];this.cursor=undefined;this.snapped=undefined;this.hover=undefined;document.querySelector('.shell')!.classList.toggle('has-selection',mode==='select'&&this.picks.length>0);this.viewport.classList.toggle('drawing-mode',mode!=='select'&&mode!=='pan');this.sync();this.redraw();this.viewport.dispatchEvent(new CustomEvent('mx:cadmode'));}
  private sync(){
    for(const mode of ['select','pan','measure','angle','angle-lines','line','polygon'])document.getElementById(`tool-${mode}`)!.setAttribute('aria-pressed',String(this.mode===mode));
    document.getElementById('snap-point')!.setAttribute('aria-pressed',String(this.snapPoint));document.getElementById('snap-line')!.setAttribute('aria-pressed',String(this.snapLine));
    (document.getElementById('finish-polygon') as HTMLButtonElement).disabled=this.mode!=='polygon'||this.pending.length<3;
    (document.getElementById('undo-drawing') as HTMLButtonElement).disabled=!this.pending.length&&!this.drawings.length&&!this.deletedDrawings;
    (document.getElementById('save-drawings') as HTMLButtonElement).disabled=!this.drawings.length&&!this.layerOptions.layers().length;
    (document.getElementById('undo-property') as HTMLButtonElement).disabled=!this.edits.canUndo;(document.getElementById('redo-property') as HTMLButtonElement).disabled=!this.edits.canRedo;
    document.getElementById('cad-command')!.textContent=instructions[this.mode];
  }
  /** Picking priority: vertex (or point entity) → segment → whole entity → closed area under the cursor. Tolerance is 8 px at any zoom. */
  private pickAt(raw:Point):Pick|undefined{
    const tolerance=this.tolerance()*.8,candidates=this.candidates(raw,tolerance);
    let best=tolerance,pick:Pick|undefined;
    for(const s of candidates){
      if(s.points.length===1){const d=distance(raw,s.points[0]);if(d<best){best=d;pick={shape:s,kind:'entity'};}continue;}
      if(this.viewport.dataset.vertexEdit==='true'&&editableVertices(s))s.nodes.forEach((n,index)=>{const d=distance(raw,n);if(d<best){best=d;pick={shape:s,kind:'vertex',index};}});
    }
    if(pick)return pick;
    best=tolerance;let hit:Shape|undefined,edge=-1;
    for(const s of [...candidates].reverse())this.edges(s).forEach(([a,b],i)=>{const d=distance(raw,closest(raw,a,b));if(d<best){best=d;hit=s;edge=i;}});
    if(hit)return this.viewport.dataset.vertexEdit==='true'&&editableVertices(hit)&&segments(hit).length>1?{shape:hit,kind:'segment',index:edge}:{shape:hit,kind:'entity'};
    const inside=this.candidates(raw,0).filter(s=>s.closed&&contains(raw,s)).sort((a,b)=>(metrics(a).area??0)-(metrics(b).area??0))[0];
    return inside?{shape:inside,kind:'entity'}:undefined;
  }
  private click(raw:Point,additive=false){
    if(this.mode==='pan')return;
    if(this.mode==='select'){
      const pick=this.pickAt(raw);
      if(additive){if(pick){const at=this.picks.findIndex(p=>samePick(p,pick));this.setPicks(at<0?[...this.picks,pick]:this.picks.filter((_,i)=>i!==at));}}
      else this.setPicks(pick?[pick]:[]);
      this.redraw();return;
    }
    if(this.mode==='angle-lines'){
      let hit:Shape|undefined,best=this.tolerance();for(const s of this.candidates(raw,best)){if(s.type!=='LINE'||s.points.length!==2)continue;const d=distance(raw,closest(raw,s.points[0],s.points[1]));if(d<best){best=d;hit=s;}}
      if(!hit)return;if(!this.angleFirst){this.angleFirst=hit;this.select(hit);this.redraw();return;}
      const a=(this.worldShapes.get(this.angleFirst.id)??this.angleFirst).points,b=(this.worldShapes.get(hit.id)??hit).points,value=lineAngle(a[0],a[1],b[0],b[1],this.spatial());if(value!==undefined)this.angleLabels.push({p:raw,label:`Ángulo ${this.spatial()?'espacial':'XY'} entre líneas: ${value.toFixed(3)}°`});this.angleFirst=undefined;this.select(hit);this.redraw();return;
    }
    const p=this.snap(raw);if(this.mode==='angle'&&this.spatial()&&p.z===undefined){document.getElementById('cad-command')!.textContent='Ángulo espacial: captura vértices con elevación conocida.';return;}
    if(this.mode==='polygon'&&this.pending.length>=3&&distance(p,this.pending[0])<this.tolerance()){this.finish();return;}
    if(this.pending.length&&distance(p,this.pending.at(-1)!)<1e-10)return;
    this.pending.push(p);if(this.mode==='angle'&&this.pending.length===3){const [a,v,b]=this.pending,value=angle(a,v,b,this.spatial());if(value!==undefined)this.angleLabels.push({p:v,label:`Ángulo ${this.spatial()?'espacial':'XY'}: ${value.toFixed(3)}°`});this.pending=[];}document.getElementById('empty')!.hidden=true;
    if((this.mode==='line'||this.mode==='measure')&&this.pending.length===2)this.commit(this.mode==='line'?'LINE':'MEDICION',false);
    this.sync();this.redraw();
  }
  private finish(){if(this.mode!=='polygon'||this.pending.length<3)return;
    if(!validPolygon(this.pending)){document.getElementById('cad-command')!.textContent='El polígono tiene cruces, vértices repetidos o área nula. Deshaz un vértice para corregirlo.';return;}
    this.commit('POLIGONO',true);this.sync();this.redraw();
  }
  private commit(type:string,closed:boolean){
    const points=this.pending.map(p=>({...p}));const layer=this.layerOptions.activeLayer();if(type!=='MEDICION')this.layerOptions.created(layer);const s:Shape={id:`session-${++this.serial}`,type,layer,points,nodes:points,closed,origin:'Sesión'};
    this.deletedDrawings=undefined;this.drawings.push(s);this.pending=[];this.select(s);
  }
  deleteSelectedDrawings() {
    const selected=new Set(this.picks.map(p=>p.shape));
    const remaining=this.drawings.filter(shape=>shape.type==='MEDICION'||!selected.has(shape));
    if(remaining.length===this.drawings.length)return false;
    this.deletedDrawings=this.drawings.filter(shape=>shape.type!=='MEDICION');
    this.drawings=remaining;
    this.setPicks(this.picks.filter(p=>remaining.includes(p.shape)||p.shape.origin==='Plano'));
    this.sync();
    this.redraw();
    return true;
  }
  refreshMeasurements(){this.setPicks(this.picks);this.redraw();}
  clearSelection(){this.select();this.redraw();}
  /** Selection coming from the 3D view: a Shape (whole entity) or a Pick, optionally additive (Shift). */
  selectExternal(detail?:Shape|(Pick&{additive?:boolean})){
    if(!detail){this.setPicks([]);return;}
    const pick:Pick='kind'in detail&&'shape'in detail?{shape:detail.shape,kind:detail.kind,index:detail.index,world:detail.world}:{shape:detail as Shape,kind:'entity',world:true};
    const additive='additive'in detail&&!!detail.additive;
    if(additive){const at=this.picks.findIndex(p=>samePick(p,pick));this.setPicks(at<0?[...this.picks,pick]:this.picks.filter((_,i)=>i!==at));}else this.setPicks([pick]);
  }
  private select(s?:Shape){this.setPicks(s?[{shape:s,kind:'entity'}]:[]);}
  private authored(p:Pick){return p.world||p.shape.origin==='Sesión'?p.shape:this.worldShapes.get(p.shape.id)??p.shape;}
  private unitSuffix(){const unit=document.getElementById('prop-units')!.textContent??'—';return ({'Metros':'m','Milímetros':'mm','Centímetros':'cm','Kilómetros':'km','Pulgadas':'in','Pies':'ft'} as Record<string,string>)[unit]??'ud';}
  private setPicks(picks:Pick[]){
    this.picks=picks;this.selected=picks.at(-1)?.shape;
    const shell=document.querySelector('.shell')!;shell.classList.toggle('has-selection',picks.length>0);
    renderSelection(this.info,picks,{
      unit:this.unitSuffix(),activeLayer:this.layerOptions.activeLayer(),
      authored:p=>this.authored(p),
      layers:()=>this.layerOptions.layers().map(l=>l.name),
      colorEditor:shapes=>this.colorEditor(shapes),
      selectWhole:p=>{this.setPicks([{shape:p.shape,kind:'entity',world:p.world}]);this.redraw();},
      setLayer:(shapes,layer)=>{for(const s of shapes)if(s.origin==='Sesión')s.layer=layer;this.setPicks(this.picks);this.redraw();this.sync();},
      moveVertex:(shape,index,point)=>{if(shape.origin!=='Sesión')return;shape.points[index]={...point};if(shape.nodes!==shape.points)shape.nodes[index]={...point};this.edgeCache.delete(shape);this.setPicks(this.picks);this.redraw();},
    });
    (document.getElementById('undo-property') as HTMLButtonElement).disabled=!this.edits.canUndo;(document.getElementById('redo-property') as HTMLButtonElement).disabled=!this.edits.canRedo;
  }
  /** Entity color (BYLAYER / BYBLOCK / RGB). Applies to every selected file entity; session traces use their layer color. */
  private colorEditor(shapes:Shape[]):HTMLElement|undefined{
    const entities=[...new Set(shapes.map(s=>s.entity).filter((e):e is CadEntity=>!!e))];
    if(!entities.length){const swatch=document.createElement('span');swatch.className='prop-swatch';const colors=new Set(shapes.map(s=>this.layerOptions.color(s.layer)));swatch.style.background=colors.size===1?[...colors][0]:'transparent';swatch.title='Color del layer';swatch.textContent=colors.size===1?'':'Varios';return swatch;}
    const e=entities[0],wrap=document.createElement('span'),mode=document.createElement('select'),color=document.createElement('input');wrap.className='prop-color';
    mode.id='entity-color-mode';mode.setAttribute('aria-label','Modo de color');for(const value of ['BYLAYER','BYBLOCK','EXPLICIT']){const o=document.createElement('option');o.value=value;o.textContent=value==='EXPLICIT'?'RGB':value;mode.append(o);}
    const modeOf=(x:CadEntity)=>x.trueColor!==undefined||typeof x.color==='string'?'EXPLICIT':(x.colorIndex??x.color)===0?'BYBLOCK':(x.colorIndex??x.color??256)===256?'BYLAYER':'EXPLICIT';
    mode.value=modeOf(e);if(entities.some(x=>modeOf(x)!==mode.value))mode.value='';
    color.type='color';color.id='entity-color';color.setAttribute('aria-label','Color de entidad');
    color.value=typeof e.trueColor==='number'?'#'+e.trueColor.toString(16).padStart(6,'0'):typeof e.color==='string'&&/^#[0-9a-f]{6}$/i.test(e.color)?e.color:modeOf(e)==='EXPLICIT'?colorFromAci(Number(e.colorIndex??e.color),'#ffffff'):this.layerOptions.color(shapes[0].layer);
    const blocks=Object.values(this.viewer.getDocument()?.blocks??{});
    if(entities.some(x=>blocks.some(b=>b.entities.includes(x))))wrap.title='Este color pertenece a una definición de bloque y cambiará en todas sus instancias.';
    const apply=()=>{if(!mode.value)return;for(const x of entities)this.edits.set(x,{mode:mode.value as 'BYLAYER'|'BYBLOCK'|'EXPLICIT',value:color.value});this.changed(entities);};
    mode.onchange=apply;color.onchange=()=>{mode.value='EXPLICIT';apply();};
    wrap.append(mode,color);return wrap;
  }
  redraw(){
    this.svg.replaceChildren();
    this.svg.setAttribute('width',String(this.viewport.clientWidth));this.svg.setAttribute('height',String(this.viewport.clientHeight));
    const draw=(s:Shape,selected=false)=>{
      const screen=s.points.map(p=>this.viewer.renderer.worldToScreen(p));if(!screen.length)return;
      const node=document.createElementNS(ns,screen.length===1?'circle':s.closed?'polygon':'polyline');
      if(screen.length===1){node.setAttribute('cx',String(screen[0].x));node.setAttribute('cy',String(screen[0].y));node.setAttribute('r','6');}
      else node.setAttribute('points',screen.map(p=>`${p.x},${p.y}`).join(' '));
      node.setAttribute('stroke',selected?selectionColor:this.layerOptions.color(s.layer));node.setAttribute('stroke-width',selected?'3':'2');node.setAttribute('fill',s.closed?(selected?selectionColor+'20':'#f9bc3920'):'none');
      if(s.type==='MEDICION')node.setAttribute('stroke-dasharray','6 4');this.svg.append(node);
      if(s.type==='MEDICION'){const a=screen[0],b=screen.at(-1)!;const label=document.createElementNS(ns,'text');label.setAttribute('x',String((a.x+b.x)/2+8));label.setAttribute('y',String((a.y+b.y)/2-8));label.setAttribute('fill','#ffee75');label.setAttribute('stroke','#172642');label.setAttribute('stroke-width','3');label.setAttribute('paint-order','stroke');label.setAttribute('font-size','12');const unit:Record<string,string>={'Metros':'m','Milímetros':'mm','Centímetros':'cm','Kilómetros':'km','Pulgadas':'in','Pies':'ft'};label.textContent='XY · '+measurementValue(metrics(s).length);this.svg.append(label);}
    };
    const entityPicked=(s:Shape)=>this.picks.some(p=>p.kind==='entity'&&p.shape===s);
    for(const s of this.drawings)if(this.layerOptions.visible(s.layer))draw(s,entityPicked(s));
    for(const p of this.picks)if(p.kind==='entity'&&p.shape.origin==='Plano'&&!p.world)draw(p.shape,true);
    // Segment and vertex picks: thick segment / square marker over the entity.
    const screen=(q:Point)=>this.viewer.renderer.worldToScreen(q);
    const mark=(p:Pick,color:string,hover:boolean)=>{
      if(p.world)return;
      if(p.kind==='segment'){const [a,b]=[p.shape.nodes[p.index!],p.shape.nodes[(p.index!+1)%p.shape.nodes.length]].map(screen),l=document.createElementNS(ns,'line');l.setAttribute('x1',String(a.x));l.setAttribute('y1',String(a.y));l.setAttribute('x2',String(b.x));l.setAttribute('y2',String(b.y));l.setAttribute('stroke',color);l.setAttribute('stroke-width',hover?'3':'5');l.setAttribute('stroke-linecap','round');if(hover)l.setAttribute('stroke-dasharray','6 4');this.svg.append(l);return;}
      if(p.kind==='vertex'){const c=screen(p.shape.nodes[p.index!]),r=document.createElementNS(ns,'rect');r.setAttribute('x',String(c.x-6));r.setAttribute('y',String(c.y-6));r.setAttribute('width','12');r.setAttribute('height','12');r.setAttribute('fill',hover?'none':color+'55');r.setAttribute('stroke',color);r.setAttribute('stroke-width','2');this.svg.append(r);return;}
      if(!hover)return;
      const pts=p.shape.points.map(screen);
      if(pts.length===1){const c=document.createElementNS(ns,'circle');c.setAttribute('cx',String(pts[0].x));c.setAttribute('cy',String(pts[0].y));c.setAttribute('r','8');c.setAttribute('fill','none');c.setAttribute('stroke',color);c.setAttribute('stroke-width','2');this.svg.append(c);return;}
      const path=document.createElementNS(ns,'path');path.setAttribute('d','M'+pts.map(q=>`${q.x},${q.y}`).join('L')+(p.shape.closed?'Z':''));path.setAttribute('fill','none');path.setAttribute('stroke',color);path.setAttribute('stroke-width','2');path.setAttribute('stroke-dasharray','6 4');this.svg.append(path);
    };
    for(const p of this.picks)mark(p,selectionColor,false);
    if(this.mode==='select'&&this.hover&&!this.picks.some(p=>samePick(p,this.hover))){
      mark(this.hover,'#69d2f5',true);
      const anchor=this.hover.kind==='segment'?this.hover.shape.nodes[this.hover.index!]:this.hover.kind==='vertex'?this.hover.shape.nodes[this.hover.index!]:this.hover.shape.points[0];
      if(anchor){const at=screen(anchor),t=document.createElementNS(ns,'text');t.setAttribute('x',String(at.x+12));t.setAttribute('y',String(at.y-10));t.setAttribute('fill','#69d2f5');t.setAttribute('stroke','#172642');t.setAttribute('stroke-width','3');t.setAttribute('paint-order','stroke');t.setAttribute('font-size','11');t.setAttribute('class','cad-hover-label');t.textContent=hoverLabel(this.hover,this.authored(this.hover));this.svg.append(t);}
    }
    if(this.pending.length)draw({id:'preview',type:this.mode==='measure'?'MEDICION':'preview',layer:'',origin:'Sesión',points:[...this.pending,...this.cursor?[this.cursor]:[]],nodes:[],closed:this.mode==='polygon'});
    for(const a of this.angleLabels){const p=this.viewer.renderer.worldToScreen(a.p),t=document.createElementNS(ns,'text');t.setAttribute('x',String(p.x+8));t.setAttribute('y',String(p.y-8));t.setAttribute('fill','#ffee75');t.setAttribute('font-size','12');t.textContent=a.label;this.svg.append(t);}
    if(this.snapped){const p=this.viewer.renderer.worldToScreen(this.snapped);const r=document.createElementNS(ns,'rect');r.setAttribute('x',String(p.x-5));r.setAttribute('y',String(p.y-5));r.setAttribute('width','10');r.setAttribute('height','10');r.setAttribute('fill','none');r.setAttribute('stroke','#69f5b6');r.setAttribute('stroke-width','2');this.svg.append(r);}
  }
  composite(canvas:HTMLCanvasElement){const ctx=canvas.getContext('2d')!;const svg=new XMLSerializer().serializeToString(this.svg);return new Promise<HTMLCanvasElement>((resolve,reject)=>{const img=new Image();const url=URL.createObjectURL(new Blob([svg],{type:'image/svg+xml'}));img.onload=()=>{ctx.drawImage(img,0,0,canvas.width,canvas.height);URL.revokeObjectURL(url);resolve(canvas);};img.onerror=()=>{URL.revokeObjectURL(url);reject(new Error('No se pudieron exportar los trazos.'));};img.src=url;});}
  private download(){
    const out:(string|number)[]=[0,'SECTION',2,'HEADER',9,'$ACADVER',1,'AC1009',0,'ENDSEC',0,'SECTION',2,'TABLES',0,'TABLE',2,'LAYER'];
    const names=new Set([...this.layerOptions.layers().map(l=>l.name),...this.drawings.map(s=>s.layer)]);out.push(70,names.size);
    for(const name of names){
      const rgb=parseInt(this.layerOptions.color(name).replace('#',''),16);let best=7,score=Infinity;
      for(let i=1;i<=255;i++){const c=parseInt(colorFromAci(i).replace('#',''),16);const d=((rgb>>16)-(c>>16))**2+(((rgb>>8)&255)-((c>>8)&255))**2+((rgb&255)-(c&255))**2;if(d<score){score=d;best=i;}}
      out.push(0,'LAYER',2,name,70,0,62,this.layerOptions.visible(name)?best:-best,6,'CONTINUOUS');
    }
    out.push(0,'ENDTAB',0,'ENDSEC',0,'SECTION',2,'ENTITIES');
    for(const s of this.sessionDrawings()){if(s.closed){out.push(0,'POLYLINE',8,s.layer,66,1,70,9,10,0,20,0,30,0);for(const p of s.points)out.push(0,'VERTEX',8,s.layer,70,32,10,p.x,20,p.y,30,p.z??0);out.push(0,'SEQEND');}else{const a=s.points[0],b=s.points[1];out.push(0,'LINE',8,s.layer,10,a.x,20,a.y,30,a.z??0,11,b.x,21,b.y,31,b.z??0);}}
    out.push(0,'ENDSEC',0,'EOF');const url=URL.createObjectURL(new Blob([out.join('\n')+'\n'],{type:'application/dxf'}));const a=document.createElement('a');a.href=url;a.download='mx-cad-trazos.dxf';a.click();setTimeout(()=>URL.revokeObjectURL(url),10000);
  }
}
