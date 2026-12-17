import type {SceneLayer} from './scene-layer';
import type {Visual} from './file-properties';
import {LineSegments2} from 'three/addons/lines/LineSegments2.js';
import {LineSegmentsGeometry} from 'three/addons/lines/LineSegmentsGeometry.js';
import {LineMaterial} from 'three/addons/lines/LineMaterial.js';
import {OrbitNavigation} from './orbit-navigation';
import type {DraftBounds, DraftSolid, SolidType} from './drafting-data';
import {selectionColor} from './selection-style.ts';
import {measurementValue} from './measurement-units';
import {draftProjection,draftCapture} from './three-drafting';
import {renderPixelRatio,type RenderQuality} from './render-quality';
import * as T from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {surfacesFromDocument,TriangleIndex,cross,topology,type Surface,type Triangle,type P} from './cad-surfaces';
import {shapesFromDocument,type Pick,type Shape} from './geometry';
import {applyByBlockColorInheritance,resolveCadColor,type CadDocument} from './vendor/cad/index';
type Mode='wire'|'hidden'|'shaded'|'edges'|'transparent';
interface Appearance {shine?:number;grid?:boolean;mode:Mode;opacity:number;color?:string|null}
interface Edge {a:P;b:P;n:P;other?:P;owner:number;owners:number[];direction:number}
export class CadGpuView {
 readonly canvas:HTMLCanvasElement;
 readonly orbitNavigation:OrbitNavigation;
 private selectedShape?:Shape;
 private draftSolidGroup = new T.Group();
 private draftBounds?: DraftBounds;
 private draftSolidSignature = '';
 private draftSolidGeometries = new Map<SolidType, InstanceType<typeof T.BufferGeometry>>();
 private renderer:any;private scene=new T.Scene();private root=new T.Group();private camera:any;private orbit:any;
 heightSummary:{min:number;max:number;atZero:number}|undefined;
 private selectionObject:any;
 private doc?:CadDocument;private surfaces:Surface[]=[];private warnings:string[]=[];private origin={x:0,y:0,z:0};
 private index=new TriangleIndex([]);private positions=new Float32Array();private normals=new Float32Array();private colors=new Float32Array();
 private originalColors:string[]=[];
 private ranges:{start:number;count:number}[]=[];private edges:Edge[]=[];private lines:any;private points:any;private lineOwners:number[]=[];private pointOwners:number[]=[];private lineSources:Shape[]=[];
 private drawGroup=new T.Group();private faceMesh:any;private materialCache=new Map<string,any>();private materials:any[]=[];private geometries:any[]=[];private observer:ResizeObserver;private frame=0;private light=false;
 private components=new Int32Array();private componentStates=new Map<number,{faces:number;boundary:number;invalid:number}>();private tint?:string;private isolated?:number;
 private projectAppearanceFrame=0;private projectStyles=new Map<string,{color?:string;opacity:number}>();
 private selected?:number;private mode:Mode='shaded';private opacity=.35;private angle=25;private overrides=new Map<number,Appearance>();private action='orbit';
 private propertiesButton:HTMLButtonElement;private panel:HTMLElement;private stats:HTMLElement;private detail:HTMLElement;private pointer?:{x:number;y:number};private destroyed=false;
 private sharedPosition:any;private sharedNormal:any;private sharedColor:any;private showPoints=false;private edgeLines:any;private edgeOwners:number[]=[];
 private edgeCache=new Map<number,Edge[]>();
 private quality:RenderQuality='auto';private moving=false;private settle=0;
 metrics={prepareMs:0,triangles:0,vertices:0,geometryBuilds:0,frames:0,lastFrameMs:0,drawCalls:0,pixelRatio:1};
 constructor(private host:HTMLElement){
  this.renderer=new T.WebGLRenderer({antialias:true,preserveDrawingBuffer:true});this.renderer.setPixelRatio(Math.min(devicePixelRatio||1,2));this.renderer.outputColorSpace=T.SRGBColorSpace;this.renderer.toneMapping=T.ACESFilmicToneMapping;this.renderer.toneMappingExposure=.9;this.canvas=this.renderer.domElement;this.canvas.style.cssText='display:block;width:100%;height:100%;touch-action:none';this.canvas.setAttribute('aria-label','Modelo CAD 3D por GPU: superficies y alámbrico');host.append(this.canvas);
  this.camera=new T.OrthographicCamera(-1,1,1,-1,.01,1e9);this.camera.up.set(0,0,1);this.camera.position.set(10,-10,8);
  this.orbit=new OrbitControls(this.camera,this.canvas);this.orbit.enableDamping=false;this.orbit.addEventListener('start',()=>this.interaction());this.orbit.addEventListener('end',()=>this.finishInteraction());this.orbit.mouseButtons.MIDDLE=T.MOUSE.PAN;this.orbit.addEventListener('change',()=>this.queueDraw());
  this.orbitNavigation=new OrbitNavigation({canvas:this.canvas,camera:this.camera,controls:this.orbit,vertical:new T.Vector3(0,0,1),pick:(x,y)=>this.orbitHit(x,y),center:()=>{const b=this.orbitBounds();return b.isEmpty()?undefined:b.getCenter(new T.Vector3());},selection:()=>this.orbitSelection(),hasSelection:()=>this.selected!==undefined||!!this.selectedShape,draw:()=>this.queueDraw(),start:()=>this.interaction(),end:()=>this.finishInteraction()});
  this.scene.add(this.root);this.root.add(this.drawGroup,this.draftSolidGroup);this.scene.add(new T.HemisphereLight(0xffffff,0x485572,1.1));const sun=new T.DirectionalLight(0xffffff,1.8);sun.position.set(1,-2,3);this.scene.add(sun);
  this.propertiesButton=document.createElement('button');this.propertiesButton.id='surface-properties';this.propertiesButton.className='dock-button';this.propertiesButton.title='Abrir propiedades de representación 3D';this.propertiesButton.innerHTML='<span>◈</span>Aspecto';this.propertiesButton.onclick=()=>{advanced.open=true;document.querySelector('.shell')!.classList.add('has-selection');document.querySelector('.properties .panel-content')?.scrollTo({top:0});};const nav=document.querySelector('.nav-tools');if(nav)nav.insertBefore(this.propertiesButton,nav.children[3]??null);
  this.panel=document.createElement('section');this.panel.className='cad-representation';this.panel.hidden=true;this.panel.innerHTML='<div class="property-heading">REPRESENTACIÓN 3D</div><label>Calidad de navegación <select id="surface-quality"><option value="auto">Automática (rápida al mover)</option><option value="high">Alta</option><option value="fast">Rendimiento</option></select></label><small>La exportación PNG siempre restaura la resolución completa.</small><label>Aplicar a <select id="surface-scope"><option value="all">Modelo completo</option><option value="selected">Entidad seleccionada</option><option value="connected">Conjunto conectado seleccionado</option></select></label><button id="surface-fit-selection" type="button">Ajustar al conjunto seleccionado</button><label><span><input id="surface-isolate" type="checkbox"> Aislar conjunto seleccionado (solo vista)</span></label><label>Modo <select id="surface-mode"><option value="wire">Alámbrico (triangulación)</option><option value="hidden">Líneas ocultas</option><option value="shaded" selected>Sombreado</option><option value="edges">Sombreado con aristas</option><option value="transparent">Transparente</option></select></label><label><span><input id="surface-use-tint" type="checkbox"> Sustituir color solo en el visor</span><input id="surface-tint" type="color" value="#00ff00" aria-label="Color visual temporal"></label><label>Opacidad visual <input id="surface-opacity" type="range" min="0.05" max="1" step="0.05" value="0.35"></label><label>Ángulo de aristas estimadas <input id="surface-angle" type="range" min="1" max="90" value="25"></label><label><span><input id="surface-points" type="checkbox"> Mostrar puntos de referencia</span></label><small>Aristas estimadas por ángulo entre caras; los modos y la opacidad visual no modifican el DXF.</small><div id="surface-stats"></div><div id="surface-detail"></div><details><summary>Avisos de geometría</summary><div id="surface-warnings"></div></details>';
  document.querySelector('.properties .panel-content')!.prepend(this.panel);this.stats=this.panel.querySelector('#surface-stats')!;this.detail=this.panel.querySelector('#surface-detail')!;this.panel.prepend(this.detail);
  const advanced=document.createElement('details'),summary=document.createElement('summary');
  advanced.id='surface-advanced';summary.textContent='Opciones de representación';advanced.append(summary);
  for(const id of ['surface-quality','surface-angle','surface-points','surface-use-tint','surface-tint']){
   const label=this.panel.querySelector('#'+id)?.closest('label');if(label)advanced.append(label);
  }
  const note=this.panel.querySelector('small');if(note)advanced.append(note);
  this.panel.append(advanced);
  const control=(id:string)=>this.panel.querySelector('#'+id) as HTMLInputElement;
  control('surface-quality').onchange=()=>{this.quality=control('surface-quality').value as RenderQuality;this.applyQuality();this.queueDraw();};
  const targets=()=>{if(this.selected===undefined)return [];if(control('surface-scope').value!=='connected')return [this.selected];const root=this.components[this.selected];return this.surfaces.map((_,i)=>i).filter(i=>this.components[i]===root);};
  control('surface-mode').onchange=()=>{const mode=control('surface-mode').value as Mode;if(control('surface-scope').value!=='all'){for(const i of targets())this.overrides.set(i,{...this.overrides.get(i),mode,opacity:Number(control('surface-opacity').value)});}else{this.mode=mode;this.overrides.clear();}this.represent();this.selectionDetail();};
  control('surface-opacity').oninput=()=>{const opacity=Number(control('surface-opacity').value);if(control('surface-scope').value!=='all'){for(const i of targets())this.overrides.set(i,{...this.overrides.get(i),mode:control('surface-mode').value as Mode,opacity});}else this.opacity=opacity;this.represent();};
  const tint=()=>{const color=control('surface-use-tint').checked?control('surface-tint').value:null;if(control('surface-scope').value==='all')this.tint=color??undefined;else for(const i of targets())this.overrides.set(i,{...this.overrides.get(i),mode:control('surface-mode').value as Mode,opacity:Number(control('surface-opacity').value),color});this.updateAppearance();};control('surface-use-tint').onchange=tint;control('surface-tint').onchange=tint;
  control('surface-angle').onchange=()=>{this.angle=Number(control('surface-angle').value);this.represent();};
  control('surface-fit-selection').onclick=()=>this.host.parentElement?.dispatchEvent(new CustomEvent('mx:frame-selection'));
  control('surface-isolate').onchange=()=>{if(control('surface-isolate').checked&&this.selected===undefined){control('surface-isolate').checked=false;this.detail.textContent='Selecciona primero una cara del conjunto.';return;}this.isolated=control('surface-isolate').checked?this.components[this.selected!]:undefined;this.updateLines();this.represent();};
  control('surface-points').onchange=()=>{this.showPoints=control('surface-points').checked;if(this.points)this.points.visible=this.showPoints&&this.isolated===undefined;this.queueDraw();};
  control('surface-scope').onchange=()=>{const a=this.selected===undefined?undefined:this.overrides.get(this.selected);control('surface-mode').value=a?.mode??this.mode;control('surface-opacity').value=String(a?.opacity??this.opacity);};
  this.canvas.addEventListener('pointerdown',e=>this.pointer={x:e.clientX,y:e.clientY});this.canvas.addEventListener('pointerup',e=>{if(e.button!==0||this.action!=='select'||!this.pointer||Math.hypot(e.clientX-this.pointer.x,e.clientY-this.pointer.y)>4)return;const pick=this.pick(e.clientX,e.clientY);if(!pick&&e.shiftKey)return;this.selected=pick?.surface;this.selectedShape=pick?.pick.shape;this.highlight();this.mark(pick?.pick);this.host.parentElement?.dispatchEvent(new CustomEvent('mx:selectshape',{detail:pick?{...pick.pick,additive:e.shiftKey}:undefined}));this.selectionDetail();this.queueDraw();});
  this.observer=new ResizeObserver(()=>this.resize());this.observer.observe(host);this.background(false);
 }
 setVisible(visible:boolean){if(!visible){this.selected=undefined;this.isolated=undefined;this.highlight();this.mark();(this.panel.querySelector('#surface-isolate') as HTMLInputElement).checked=false;}this.panel.hidden=!visible;this.propertiesButton.hidden=!visible;}
 private shape(s:Surface):Shape{return{id:s.id,type:s.entity.type,layer:s.layer,entity:s.entity,points:[],nodes:[],closed:false,origin:'Plano',surface:{points:s.points,triangles:s.triangles}};}
 /** Screen position (CSS px, relative to the canvas) of a world point. */
 private screen(p:P){const r=this.canvas.getBoundingClientRect(),v=new T.Vector3(p.x-this.origin.x,p.y-this.origin.y,(p.z??0)-this.origin.z).project(this.camera);return {x:(v.x+1)/2*r.width,y:(1-v.y)/2*r.height,front:v.z>=-1&&v.z<=1};}
 /** Picking priority: vertex (8 px) → line segment → line entity → surface face. */
 private pick(x:number,y:number):{pick:Pick;surface?:number}|undefined{
  const r=this.canvas.getBoundingClientRect(),c={x:x-r.left,y:y-r.top},tolerance=8,near=(p:P)=>{const s=this.screen(p);return s.front?Math.hypot(s.x-c.x,s.y-c.y):Infinity;};
  const lineHit=this.pickLine(x,y),hit=this.hit(x,y);
  const occludes=hit&&this.appearance(hit.owner).mode!=='wire';
  const line=lineHit&&(!occludes||lineHit.distance<=hit!.distance+Math.max(1e-5,this.radius()*1e-7))?lineHit.shape:undefined;
  if(line){
   if(line.points.length===1)return {pick:{shape:line,kind:'entity',world:true}};
   let best=tolerance,vertex=-1;line.nodes.forEach((p,i)=>{const d=near(p);if(d<best){best=d;vertex=i;}});
   if(this.host.parentElement?.dataset.vertexEdit==='true'&&vertex>=0&&!line.approximate)return {pick:{shape:line,kind:'vertex',index:vertex,world:true}};
   if(this.host.parentElement?.dataset.vertexEdit==='true'&&!line.approximate&&line.nodes.length>2){
    let segment=-1;best=Infinity;const count=line.nodes.length-(line.closed?0:1);
    for(let i=0;i<count;i++){const a=this.screen(line.nodes[i]),b=this.screen(line.nodes[(i+1)%line.nodes.length]),dx=b.x-a.x,dy=b.y-a.y,den=dx*dx+dy*dy,t=den?Math.max(0,Math.min(1,((c.x-a.x)*dx+(c.y-a.y)*dy)/den)):0,d=Math.hypot(a.x+t*dx-c.x,a.y+t*dy-c.y);if(d<best){best=d;segment=i;}}
    if(segment>=0)return {pick:{shape:line,kind:'segment',index:segment,world:true}};
   }
   return {pick:{shape:line,kind:'entity',world:true}};
  }
  if(!hit)return;
  const s=this.surfaces[hit.owner],point={x:hit.point.x+this.origin.x,y:hit.point.y+this.origin.y,z:(hit.point.z??0)+this.origin.z};
  // Nearest vertex of the hit surface in 3D, accepted only if it is within the pixel tolerance on screen.
  let vertex=-1,best=Infinity;s.points.forEach((p,i)=>{const d=(p.x-point.x)**2+(p.y-point.y)**2+((p.z??0)-point.z)**2;if(d<best){best=d;vertex=i;}});
  const shape=this.shape(s);
  if(this.host.parentElement?.dataset.vertexEdit==='true'&&vertex>=0&&near(s.points[vertex])<=tolerance)return {pick:{shape,kind:'vertex',index:vertex,world:true},surface:hit.owner};
  return {pick:{shape,kind:'entity',world:true},surface:hit.owner};
 }
 private marker:any;
 /** Selection marker for a picked vertex or segment (surfaces keep their face highlight). */
 private mark(pick?:Pick){
  if(this.marker){this.root.remove(this.marker);this.marker.geometry.dispose();this.marker.material.dispose();this.marker=undefined;}
  if(!pick||pick.kind==='entity'&&!pick.shape.surface&&pick.shape.points.length>1)return this.markLine(pick);
  const local=(p:P)=>[p.x-this.origin.x,p.y-this.origin.y,(p.z??0)-this.origin.z];
  const g=new T.BufferGeometry();
  if(pick.kind==='vertex'){const p=pick.shape.surface?pick.shape.surface.points[pick.index!]:pick.shape.nodes[pick.index!];g.setAttribute('position',new T.Float32BufferAttribute(local(p),3));this.marker=new T.Points(g,new T.PointsMaterial({color:selectionColor,size:11,sizeAttenuation:false,depthTest:false}));}
  else if(pick.kind==='segment'){const n=pick.shape.nodes;g.setAttribute('position',new T.Float32BufferAttribute([...local(n[pick.index!]),...local(n[(pick.index!+1)%n.length])],3));this.marker=new T.LineSegments(g,new T.LineBasicMaterial({color:selectionColor,depthTest:false}));}
  else if(pick.shape.points.length===1){g.setAttribute('position',new T.Float32BufferAttribute(local(pick.shape.points[0]),3));this.marker=new T.Points(g,new T.PointsMaterial({color:selectionColor,size:11,sizeAttenuation:false,depthTest:false}));}
  else {g.dispose();return;}
  this.marker.renderOrder=101;this.root.add(this.marker);
 }
 private markLine(pick?:Pick){
  if(!pick)return;
  const local=(p:P)=>[p.x-this.origin.x,p.y-this.origin.y,(p.z??0)-this.origin.z],pts=pick.shape.points,v:number[]=[];
  for(let i=0;i<pts.length-(pick.shape.closed?0:1);i++)v.push(...local(pts[i]),...local(pts[(i+1)%pts.length]));
  const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(v,3));this.marker=new T.LineSegments(g,new T.LineBasicMaterial({color:selectionColor,depthTest:false}));this.marker.renderOrder=101;this.root.add(this.marker);
 }
 isDraftEntityVisible(entity:import('./vendor/cad/core/types').CadEntity){
  return this.isolated===undefined||this.surfaces.some((surface,i)=>surface.entity===entity&&this.visible(i));
 }
 private visible(i:number){const s=this.surfaces[i],layer=this.doc?.layers[s.layer];return (this.isolated===undefined||this.components[i]===this.isolated)&&s.entity.isVisible!==false&&layer?.isVisible!==false&&!layer?.isFrozen;}
 private style(s:Surface){return s.parent?applyByBlockColorInheritance(s.entity.layer===s.layer?s.entity:{...s.entity,layer:s.layer},s.parent,this.doc,{colorMode:'source'}):s.entity;}
 setDocument(doc:CadDocument,fit=true){
  if(this.doc===doc){this.updateAppearance();if(fit)this.fit();return this.surfaces.length+this.lineSources.length;}
  const started=performance.now();this.orbitNavigation.restore(undefined);this.release();this.doc=doc;this.isolated=undefined;(this.panel.querySelector('#surface-isolate') as HTMLInputElement).checked=false;this.mode='shaded';if(doc.metadata.mxMsrSource){this.opacity=1;(this.panel.querySelector('#surface-opacity') as HTMLInputElement).value='1';}this.showPoints=false;this.tint=undefined;(this.panel.querySelector('#surface-mode') as HTMLSelectElement).value='shaded';(this.panel.querySelector('#surface-points') as HTMLInputElement).checked=false;(this.panel.querySelector('#surface-use-tint') as HTMLInputElement).checked=false;this.overrides.clear();this.selected=undefined;const result=surfacesFromDocument(doc,(e,parent,layer)=>parent?applyByBlockColorInheritance(e.layer===layer?e:{...e,layer},parent,doc,{colorMode:'source'}):e.layer===layer?e:{...e,layer});this.surfaces=result.surfaces;this.originalColors=this.surfaces.map(s=>resolveCadColor(s.style,doc,{colorMode:'source'}));this.warnings=result.warnings;
  const faceEntities=new Set(this.surfaces.map(s=>s.entity));const lineDoc={...doc,layers:Object.fromEntries(Object.entries(doc.layers).map(([k,v])=>[k,{...v,isVisible:true,isFrozen:false}]))};this.lineSources=shapesFromDocument(lineDoc,{world3D:true,excludeEntities:faceEntities,style:(e,parent,layer)=>parent?applyByBlockColorInheritance(e.layer===layer?e:{...e,layer},parent,doc,{colorMode:'source'}):e.layer===layer?e:{...e,layer}}).filter(s=>!faceEntities.has(s.entity!)&&!s.entity?.meshFaces);
  let atZero=0;for(const s of [...this.surfaces,...this.lineSources])if(s.points.every(p=>Math.abs(p.z??0)<1e-8))atZero++;const min={x:Infinity,y:Infinity,z:Infinity},max={x:-Infinity,y:-Infinity,z:-Infinity};for(const s of [...this.surfaces,...this.lineSources])for(const p of s.points)for(const k of ['x','y','z'] as const){min[k]=Math.min(min[k],p[k]??0);max[k]=Math.max(max[k],p[k]??0);}this.origin=Number.isFinite(min.x)?{x:(min.x+max.x)/2,y:(min.y+max.y)/2,z:(min.z+max.z)/2}:{x:0,y:0,z:0};
  this.heightSummary=Number.isFinite(min.z)?{min:min.z,max:max.z,atZero}:undefined;
  const terrainOrigin=doc.metadata.mxTerrainOrigin as number[]|undefined;
  if(terrainOrigin)this.origin={x:terrainOrigin[0],y:terrainOrigin[1],z:terrainOrigin[2]};
  const local=(p:P)=>({x:p.x-this.origin.x,y:p.y-this.origin.y,z:(p.z??0)-this.origin.z});const count=this.surfaces.reduce((n,s)=>n+s.triangles.length,0);this.positions=new Float32Array(count*3);this.normals=new Float32Array(count*3);this.colors=new Float32Array(count*3);const triangles:Triangle[]=[];const edgeMap=new Map<string,Edge>();let at=0;
  this.surfaces.forEach((s,owner)=>{const start=at/3;for(let i=0;i<s.triangles.length;i+=3){const p=s.triangles.slice(i,i+3).map(j=>local(s.points[j])),n=cross(p[0],p[1],p[2]),length=Math.hypot(n.x,n.y,n.z??0);n.x/=length;n.y/=length;n.z=(n.z??0)/length;triangles.push({a:p[0],b:p[1],c:p[2],owner});for(const v of p){this.positions.set([v.x,v.y,v.z??0],at);this.normals.set([n.x,n.y,n.z??0],at);at+=3;}for(let j=0;j<3;j++){const a=p[j],b=p[(j+1)%3],ka=`${a.x},${a.y},${a.z}`,kb=`${b.x},${b.y},${b.z}`,key=ka<kb?ka+'|'+kb:kb+'|'+ka,e=edgeMap.get(key);if(e){e.other=n;e.owners.push(owner);e.direction+=ka<kb?1:-1;}else edgeMap.set(key,{a,b,n,owner,owners:[owner],direction:ka<kb?1:-1});}}
   this.ranges.push({start,count:at/3-start});});
  this.edges=[...edgeMap.values()];this.components=Int32Array.from(this.surfaces,(_,i)=>i);const root=(i:number):number=>{while(this.components[i]!==i){this.components[i]=this.components[this.components[i]];i=this.components[i];}return i;};for(const e of this.edges)for(let j=1;j<e.owners.length;j++){const a=root(e.owner),b=root(e.owners[j]);if(a!==b)this.components[b]=a;}this.componentStates.clear();this.measurements.clear();this.surfaces.forEach((s,i)=>{const id=root(i);this.components[i]=id;const c=this.componentStates.get(id)??{faces:0,boundary:0,invalid:0};c.faces+=s.triangles.length/3;this.componentStates.set(id,c);});for(const e of this.edges){const c=this.componentStates.get(root(e.owner))!;if(e.owners.length===1)c.boundary++;if(e.owners.length>2||e.owners.length===2&&e.direction!==0)c.invalid++;}
  this.index=new TriangleIndex(triangles);this.sharedPosition=new T.BufferAttribute(this.positions,3);this.sharedNormal=new T.BufferAttribute(this.normals,3);this.sharedColor=new T.BufferAttribute(this.colors,3);this.makeLines(local);this.metrics={...this.metrics,prepareMs:performance.now()-started,triangles:count/3,vertices:count,geometryBuilds:this.metrics.geometryBuilds+1};
  const w=this.panel.querySelector('#surface-warnings')!;w.replaceChildren();for(const text of this.warnings){const p=document.createElement('p');p.textContent=text;w.append(p);}if(!this.warnings.length)w.textContent='Sin advertencias de conectividad para las caras leídas.';
  const closed=[...this.componentStates.values()].filter(c=>!c.boundary&&!c.invalid).length;this.stats.textContent=`${this.surfaces.length.toLocaleString()} entidades de superficie · ${(count/3).toLocaleString()} triángulos · ${this.lineSources.length.toLocaleString()} trazos/puntos cargados (Mostrar puntos controla su visibilidad) · preparación ${this.metrics.prepareMs.toFixed(0)} ms. ${this.componentStates.size} conjuntos conectados; ${closed} cerrados topológicamente (sin prueba de autointersección ni volumen).`;
  for(const option of this.panel.querySelectorAll<HTMLOptionElement>('#surface-mode option'))option.disabled=option.value!=='wire'&&!count;for(const id of ['surface-use-tint','surface-tint','surface-opacity','surface-angle','surface-scope'])((this.panel.querySelector('#'+id)) as HTMLInputElement).disabled=!count;if(!count){this.mode='wire';this.showPoints=true;(this.panel.querySelector('#surface-points') as HTMLInputElement).checked=true;(this.panel.querySelector('#surface-mode') as HTMLSelectElement).value='wire';this.stats.append(' No hay caras compatibles: solo alámbrico disponible.');}
  this.updateAppearance();this.resize();if(fit)this.preset('iso');return this.surfaces.length+this.lineSources.length;
 }
 private lineStyle(s:Shape){const base=s.entity?applyByBlockColorInheritance({...s.entity,layer:s.layer},s.parentStyle??s.entity,this.doc,{colorMode:'source'}):{type:'LINE',color:'#ffffff'},color=this.projectStyles.get(String(s.entity?.mxProjectId))?.color;return color?{...base,trueColor:parseInt(color.slice(1),16),color,fillColor:color,colorIndex:undefined,colorNumber:undefined}:base;}
 private makeLines(local:(p:P)=>P){const vertices:number[]=[],pointVertices:number[]=[],colors:number[]=[],pointColors:number[]=[];this.lineOwners=[];this.pointOwners=[];for(const [owner,s]of this.lineSources.entries()){const color=new T.Color(resolveCadColor(this.lineStyle(s),this.doc));if(s.points.length===1){const p=local(s.points[0]);this.pointOwners.push(owner);pointVertices.push(p.x,p.y,p.z??0);pointColors.push(color.r,color.g,color.b);continue;}for(let i=0;i<s.points.length-(s.closed?0:1);i++){for(const v of [s.points[i],s.points[(i+1)%s.points.length]]){const p=local(v);this.lineOwners.push(owner);vertices.push(p.x,p.y,p.z??0);colors.push(color.r,color.g,color.b);}}}
  const make=(v:number[],c:number[],points:boolean)=>{const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(v,3));g.setAttribute('color',new T.Float32BufferAttribute(c,3));const m=points?new T.PointsMaterial({size:3,sizeAttenuation:false,vertexColors:true}):new T.LineBasicMaterial({vertexColors:true});const o=points?new T.Points(g,m):new T.LineSegments(g,m);this.root.add(o);return o;};this.lines=make(vertices,colors,false);this.points=make(pointVertices,pointColors,true);this.points.visible=this.showPoints;
 }
 updateAppearance(){if(!this.doc)return;this.surfaces.forEach((s,i)=>{const c=new T.Color(this.appearance(i).color??resolveCadColor(this.style(s),this.doc,{colorMode:'source'})),range=this.ranges[i];for(let j=range.start;j<range.start+range.count;j++)this.colors.set([c.r,c.g,c.b],j*3);});if(this.sharedColor)this.sharedColor.needsUpdate=true;this.updateLines();this.represent();this.selectionDetail();}
 updateVisibility(){this.updateLines();this.represent();}
 updateEntity(entity?:import('./vendor/cad/core/types').CadEntity){if(!entity){this.updateAppearance();return;}let changed=false;this.surfaces.forEach((s,i)=>{if(s.entity!==entity)return;const c=new T.Color(this.appearance(i).color??resolveCadColor(this.style(s),this.doc,{colorMode:'source'})),r=this.ranges[i];for(let j=r.start;j<r.start+r.count;j++)this.colors.set([c.r,c.g,c.b],j*3);changed=true;});if(changed)this.sharedColor.needsUpdate=true;for(const [object,owners]of [[this.lines,this.lineOwners],[this.points,this.pointOwners]] as const){if(!object)continue;const colors=object.geometry.getAttribute('color');let update=false,c:any;for(let i=0;i<owners.length;i++){const s=this.lineSources[owners[i]];if(s.entity!==entity)continue;c??=new T.Color(resolveCadColor(this.lineStyle(s),this.doc));colors.setXYZ(i,c.r,c.g,c.b);update=true;}if(update)colors.needsUpdate=true;}if(this.edgeLines){const colors=this.edgeLines.geometry.getAttribute('color');let changed=false;for(let i=0;i<this.edgeOwners.length;i++){const s=this.surfaces[this.edgeOwners[i]];if(s.entity!==entity)continue;const c=new T.Color(resolveCadColor(this.style(s),this.doc));colors.setXYZ(i,c.r,c.g,c.b);changed=true;}if(changed)colors.needsUpdate=true;}this.selectionDetail();this.queueDraw();}
 private visual=new Map<string,Visual>();
 private visualKey='[]';
 private wide:any[]=[];
 applyVisual(styles:Map<string,Visual>){
  const key=JSON.stringify([...styles]);
  if(key===this.visualKey)return;
  this.visualKey=key;this.visual=styles;this.updateVisibility();
 }
 private clearWide(){
  for(const o of this.wide){this.root.remove(o);o.geometry.dispose();o.material.dispose();}
  this.wide=[];
 }
 private widen(){
  this.clearWide();
  if(!this.lines.visible||![...this.visual.values()].some(v=>v.width))return;
  const g=this.lines.geometry,groups=new Map<number,{p:number[],c:number[]}>();
  for(const i of g.index.array){
   const s=this.lineSources[this.lineOwners[i]];
   const w=this.visual.get(String(s.entity?.mxProjectId??''))?.width;
   if(!w||w<=1||!s.type.includes('LINE'))continue;
   let group=groups.get(w);if(!group){group={p:[],c:[]};groups.set(w,group);}
   const j=i*3,p=g.attributes.position.array,c=g.attributes.color.array;
   group.p.push(p[j],p[j+1],p[j+2]);group.c.push(c[j],c[j+1],c[j+2]);
  }
  for(const [width,{p,c}] of groups){
   const geom=new LineSegmentsGeometry();geom.setPositions(p);geom.setColors(c);
   const o=new LineSegments2(geom,new LineMaterial({linewidth:width,vertexColors:true}));
   this.root.add(o);this.wide.push(o);
  }
 }
 private updateLines(){if(!this.lines||!this.points)return;for(const [object,owners]of [[this.lines,this.lineOwners],[this.points,this.pointOwners]] as const){const colors=object.geometry.getAttribute('color'),indices:number[]=[];const cache=new Map<number,any>();for(let i=0;i<owners.length;i++){const owner=owners[i],s=this.lineSources[owner],layer=this.doc?.layers[s.layer];if(layer?.isVisible===false||layer?.isFrozen)continue;indices.push(i);let color=cache.get(owner);if(!color){color=new T.Color(resolveCadColor(this.lineStyle(s),this.doc));cache.set(owner,color);}colors.setXYZ(i,color.r,color.g,color.b);}object.geometry.setIndex(indices);object.visible=this.isolated===undefined&&indices.length>0&&(object!==this.points||this.showPoints);colors.needsUpdate=true;}this.widen();}
 private appearance(i:number):Appearance{const a=this.overrides.get(i)??{mode:this.mode,opacity:this.opacity},source=this.projectStyles.get(String(this.surfaces[i].entity.mxProjectId));const v=this.visual.get(String(this.surfaces[i].entity.mxProjectId??''));
 return {mode:v?.mode==='gloss'?'shaded':v?.mode??a.mode,shine:v?.shine,grid:v?.mode==='edges',color:a.color===null?undefined:a.color??source?.color??this.tint,opacity:v?.alpha!==undefined?1-v.alpha/100:(this.surfaces[i].entity.opacity??1)*(source?.opacity??1)*(a.mode==='transparent'?a.opacity:1)};}
 private clearRepresent(){this.faceMesh=undefined;this.edgeLines=undefined;this.edgeOwners=[];for(const o of [...this.drawGroup.children])this.drawGroup.remove(o);for(const g of this.geometries)g.dispose();for(const m of [...this.materials,...this.materialCache.values()])m.dispose();this.geometries=[];this.materials=[];this.materialCache.clear();}
 private ensureRepresentation(){if(this.faceMesh)return;const g=new T.BufferGeometry();g.setAttribute('position',this.sharedPosition);g.setAttribute('normal',this.sharedNormal);g.setAttribute('color',this.sharedColor);this.faceMesh=new T.Mesh(g,[]);this.drawGroup.add(this.faceMesh);this.geometries.push(g);
  const positions=new Float32Array(this.edges.length*6),colors=new Float32Array(this.edges.length*6);this.edgeOwners=[];this.edges.forEach((e,i)=>{positions.set([e.a.x,e.a.y,e.a.z??0,e.b.x,e.b.y,e.b.z??0],i*6);this.edgeOwners.push(e.owner,e.owner);});const edgeGeometry=new T.BufferGeometry();edgeGeometry.setAttribute('position',new T.BufferAttribute(positions,3));edgeGeometry.setAttribute('color',new T.BufferAttribute(colors,3));const material=new T.LineBasicMaterial({vertexColors:true,depthTest:true});this.edgeLines=new T.LineSegments(edgeGeometry,material);this.drawGroup.add(this.edgeLines);this.geometries.push(edgeGeometry);this.materials.push(material);
 }
 private represent(){if(!this.sharedPosition)return;this.ensureRepresentation();const groups=new Map<string,{appearance:Appearance;indices:number[]}>();this.surfaces.forEach((_s,i)=>{if(!this.visible(i))return;const a=this.appearance(i),key=a.mode+':'+a.opacity+':'+a.shine;let group=groups.get(key);if(!group){group={appearance:a,indices:[]};groups.set(key,group);}const r=this.ranges[i];for(let j=r.start;j<r.start+r.count;j++)group.indices.push(j);});
  const allIndices:number[]=[],materials:any[]=[];const geometry=this.faceMesh.geometry;geometry.clearGroups();for(const [key,{appearance:a,indices}]of groups){if(a.mode==='wire')continue;let m=this.materialCache.get(key);if(!m){if(a.mode==='hidden')m=new T.MeshBasicMaterial({color:this.light?'#f4f5f7':'#111d31',side:T.DoubleSide,polygonOffset:true,polygonOffsetFactor:1,polygonOffsetUnits:1});else m=new T.MeshStandardMaterial({vertexColors:true,flatShading:true,side:T.DoubleSide,roughness:.95-.0086*(a.shine??23),metalness:.0032*(a.shine??0),transparent:a.opacity<1,opacity:a.opacity,depthWrite:a.opacity>=1,polygonOffset:a.mode==='edges',polygonOffsetFactor:1,polygonOffsetUnits:1});this.materialCache.set(key,m);}if(a.mode==='hidden')m.color.set(this.light?'#f4f5f7':'#111d31');geometry.addGroup(allIndices.length,indices.length,materials.length);materials.push(m);for(const index of indices)allIndices.push(index);}geometry.setIndex(allIndices);this.faceMesh.material=materials;this.faceMesh.visible=allIndices.length>0;
  const lineIndices:number[]=[],edgeColors=this.edgeLines.geometry.getAttribute('color'),cos=Math.cos(this.angle*Math.PI/180),colorCache=new Map<number,any>();this.edges.forEach((e,i)=>{const owner=e.owners.find(j=>this.visible(j));if(owner===undefined)return;const a=this.appearance(owner),boundary=e.owners.length!==2||e.owners.some(j=>!this.visible(j)),crease=e.other?Math.abs(e.n.x*e.other.x+e.n.y*e.other.y+(e.n.z??0)*(e.other.z??0))<cos:true;if(a.mode!=='wire'&&a.mode!=='hidden'&&a.mode!=='edges')return;if(!a.grid&&a.mode!=='wire'&&!boundary&&!crease)return;lineIndices.push(i*2,i*2+1);this.edgeOwners[i*2]=owner;this.edgeOwners[i*2+1]=owner;let color=colorCache.get(owner);if(!color){color=new T.Color(a.grid?'#162b43':a.color??resolveCadColor(this.style(this.surfaces[owner]),this.doc,{colorMode:'source'}));colorCache.set(owner,color);}edgeColors.setXYZ(i*2,color.r,color.g,color.b);edgeColors.setXYZ(i*2+1,color.r,color.g,color.b);});this.edgeLines.geometry.setIndex(lineIndices);this.edgeLines.visible=lineIndices.length>0;edgeColors.needsUpdate=true;this.queueDraw();
 }

 private hit(x:number,y:number){const r=this.canvas.getBoundingClientRect();if(x<r.left||x>r.right||y<r.top||y>r.bottom)return;this.camera.updateMatrixWorld();const ray=new T.Raycaster();ray.setFromCamera(new T.Vector2((x-r.left)/r.width*2-1,1-(y-r.top)/r.height*2),this.camera);return this.index.hit(ray.ray.origin,ray.ray.direction,i=>this.visible(i));}
 private pickLine(x:number,y:number):{shape:Shape;distance:number;point:any}|undefined{const r=this.canvas.getBoundingClientRect(),ray=new T.Raycaster();ray.params.Line.threshold=(this.camera.right-this.camera.left)/this.camera.zoom/r.width*8;ray.params.Points.threshold=ray.params.Line.threshold;ray.setFromCamera(new T.Vector2((x-r.left)/r.width*2-1,1-(y-r.top)/r.height*2),this.camera);const hit=ray.intersectObjects([this.lines,this.points]).find((h:any)=>h.object.visible);if(!hit)return;const index=hit.object===this.lines&&this.lines.geometry.index?this.lines.geometry.index.getX(hit.index??0):hit.index??0;const shape=this.lineSources[(hit.object===this.points?this.pointOwners:this.lineOwners)[index]];return shape?{shape,distance:hit.distance,point:hit.point}:undefined;}
 private solidGeometry(type: SolidType) {
  let geometry=this.draftSolidGeometries.get(type);
  if(geometry)return geometry;
  switch(type){
   case 'SPHERE': geometry=new T.SphereGeometry(1,48,32);break;
   case 'CUBE': geometry=new T.BoxGeometry(1,1,1);break;
   case 'CYLINDER': geometry=new T.CylinderGeometry(1,1,1,64).rotateX(Math.PI/2);break;
   case 'CONE': geometry=new T.ConeGeometry(1,1,64).rotateX(Math.PI/2);break;
  }
  this.draftSolidGeometries.set(type,geometry);
  return geometry;
 }
 setDraftGeometry(solids: DraftSolid[], bounds?: DraftBounds, recenter=false) {
  if(!this.doc && bounds && (recenter || !this.draftBounds)){
   const {min,max}=bounds;
   this.origin={x:(min.x+max.x)/2,y:(min.y+max.y)/2,z:(min.z+max.z)/2};
  }
  this.draftBounds=bounds;
  const signature=JSON.stringify([this.origin,solids]);
  if(signature===this.draftSolidSignature)return;
  this.draftSolidSignature=signature;
  for (const mesh of this.draftSolidGroup.children) mesh.material.dispose();
  this.draftSolidGroup.clear();
  for (const {id,type,center,dimensions,color} of solids) {
   // Light in camera coordinates keeps the gradient legible from every view.
   const material = new T.ShaderMaterial({
    uniforms:{baseColor:{value:new T.Color(color)}},
    vertexShader:`
     varying vec3 solidNormal;
     void main() {
      solidNormal = normalize(normalMatrix * normal);
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
     }
    `,
    fragmentShader:`
     uniform vec3 baseColor;
     varying vec3 solidNormal;
     void main() {
      vec3 normal = normalize(solidNormal);
      float light = max(dot(normal, normalize(vec3(-0.55, 0.65, 0.9))), 0.0);
      vec3 shaded = mix(0.24 * baseColor, baseColor, light);
      vec3 lit = mix(shaded, vec3(1.0), 0.27 * pow(light, 4.0));
      gl_FragColor = vec4(lit, 1.0);
      #include <colorspace_fragment>
     }
    `
   });
   const mesh = new T.Mesh(this.solidGeometry(type),material);
   mesh.userData.draftSolidId = id;
   mesh.position.set(center.x-this.origin.x,center.y-this.origin.y,center.z-this.origin.z);
   mesh.scale.set(dimensions.x,dimensions.y,dimensions.z);
   this.draftSolidGroup.add(mesh);
  }
  this.queueDraw();
 }
 pickDraftSolid(x:number,y:number):string|undefined {
  if(!this.draftSolidGroup.children.length)return;
  const bounds=this.canvas.getBoundingClientRect(),ray=new T.Raycaster();
  this.camera.updateMatrixWorld();
  ray.setFromCamera(new T.Vector2((x-bounds.left)/bounds.width*2-1,1-(y-bounds.top)/bounds.height*2),this.camera);
  this.draftSolidGroup.updateMatrixWorld(true);
  const hit=ray.intersectObjects(this.draftSolidGroup.children,false)[0];
  if(!hit)return;
  const cadHit=this.hit(x,y);
  if(!cadHit || hit.distance<=cadHit.distance)return hit.object.userData.draftSolidId;
 }
 draftProject(p:{x:number;y:number;z:number}){return draftProjection(this.camera,this.canvas,[this.origin.x,this.origin.y,this.origin.z],p,false);}
 draftCapture(x:number,y:number,mode:string,z:number){
  if(mode==='face'){
   const hit=this.hit(x,y);
   if(!hit)return;
   return {x:hit.point.x+this.origin.x,y:hit.point.y+this.origin.y,z:(hit.point.z??0)+this.origin.z};
  }
  return draftCapture(this.camera,this.canvas,this.scene,[this.origin.x,this.origin.y,this.origin.z],x,y,mode,z);
 }
 cursorPoint(x:number,y:number){const hit=this.hit(x,y);return hit?{x:hit.point.x+this.origin.x,y:hit.point.y+this.origin.y,z:(hit.point.z??0)+this.origin.z}:undefined;}
 private highlight(){if(this.selectionObject){this.root.remove(this.selectionObject);this.selectionObject.geometry.dispose();this.selectionObject.material.dispose();this.selectionObject=undefined;}if(this.selected===undefined)return;const r=this.ranges[this.selected],g=new T.BufferGeometry();g.setAttribute('position',new T.BufferAttribute(this.positions.slice(r.start*3,(r.start+r.count)*3),3));g.setIndex(Array.from({length:r.count},(_,i)=>i));const m=new T.MeshBasicMaterial({color:selectionColor,transparent:true,opacity:.4,side:T.DoubleSide,depthTest:false});this.selectionObject=new T.Mesh(g,m);this.selectionObject.renderOrder=100;this.root.add(this.selectionObject);}
 private selectionDetail(){
  const selected=this.selected;
  const surface=selected===undefined?undefined:this.surfaces[selected];
  this.detail.replaceChildren();
  (this.panel.querySelector('#surface-fit-selection') as HTMLButtonElement).disabled=!surface;
  (this.panel.querySelector('#surface-isolate') as HTMLInputElement).disabled=!surface&&this.isolated===undefined;
  if(!surface||selected===undefined)return;
  const mode=this.appearance(selected).mode;
  const labels={wire:'Alámbrico',hidden:'Líneas ocultas',shaded:'Sólido',edges:'Aristas',transparent:'Transparente'};
  const component=this.components[selected],state=this.componentStates.get(component);
  const format=(n:number)=>n.toLocaleString('es-PE',{maximumFractionDigits:4});
  const unit=({'Metros':'m','Milímetros':'mm','Centímetros':'cm','Kilómetros':'km','Pulgadas':'in','Pies':'ft'} as Record<string,string>)[document.getElementById('prop-units')?.textContent??'']??'ud';
  const measures=this.componentMeasures(component);
  const rows=[
   ['Representación',labels[mode]],
   ['Área (Conjunto conectado)',measurementValue(measures.area,2)],
   ['Volumen',state&&!state.boundary&&!state.invalid&&!measures.incomplete?measurementValue(measures.volume,3)+' (estimado)':'Sin volumen verificable']
  ];
  const dl=document.createElement('dl');
  for(const [label,value] of rows){
   const row=document.createElement('div'),term=document.createElement('dt'),detail=document.createElement('dd');
   term.textContent=label;detail.textContent=value;row.append(term,detail);dl.append(row);
  }
  this.detail.append(dl);
 }
 private measurements=new Map<number,{area:number;volume:number;incomplete:boolean}>();
 private componentMeasures(id:number){
  const cached=this.measurements.get(id);if(cached)return cached;
  const reference=this.surfaces[id].points[0],result={area:0,volume:0,incomplete:false};
  this.surfaces.forEach((surface,index)=>{
   if(this.components[index]!==id)return;
   result.incomplete ||= !!surface.warning;
   const {triangles,points}=surface;
   for(let i=0;i<triangles.length;i+=3){
    const a=points[triangles[i]],b=points[triangles[i+1]],c=points[triangles[i+2]];
    const n=cross(a,b,c);
    result.area+=Math.hypot(n.x,n.y,n.z??0)/2;
    result.volume+=((a.x-reference.x)*n.x+(a.y-reference.y)*n.y+((a.z??0)-(reference.z??0))*(n.z??0))/6;
   }
  });
  result.volume=Math.abs(result.volume);
  this.measurements.set(id,result);return result;
 }
 getSession(){return{mode:this.mode,opacity:this.opacity,angle:this.angle,tint:this.tint??null,quality:this.quality,points:this.showPoints,overrides:[...this.overrides]};}
 restoreSession(s:any){const modes=['wire','hidden','shaded','edges','transparent'];if(!modes.includes(s.mode)||!Number.isFinite(s.opacity)||s.opacity<0||s.opacity>1||!Number.isFinite(s.angle)||s.angle<1||s.angle>90||!['auto','high','fast'].includes(s.quality)||s.tint!==null&&!/^#[0-9a-f]{6}$/i.test(s.tint)||!Array.isArray(s.overrides))throw Error('Aspecto 3D no válido.');for(const [i,a]of s.overrides)if(!Number.isInteger(i)||!this.surfaces[i]||!modes.includes(a.mode)||!Number.isFinite(a.opacity)||a.opacity<0||a.opacity>1||a.color!=null&&!/^#[0-9a-f]{6}$/i.test(a.color))throw Error('Aspecto de entidad no válido.');this.mode=s.mode;this.opacity=s.opacity;this.angle=s.angle;this.tint=s.tint??undefined;this.quality=s.quality;this.showPoints=!!s.points;this.overrides=new Map(s.overrides);for(const[id,value]of Object.entries({'surface-mode':s.mode,'surface-opacity':String(s.opacity),'surface-angle':String(s.angle),'surface-quality':s.quality,'surface-tint':s.tint??'#00ff00'}))(this.panel.querySelector('#'+id) as HTMLInputElement).value=value;(this.panel.querySelector('#surface-use-tint') as HTMLInputElement).checked=!!s.tint;(this.panel.querySelector('#surface-points') as HTMLInputElement).checked=this.showPoints;if(this.points)this.points.visible=this.showPoints;this.represent();}
 private terrain=new Map<string,SceneLayer>();
 attachDxf(layers:SceneLayer[]){
  const drawing=this.orbitBounds();
  for(const layer of layers){
   layer.align(this.getWorldOrigin());
   this.terrain.set(layer.entry.id,layer);
   this.scene.add(layer.group);
  }
  // Keep small underground works legible when the terrain extends far beyond them.
  const focus=!drawing.isEmpty()&&layers.some(layer=>{
   if(!layer.group.visible)return false;
   const b=layer.bounds();
   return b.min.x<=drawing.min.x&&b.max.x>=drawing.max.x&&
    b.min.y<=drawing.min.y&&b.max.y>=drawing.max.y&&
    b.getSize(new T.Vector3()).length()>3*drawing.getSize(new T.Vector3()).length();
  });
  if(focus&&layers.length===1)this.frameBox(drawing);
  else this.fit();
 }
 terrainMeshes(id:string){return this.terrain.get(id)?.meshes??[];}
 terrainVisible(id:string,visible:boolean){
  const layer=this.terrain.get(id);
  if(!layer)return false;
  layer.group.visible=visible;this.queueDraw();return true;
 }
 setProjectStyle(id:string,color:string|undefined,opacity:number,update=true){const terrain=this.terrain.get(id);if(terrain){terrain.style(color,opacity);this.queueDraw();return;}this.projectStyles.set(id,{color,opacity});if(update&&!this.projectAppearanceFrame)this.projectAppearanceFrame=requestAnimationFrame(()=>{this.projectAppearanceFrame=0;this.updateAppearance();});}
 refreshMeasurements(){this.selectionDetail();}
 private orbitBounds(selection=false){const box=new T.Box3(),component=this.selected===undefined?undefined:this.components[this.selected];
  for(let i=0;i<this.surfaces.length;i++)if(this.visible(i)&&(!selection||component!==undefined&&this.components[i]===component))for(const p of this.surfaces[i].points)box.expandByPoint(new T.Vector3(p.x-this.origin.x,p.y-this.origin.y,(p.z??0)-this.origin.z));
  for(const shape of this.lineSources)if(this.isolated===undefined&&shape.entity?.isVisible!==false&&this.doc?.layers[shape.layer]?.isVisible!==false&&!this.doc?.layers[shape.layer]?.isFrozen&&(!selection||shape===this.selectedShape))for(const p of shape.points)box.expandByPoint(new T.Vector3(p.x-this.origin.x,p.y-this.origin.y,(p.z??0)-this.origin.z));
  if(!selection){
   box.union(new T.Box3().setFromObject(this.draftSolidGroup));
   for(const layer of this.terrain.values())if(layer.group.visible)box.union(layer.bounds());
  }
  return box;
 }
 private orbitSelection(){const box=this.orbitBounds(true);return box.isEmpty()?undefined:box.getCenter(new T.Vector3());}
 private orbitHit(x:number,y:number){const face=this.hit(x,y),line=this.pickLine(x,y);const r=this.canvas.getBoundingClientRect(),ray=new T.Raycaster();ray.setFromCamera(new T.Vector2((x-r.left)/r.width*2-1,1-(y-r.top)/r.height*2),this.camera);this.draftSolidGroup.updateMatrixWorld(true);const solid=ray.intersectObjects(this.draftSolidGroup.children,false)[0];const hits=[face,line,solid].filter(Boolean).sort((a,b)=>a!.distance-b!.distance);const p=hits[0]?.point;return p?new T.Vector3(p.x,p.y,p.z??0):undefined;}
 getWorldOrigin(){return [this.origin.x,this.origin.y,this.origin.z];}
 getState(){return {orbitPivot:this.orbitNavigation.snapshot(),left:this.camera.left,right:this.camera.right,top:this.camera.top,bottom:this.camera.bottom,near:this.camera.near,far:this.camera.far,up:this.camera.up.toArray(),position:this.camera.position.toArray(),target:this.orbit.target.toArray(),zoom:this.camera.zoom};}
 setState(s:{position:number[];target:number[];zoom:number;[key:string]:any}){if(s.up)this.camera.up.fromArray(s.up);for(const key of ['left','right','top','bottom','near','far'])if(Number.isFinite(s[key]))this.camera[key]=s[key];this.camera.position.fromArray(s.position);this.orbit.target.fromArray(s.target);this.camera.zoom=s.zoom;this.camera.updateProjectionMatrix();this.orbit.update();this.orbitNavigation.restore(s.orbitPivot);this.queueDraw();}
 setInteractionMode(mode:'select'|'pan'|'orbit'){this.action=mode;this.orbitNavigation.setMode(mode);this.orbit.mouseButtons.LEFT=mode==='pan'?T.MOUSE.PAN:mode==='select'?null:T.MOUSE.ROTATE;}
 preset(view:string){const directions:Record<string,number[]>={top:[0,0,1],front:[0,-1,0],side:[1,0,0],iso:[1,-1,.8]},d=directions[view]??directions.iso;this.camera.position.set(...d).normalize().multiplyScalar(this.radius()*3);this.camera.up.set(0,0,1);if(view==='top')this.camera.up.set(0,1,0);this.orbit.target.set(0,0,0);this.fit();}
 private radius(){let radius=1;if(this.draftBounds){
  const {min,max}=this.draftBounds;
  radius=Math.max(radius,Math.hypot(...(['x','y','z'] as const).map(axis=>Math.max(Math.abs(min[axis]-this.origin[axis]),Math.abs(max[axis]-this.origin[axis])))));
 }for(let i=0;i<this.positions.length;i+=3)radius=Math.max(radius,Math.hypot(this.positions[i],this.positions[i+1],this.positions[i+2]));if(this.lines?.geometry.boundingSphere===null)this.lines.geometry.computeBoundingSphere();if(this.points?.geometry.boundingSphere===null)this.points.geometry.computeBoundingSphere();return Math.max(radius,this.lines?.geometry.boundingSphere?.radius??0,this.points?.geometry.boundingSphere?.radius??0);}
 fit(){if(this.terrain.size){const box=this.orbitBounds();if(!box.isEmpty())return this.frameBox(box);}const radius=this.radius();this.camera.near=Math.max(radius/10000,.001);this.camera.far=radius*100;this.camera.zoom=1;const aspect=this.host.clientWidth/Math.max(this.host.clientHeight,1);const h=radius*1.15/Math.min(aspect,1);this.camera.left=-h*aspect;this.camera.right=h*aspect;this.camera.top=h;this.camera.bottom=-h;this.camera.updateProjectionMatrix();this.orbit.target.set(0,0,0);if(this.camera.position.length()<radius*2)this.camera.position.normalize().multiplyScalar(radius*3);this.orbit.update();this.orbitNavigation.framed();this.queueDraw();}
 fitFile(id:string){const box=this.terrain.get(id)?.bounds()??new T.Box3();for(const s of [...this.surfaces,...this.lineSources])if(s.entity?.mxProjectId===id)for(const p of s.points)box.expandByPoint(new T.Vector3(p.x-this.origin.x,p.y-this.origin.y,(p.z??0)-this.origin.z));if(box.isEmpty()){this.fit();return;}this.frameBox(box);}
 private frameBox(box:any){const center=box.getCenter(new T.Vector3()),radius=Math.max(box.getSize(new T.Vector3()).length()/2,.001),direction=this.camera.position.clone().sub(this.orbit.target).normalize();this.camera.near=Math.max(radius/10000,.001);this.camera.far=radius*100;this.orbit.target.copy(center);this.camera.position.copy(center).addScaledVector(direction,radius*3);const aspect=this.host.clientWidth/this.host.clientHeight,h=radius*1.15/Math.min(aspect,1);this.camera.left=-h*aspect;this.camera.right=h*aspect;this.camera.top=h;this.camera.bottom=-h;this.camera.zoom=1;this.camera.updateProjectionMatrix();this.orbit.update();this.queueDraw();}
 fitSelection(){if(this.selected===undefined)return;const root=this.components[this.selected],box=new T.Box3();for(let i=0;i<this.surfaces.length;i++)if(this.components[i]===root)for(const p of this.surfaces[i].points)box.expandByPoint(new T.Vector3(p.x-this.origin.x,p.y-this.origin.y,(p.z??0)-this.origin.z));if(box.isEmpty())return;const center=box.getCenter(new T.Vector3()),radius=Math.max(box.getSize(new T.Vector3()).length()/2,.001),direction=this.camera.position.clone().sub(this.orbit.target).normalize();this.orbit.target.copy(center);this.camera.position.copy(center).addScaledVector(direction,radius*3);const aspect=this.host.clientWidth/this.host.clientHeight,h=radius*1.15/Math.min(aspect,1);this.camera.left=-h*aspect;this.camera.right=h*aspect;this.camera.top=h;this.camera.bottom=-h;this.camera.zoom=1;this.camera.updateProjectionMatrix();this.orbit.update();this.queueDraw();}
 zoom(f:number){this.camera.zoom=Math.max(1e-8,Math.min(1e8,this.camera.zoom*f));this.camera.updateProjectionMatrix();this.queueDraw();}
 zoomWindow(b:{x:number;y:number;width:number;height:number}){const r=this.canvas.getBoundingClientRect(),x=(b.x+b.width/2)/r.width*2-1,y=1-(b.y+b.height/2)/r.height*2,p=new T.Vector3(x,y,0).unproject(this.camera),offset=p.sub(this.orbit.target);this.camera.position.add(offset);this.orbit.target.add(offset);this.zoom(Math.min(r.width/b.width,r.height/b.height));this.orbit.update();}
 background(light:boolean){this.light=light;this.scene.background=new T.Color(light?'#f4f5f7':'#111d31');if(this.doc)this.represent();else this.queueDraw();}
 resize(){const w=this.host.clientWidth,h=this.host.clientHeight;if(!w||!h)return;this.renderer.setSize(w,h,false);const half=(this.camera.top-this.camera.bottom)/2;this.camera.left=-half*w/h;this.camera.right=half*w/h;this.camera.updateProjectionMatrix();this.queueDraw();}
 escape(){this.orbitNavigation.escape();this.selectedShape=undefined;if(this.isolated!==undefined){this.isolated=undefined;(this.panel.querySelector('#surface-isolate') as HTMLInputElement).checked=false;this.updateLines();this.represent();}this.selected=undefined;this.highlight();this.mark();this.pointer=undefined;this.selectionDetail();this.queueDraw();}
 private queueDraw(){if(!this.frame&&!this.destroyed)this.frame=requestAnimationFrame(()=>{this.frame=0;this.draw(false);});}
 private applyQuality(full=false){const ratio=renderPixelRatio(devicePixelRatio||1,full?'high':this.quality,this.moving);if(this.renderer.getPixelRatio()!==ratio)this.renderer.setPixelRatio(ratio);this.metrics.pixelRatio=ratio;}
 private interaction(){clearTimeout(this.settle);this.moving=true;this.applyQuality();this.queueDraw();}
 private finishInteraction(){clearTimeout(this.settle);this.settle=window.setTimeout(()=>{this.settle=0;this.moving=false;this.applyQuality();this.queueDraw();},160);}
 draw(full=true){this.applyQuality(full);const started=performance.now();if(this.frame){cancelAnimationFrame(this.frame);this.frame=0;}if(this.destroyed||!this.host.clientWidth||!this.host.clientHeight)return;this.renderer.render(this.scene,this.camera);this.orbitNavigation?.draw();this.metrics.frames++;this.metrics.lastFrameMs=performance.now()-started;this.metrics.drawCalls=this.renderer.info.render.calls;const inverse=this.camera.quaternion.clone().invert(),axes:any={};for(const [key,v]of [['x',[1,0,0]],['y',[0,1,0]],['z',[0,0,1]]] as const){const p=new T.Vector3(...v).applyQuaternion(inverse);axes[key]={x:p.x,y:p.y};}this.host.parentElement?.dispatchEvent(new CustomEvent('mx:axes',{detail:axes}));}
 private release(){for(const layer of this.terrain.values())layer.dispose();this.terrain.clear();this.clearWide();this.selectedShape=undefined;this.selected=undefined;this.highlight();this.mark();this.clearRepresent();for(const o of [this.lines,this.points])if(o){o.geometry.dispose();o.material.dispose();this.root.remove(o);}this.lines=undefined;this.points=undefined;this.ranges=[];this.edges=[];this.edgeCache.clear();this.index=new TriangleIndex([]);this.sharedPosition=undefined;this.sharedNormal=undefined;this.sharedColor=undefined;}
 destroy(){cancelAnimationFrame(this.projectAppearanceFrame);clearTimeout(this.settle);this.destroyed=true;if(this.frame)cancelAnimationFrame(this.frame);this.release();for(const mesh of this.draftSolidGroup.children)mesh.material.dispose();for(const geometry of this.draftSolidGeometries.values())geometry.dispose();this.orbitNavigation.dispose();this.orbit.dispose();this.observer.disconnect();this.renderer.dispose();this.renderer.forceContextLoss();this.canvas.remove();this.panel.remove();this.propertiesButton.remove();}
}
