import {selectionColor} from './selection-style.ts';
import {measurementNumber,measurementValue,displayUnit,inputToSource,measurementFactor,measurementUnitCode,measurementSource,unitKey,unitDefinitions} from './measurement-units';
import type {CadEntity} from './vendor/cad/core/types';
import {defaultDrawingColor, isDraftSolid, isRoundSolid, draftLabels, draftPaths, draftSize, draftPolygonArea, validateDraftGeometry, draftStore, draftSource, writeScopeDxf, lineweights, type DraftType, type DraftFile, type DraftPoint, type DraftEntity, type DxfSource} from './drafting-data';

type ScreenPoint = {x:number; y:number};
type SnapMode = 'point' | 'line' | 'face';
type Adapter = {
 capture(x:number,y:number,mode:string,z:number):DraftPoint|undefined;
 project(point:DraftPoint):ScreenPoint|undefined;
 solidOnCanvas():boolean;
 pickSolid(point:ScreenPoint):string|undefined;
 enabled():boolean;
 otherFiles():string[];
 cadSources(scope:string,selected:ReadonlySet<CadEntity>,inFrame:(points:ScreenPoint[])=>boolean):{sources:DxfSource[];warnings:string[]};
 selectCad(point:ScreenPoint,additive?:boolean):void;
 deleteSessionSelection():boolean;
 cadShapes():{entity:CadEntity;points:DraftPoint[];closed:boolean}[];
};
type Ellipse = {center:ScreenPoint; rx:number; ry:number};
type Projected = {file:DraftFile; entity:DraftEntity; points:ScreenPoint[]; world:DraftPoint[]; node:SVGElement; ellipse?:Ellipse};
type Rect = {left:number; top:number; right:number; bottom:number};
const snapLabels = {point:'Puntos y vértices', line:'Líneas y aristas', face:'Caras'};
const ns = 'http://www.w3.org/2000/svg';
const byId = <T extends HTMLElement = HTMLElement>(id:string) => document.getElementById(id) as T;
const inside = (p:ScreenPoint,r:Rect) => p.x>=r.left && p.x<=r.right && p.y>=r.top && p.y<=r.bottom;
const rectangle = (a:ScreenPoint,b:ScreenPoint):Rect => ({
 left:Math.min(a.x,b.x), right:Math.max(a.x,b.x), top:Math.min(a.y,b.y), bottom:Math.max(a.y,b.y)
});

function crosses(points:ScreenPoint[],r:Rect):boolean {
 if (points.some(p=>inside(p,r))) return true;
 if (points.length>2) return points.slice(1).some((point,i)=>crosses([points[i],point],r));
 if (points.length!==2) return false;
 const [a,b] = points;
 const dx=b.x-a.x,dy=b.y-a.y;
 for (const x of [r.left,r.right]) {
  const t=(x-a.x)/dx;
  if(t>=0&&t<=1&&inside({x,y:a.y+dy*t},r))return true;
 }
 for (const y of [r.top,r.bottom]) {
  const t=(y-a.y)/dy;
  if(t>=0&&t<=1&&inside({x:a.x+dx*t,y},r))return true;
 }
 return false;
}

function intersectsDraft(item:Projected, rect:Rect) {
 const ellipse=item.ellipse;
 if (!ellipse) return crosses(item.points,rect);
 const {center,rx,ry}=ellipse;
 const x=Math.max(rect.left,Math.min(rect.right,center.x));
 const y=Math.max(rect.top,Math.min(rect.bottom,center.y));
 return Math.hypot((center.x-x)/rx,(center.y-y)/ry)<=1;
}

function polygonIntersects(points:ScreenPoint[],r:Rect) {
 if(points.length<=2)return crosses(points,r);
 if(points.some((p,i)=>crosses([p,points[(i+1)%points.length]],r)))return true;
 let enclosed=false;
 for(let i=0,j=points.length-1;i<points.length;j=i++){
  const a=points[i],b=points[j];
  if((a.y>r.top)!==(b.y>r.top)&&r.left<(b.x-a.x)*(r.top-a.y)/(b.y-a.y)+a.x)enclosed=!enclosed;
 }
 return enclosed;
}

function segmentParameter(p:ScreenPoint,a:ScreenPoint,b:ScreenPoint) {
 const dx=b.x-a.x,dy=b.y-a.y;
 return Math.max(0,Math.min(1,((p.x-a.x)*dx+(p.y-a.y)*dy)/(dx*dx+dy*dy||1)));
}

export function installDrafting(adapter:Adapter) {
 const viewport=byId('viewport'),shell=document.querySelector('.shell')!;
 const geometry=document.createElementNS(ns,'svg'),overlay=document.createElementNS(ns,'svg');
 geometry.classList.add('draft-overlay');overlay.classList.add('draft-overlay','draft-aids');
 viewport.append(geometry,overlay);
 const tree=document.createElement('section');tree.id='drawing-files';document.querySelector('.sidebar')!.append(tree);
 const props=document.createElement('section');props.id='draft-properties';document.querySelector('.properties')!.insertBefore(props,byId('project-properties'));
 const snapMenu=document.createElement('div');snapMenu.className='draft-snap-menu';
 snapMenu.setAttribute('role','group');snapMenu.setAttribute('aria-label','Snap');
 const pointButton=byId('snap-point'),lineButton=byId('snap-line'),heading=pointButton.previousElementSibling!;
 heading.remove();document.querySelector('.cad-dock')!.prepend(snapMenu);
 pointButton.classList.remove('cad-edit-command');lineButton.classList.remove('cad-edit-command');
 pointButton.textContent='Snap punto';lineButton.textContent='Snap línea';
 const faceButton=document.createElement('button');
 faceButton.id='draft-snap-face';faceButton.className='dock-button';faceButton.type='button';
 faceButton.textContent='Snap cara';faceButton.title=snapLabels.face;faceButton.setAttribute('aria-pressed','false');
 faceButton.onclick=()=>faceButton.setAttribute('aria-pressed',String(faceButton.getAttribute('aria-pressed')!=='true'));
 const buttons={point:pointButton,line:lineButton,face:faceButton};
 const modes=new Set<SnapMode>();
 let automaticPoint=false;
 const pressed=(kind:SnapMode)=>buttons[kind].getAttribute('aria-pressed')==='true';
 function clearAutomaticPoint(){
  if(!automaticPoint)return;
  automaticPoint=false;
  if(pressed('point'))pointButton.click();
 }
 function activateDefaultPoint(){
  if(Object.keys(buttons).some(kind=>pressed(kind as SnapMode)))return;
  pointButton.click();
  automaticPoint=pressed('point');
 }
 pointButton.addEventListener('click',()=>{automaticPoint=false;});
 for(const kind of ['line','face'] as const){
  buttons[kind].addEventListener('click',()=>{if(pressed(kind))clearAutomaticPoint();});
 }
 for(const kind of Object.keys(buttons) as SnapMode[]){
  const button=buttons[kind];button.title=snapLabels[kind];snapMenu.append(button);
  const sync=()=>{if(button.getAttribute('aria-pressed')==='true')modes.add(kind);else modes.delete(kind);hint();queue();};
  if(button.getAttribute('aria-pressed')==='true')modes.add(kind);
  new MutationObserver(sync).observe(button,{attributes:true,attributeFilter:['aria-pressed']});
 }
 const history=document.createElement('div');history.className='draft-history';history.innerHTML='<button class="dock-button" id="draft-undo" title="Deshacer dibujo">Deshacer</button><button class="dock-button" id="draft-redo" title="Rehacer dibujo">Rehacer</button>';snapMenu.after(history);
 const dialog=document.createElement('dialog');dialog.id='draft-coordinates';
 dialog.innerHTML='<form><h2>Crear por coordenadas del dibujo</h2><p>Este = X · Norte = Y · Elevación = Z</p><label id="draft-figure-label">Figura <select id="draft-figure"></select></label><label id="draft-circle-method-label" hidden>Trazar circunferencia por <select id="draft-circle-method"><option value="radius">Centro y radio</option><option value="diameter">Centro y diámetro</option><option value="edge">Centro y punto del borde</option></select></label><div id="draft-coordinate-fields"></div><p id="draft-error" role="alert"></p><button type="submit">Crear</button><button type="button" id="draft-cancel">Cancelar</button></form>';
 const exportDialog=document.createElement('dialog');exportDialog.className='save-dialog';
 exportDialog.innerHTML='<form method="dialog"><h2></h2><p></p><ul></ul><button value="cancel">Cancelar</button><button value="export">Descargar DXF</button></form>';
 document.body.append(dialog,exportDialog);
 let mode:'select'|DraftType='select',pending:DraftPoint|undefined,cursor:ScreenPoint|undefined;
 let polygon:DraftPoint[]=[];
 const finishButton=byId<HTMLButtonElement>('draft-finish-polygon');
 let originPick:((point?:DraftPoint)=>void)|undefined;
 let down:{point:ScreenPoint; id:number; modify:boolean; remove:boolean}|undefined;
 let frame=0,dirty=true,lastProjection='',projected:Projected[]=[];
 const cells=new Map<string,Projected[]>(),wide:Projected[]=[];
 const selected=new Set<DraftEntity>();
 const cadSelection=new Map<CadEntity,{points:DraftPoint[];closed:boolean}[]>();
 const undo:{apply():void; revert():void}[]=[],redo:typeof undo=[];
 const defaults={color:defaultDrawingColor,lineweight:25,markerSize:8};
 const active=()=>draftStore.files.find(f=>f.id===draftStore.activeId);
 let planeSource=0;const elevation=()=>planeSource;
 const command=()=>byId('cad-command');
 const hint=()=>{
  finishButton.hidden=mode!=='POLYGON'||polygon.length<3;
  if(originPick){command().textContent='Haz clic en el dibujo para indicar el punto · Esc regresa al formulario';return;}
  if(mode==='select')return;
  const step=mode==='POLYGON' ? `Vértice ${polygon.length+1} · Clic derecho o Enter para cerrar`
   : mode==='POINT' ? 'Marca el punto'
   : pending && isRoundSolid(mode) ? 'Marca el radio · Altura inicial igual al diámetro en XY'
   : pending ? 'Marca el extremo o el borde' : 'Marca el inicio o el centro';
  command().textContent=`${draftLabels[mode]} · ${step} · ${active()?.name??'Archivo de dibujo nuevo'} · ${modes.size?[...modes].map(k=>snapLabels[k]).join(', '):`Plano XY, Z = ${elevation()}`} · Esc cancela`;
 };
 function changed() {
  dirty=true;renderTree();queue();
  byId<HTMLButtonElement>('draft-undo').disabled=!undo.length;
  byId<HTMLButtonElement>('draft-redo').disabled=!redo.length;
  viewport.dispatchEvent(new CustomEvent('mx:draftchange',{bubbles:true}));
 }
 function edit(apply:()=>void,revert:()=>void) {
  apply();undo.push({apply,revert});redo.length=0;changed();
 }
 function replay(from:typeof undo,to:typeof undo,action:'apply'|'revert') {
  const change=from.pop();if(!change)return;
  change[action]();to.push(change);selected.clear();showProperties();changed();
 }
 byId('draft-undo').onclick=()=>replay(undo,redo,'revert');
 byId('draft-redo').onclick=()=>replay(redo,undo,'apply');
 function newFile() {
  const f={id:crypto.randomUUID(),name:`Dibujo ${draftStore.files.length+1}.dxf`,visible:true,entities:[],units:measurementUnitCode()};
  draftStore.files.push(f);draftStore.activeId=f.id;
  return f;
 }
 function ensure() {
  const f=active()??draftStore.files[0]??newFile();
  draftStore.activeId=f.id;
  return f;
 }
 function renderTree() {
  tree.replaceChildren();
  const heading=document.createElement('h3');heading.textContent='Archivos de dibujo';tree.append(heading);
  for(const f of draftStore.files){
   const row=document.createElement('div'),check=document.createElement('input'),button=document.createElement('button');
   check.type='checkbox';check.checked=f.visible;check.setAttribute('aria-label',`Mostrar ${f.name}`);
   check.onchange=()=>{f.visible=check.checked;if(!f.visible)f.entities.forEach(e=>selected.delete(e));showProperties();changed();};
   button.textContent=`${f.id===draftStore.activeId?'Activo · ':''}${f.name} (${f.entities.length})`;
   button.setAttribute('aria-pressed',String(f.id===draftStore.activeId));
   button.onclick=()=>{
    draftStore.activeId=f.id;selected.clear();cadSelection.clear();props.replaceChildren();openProperties();
    const title=document.createElement('h3'),name=document.createElement('input'),save=document.createElement('button');
    title.textContent='Archivo de dibujo';name.value=f.name;name.setAttribute('aria-label','Nombre del archivo de dibujo');
    name.onchange=()=>{f.name=name.value.trim().slice(0,255)||f.name;changed();hint();};
    save.id='draft-file-download';save.textContent='Descargar DXF';save.onclick=()=>download([draftSource(f)],f.name);
    const unitLabel=document.createElement('label'),unit=document.createElement('select'),assign=document.createElement('button');unitLabel.textContent='Unidades originales del dibujo ';unit.add(new Option('Sin declarar','0'));for(const[k,u]of Object.entries(unitDefinitions))unit.add(new Option(u.label,String(({m:6,cm:5,mm:4,km:7,ft:2,in:1} as Record<string,number>)[k])));unit.value=String(f.units??0);unit.setAttribute('aria-label','Unidades del archivo de dibujo');assign.textContent='Asignar unidades (sin escalar)';assign.onclick=()=>{f.units=Number(unit.value);changed();window.dispatchEvent(new Event('mx:unitschange'));};unitLabel.append(unit);props.append(title,name,unitLabel,assign,save);appendStyles([]);changed();hint();
   };
   row.append(check,button);tree.append(row);
  }
 }
 function openProperties() {
  viewport.dispatchEvent(new CustomEvent('mx:draftselect'));
  shell.classList.add('has-selection');shell.classList.remove('right-collapsed');byId('expand-right').hidden=true;
 }
 function appendStyles(entities:DraftEntity[]) {
  function field<K extends keyof typeof defaults>(key:K,title:string,targets:DraftEntity[]) {
   const label=document.createElement('label');
   label.textContent=title+' ';
   const values=new Set(targets.map(e=>e[key]??({color:'#ffbf35',lineweight:25,markerSize:8})[key]));
   const common=values.size===1?[...values][0]:defaults[key];
   const input=key==='lineweight'?document.createElement('select'):document.createElement('input');
   if(input instanceof HTMLSelectElement){
    for(const weight of lineweights){const option=document.createElement('option');option.value=String(weight);option.textContent=(weight/100).toFixed(2)+' mm';input.append(option);}
   }else{
    input.type=key==='color'?'color':'number';
    if(key==='markerSize'){input.min='1';input.max='64';input.step='1';}
   }
   input.value=String(common);
   input.onchange=()=>{
    if(!input.checkValidity()||input.value==='')return;
    const value=(key==='color'?input.value:Number(input.value)) as typeof defaults[K];
    if(!entities.length){defaults[key]=value;return;}
    const old=targets.map(e=>e[key]);
    edit(()=>targets.forEach(e=>{Object.assign(e,{[key]:value});}),()=>targets.forEach((e,i)=>{if(old[i]===undefined)delete e[key];else Object.assign(e,{[key]:old[i]});}));
    showProperties();
   };
   label.append(input);if(values.size>1)label.append(' · Valores distintos');props.append(label);
  }
  field('color','Color',entities);
  if(!entities.length||entities.some(e=>e.type!=='POINT'))field('lineweight','Grosor CAD (mm de impresión)',entities.filter(e=>e.type!=='POINT'));
  if(!entities.length||entities.some(e=>e.type==='POINT'))field('markerSize','Diámetro del punto (px, solo visor)',entities.filter(e=>e.type==='POINT'));
 }
 function showProperties() {
  props.replaceChildren();if(!selected.size&&!cadSelection.size)return;
  if(cadSelection.size){
   shell.classList.add('has-selection');shell.classList.remove('right-collapsed');byId('expand-right').hidden=true;
   const heading=document.createElement('h3');heading.textContent=`${cadSelection.size+selected.size} entidades`;props.append(heading);
   for(const [label,values] of [
    ['Tipos',new Set([...cadSelection.keys()].map(e=>e.type))],
    ['Capas',new Set([...cadSelection.keys()].map(e=>e.layer??'0'))]
   ] as const){
    const p=document.createElement('p');p.textContent=label+' · '+(values.size===1?[...values][0]:'Valores distintos');props.append(p);
   }
   if(selected.size)appendStyles([...selected]);
   return;
  }
  openProperties();
  const entities=[...selected],entity=entities[0],heading=document.createElement('h3');
  heading.textContent=selected.size>1?`${selected.size} entidades`:draftLabels[entity.type];
  props.append(heading);
  if(selected.size===1){
   const pre=document.createElement('pre');
   pre.textContent='Unidades de visualización: '+displayUnit()+'\n'+entity.points.map((p,i)=>`${i+1}: Este ${measurementNumber(p.x,1,false)}\nNorte ${measurementNumber(p.y,1,false)}\nElevación ${measurementNumber(p.z,1,false)}`).join('\n\n');
   if(entity.type==='LINE'){const[a,b]=entity.points;pre.textContent+=`\nLongitud 3D: ${measurementValue(Math.hypot(b.x-a.x,b.y-a.y,b.z-a.z))}`;}
   if (entity.type==='POLYGON') pre.textContent+=`\nÁrea en XY: ${measurementValue(draftPolygonArea(entity.points),2)}`;
   if(isRoundSolid(entity.type))pre.textContent+=`\nAltura: ${measurementValue(entity.points[1].z-entity.points[0].z)}`;
   if (dimensionLabel[entity.type]) pre.textContent+=`\n${dimensionLabel[entity.type]}: ${measurementValue(draftSize(entity.type,entity.points))}`;
   const editCoordinates=document.createElement('button');
   editCoordinates.textContent='Editar coordenadas y medidas…';
   editCoordinates.onclick=()=>openCoordinates(entity.type,entity);
   editCoordinates.disabled=viewport.dataset.projectLocked==='true';
   props.append(pre,editCoordinates);
  }
  appendStyles(entities);
 }
 function element(svg:SVGSVGElement,name:string,attributes:Record<string,string|number>) {
  const node=document.createElementNS(ns,name);
  for(const [key,value] of Object.entries(attributes))node.setAttribute(key,String(value));
  svg.append(node);return node;
 }
 function drawShape(svg:SVGSVGElement,points:ScreenPoint[],bounds:DOMRect,color:string,size=8,width=2) {
  const [a,b]=points;
  if (points.length>2) return element(svg,'polyline',{points:points.map(p=>`${p.x-bounds.left},${p.y-bounds.top}`).join(' '),fill:'none',stroke:color,'stroke-width':width});
  return b?element(svg,'line',{x1:a.x-bounds.left,y1:a.y-bounds.top,x2:b.x-bounds.left,y2:b.y-bounds.top,stroke:color,'stroke-width':width}):
   element(svg,'circle',{cx:a.x-bounds.left,cy:a.y-bounds.top,r:size/2,fill:color});
 }
 function sphereProjection(points:DraftPoint[]):Ellipse|undefined {
  const c=points[0],center=adapter.project(c),radius=draftSize('SPHERE',points)/2;
  if(!center)return;
  const projected=[
   adapter.project({...c,x:c.x+radius}), adapter.project({...c,y:c.y+radius}), adapter.project({...c,z:c.z+radius})
  ].filter(p=>p!==undefined);
  const rx=Math.hypot(...projected.map(p=>p.x-center.x)),ry=Math.hypot(...projected.map(p=>p.y-center.y));
  if(rx>0&&ry>0)return {center,rx,ry};
 }
 function drawEllipse(svg:SVGSVGElement,ellipse:Ellipse,bounds:DOMRect,fill:string,stroke='none'){
  return element(svg,'ellipse',{cx:ellipse.center.x-bounds.left,cy:ellipse.center.y-bounds.top,
   rx:ellipse.rx,ry:ellipse.ry,fill,stroke,'stroke-width':3});
 }
 function sphereGradient(svg:SVGSVGElement,color:string,id:string){
  const gradient=document.createElementNS(ns,'radialGradient');
  gradient.id=id;gradient.setAttribute('cx','33%');gradient.setAttribute('cy','28%');gradient.setAttribute('r','78%');
  for (const [offset,stopColor] of [
   ['0%',`color-mix(in srgb, ${color}, white 58%)`],
   ['48%',color],['100%',`color-mix(in srgb, ${color}, black 57%)`]
  ]){
   const stop=document.createElementNS(ns,'stop');
   stop.setAttribute('offset',offset);stop.setAttribute('stop-color',stopColor);gradient.append(stop);
  }
  svg.append(gradient);
  return `url(#${id})`;
 }
 function rebuild(bounds:DOMRect) {
  geometry.replaceChildren();projected=[];cells.clear();wide.length=0;
  for(const file of draftStore.files){
   if(!file.visible)continue;
   for(const entity of file.entities){
    const ellipse=entity.type==='SPHERE'?sphereProjection(entity.points):undefined;
    for(const world of ellipse?[[]]:draftPaths(entity.type,entity.points)){
     const points=ellipse
      ? [{x:ellipse.center.x-ellipse.rx,y:ellipse.center.y-ellipse.ry},{x:ellipse.center.x+ellipse.rx,y:ellipse.center.y+ellipse.ry}]
      : world.map(adapter.project);
     if(!points.every(p=>p!==undefined))continue;
     const onCanvas=adapter.solidOnCanvas()&&isDraftSolid(entity.type);
     const color=entity.color??defaultDrawingColor,width=Math.max(1,(entity.lineweight??25)*96/2540);
     const node=ellipse
      ? drawEllipse(geometry,ellipse,bounds,adapter.solidOnCanvas()?'transparent':sphereGradient(geometry,color,`draft-sphere-${projected.length}`))
      : drawShape(geometry,points,bounds,onCanvas?'transparent':entity.color??'#ffbf35',entity.markerSize??8,width);
     const item={file,entity,points,world,node,ellipse};projected.push(item);
     node.style.pointerEvents=mode==='select'&&!onCanvas?'visiblePainted':'none';
     const r=points.reduce((box,p)=>({left:Math.min(box.left,p.x),right:Math.max(box.right,p.x),top:Math.min(box.top,p.y),bottom:Math.max(box.bottom,p.y)}), rectangle(points[0],points[0]));
     const [left,right,top,bottom]=[r.left,r.right,r.top,r.bottom].map(n=>Math.floor(n/64));
     if((right-left+1)*(bottom-top+1)>32){wide.push(item);continue;}
     for(let x=left;x<=right;x++)for(let y=top;y<=bottom;y++){
      const key=x+','+y,bucket=cells.get(key)??[];bucket.push(item);cells.set(key,bucket);
     }
    }
   }
  }
 }
 function near(p:ScreenPoint,r:number) {
  const found=new Set(wide);
  for(let x=Math.floor((p.x-r)/64);x<=Math.floor((p.x+r)/64);x++)
   for(let y=Math.floor((p.y-r)/64);y<=Math.floor((p.y+r)/64);y++)
    cells.get(x+','+y)?.forEach(item=>found.add(item));
  return found;
 }
 function updateProjection() {
  const bounds=viewport.getBoundingClientRect();
  const signature=JSON.stringify([adapter.enabled(),adapter.solidOnCanvas(),bounds.toJSON(),...[{x:0,y:0,z:0},{x:1,y:0,z:0},{x:0,y:1,z:0},{x:0,y:0,z:1}].map(adapter.project)]);
  if(dirty||signature!==lastProjection){
   dirty=false;lastProjection=signature;
   for(const svg of [geometry,overlay])svg.setAttribute('viewBox',`0 0 ${bounds.width} ${bounds.height}`);
   if(adapter.enabled())rebuild(bounds);else{geometry.replaceChildren();projected=[];cells.clear();wide.length=0;}
  }
  return bounds;
 }
 function capture(p:ScreenPoint) {
  const z=elevation();
  for(const kind of ['point','line','face'] as const){
   if(!modes.has(kind))continue;
   let point:DraftPoint|undefined,dist=12;
   if(kind!=='face')for(const item of near(p,dist)){
    if(item.ellipse)continue;
    if(kind==='point'){
     item.points.forEach((q,i)=>{const d=Math.hypot(q.x-p.x,q.y-p.y);if(d<dist){dist=d;point=item.world[i];}});
    }else for(let i=1;i<item.points.length;i++){
     const a=item.points[i-1],b=item.points[i],u=item.world[i-1],v=item.world[i];
     const t=segmentParameter(p,a,b),d=Math.hypot(a.x+(b.x-a.x)*t-p.x,a.y+(b.y-a.y)*t-p.y);
     if(d<dist){dist=d;point={x:u.x+(v.x-u.x)*t,y:u.y+(v.y-u.y)*t,z:u.z+(v.z-u.z)*t};}
    }
   }
   const candidate=adapter.capture(p.x,p.y,kind,z);
   const screen=candidate&&adapter.project(candidate);
   if(candidate&&(!point||screen&&Math.hypot(screen.x-p.x,screen.y-p.y)<dist))point=candidate;
   if(point)return {point,kind};
  }
  const point=!modes.has('line')&&!modes.has('face')?adapter.capture(p.x,p.y,'none',z):undefined;
  return point?{point,kind:undefined}:undefined;
 }
 function draw() {
  const bounds=updateProjection();overlay.replaceChildren();
  if(!adapter.enabled())return;
  if(mode==='select'&&!originPick){
   for (const item of projected) {
    if (!selected.has(item.entity)) continue;
    if(item.ellipse)drawEllipse(overlay,item.ellipse,bounds,'none',selectionColor);
    else drawShape(overlay,item.points,bounds,selectionColor,(item.entity.markerSize??8)+3);
   }
   for(const shape of [...cadSelection.values()].flat()){
    const points=shape.points.map(adapter.project);
    if(!points.every(p=>p!==undefined))continue;
    if(points.length<2)drawShape(overlay,points,bounds,selectionColor);
    else element(overlay,shape.closed?'polygon':'polyline',{points:points.map(p=>`${p.x-bounds.left},${p.y-bounds.top}`).join(' '),fill:'none',stroke:selectionColor,'stroke-width':2});
   }
   if(cursor&&down&&Math.hypot(cursor.x-down.point.x,cursor.y-down.point.y)>4){
    const r=rectangle(cursor,down.point),window=cursor.x>=down.point.x,color=window?'#69a9ff':'#69f5b6';
    element(overlay,'rect',{x:r.left-bounds.left,y:r.top-bounds.top,width:r.right-r.left,height:r.bottom-r.top,fill:color,'fill-opacity':0.15,stroke:color,'stroke-dasharray':window?'none':'5 4'});
   }
   return;
  }
  hint();
  const hit=cursor&&capture(cursor);
  if(!hit)return;
  const q=adapter.project(hit.point);
  if(!q)return;
  const sphere=mode==='SPHERE'&&pending?sphereProjection([pending,hit.point]):undefined;
  if(sphere)drawEllipse(overlay,sphere,bounds,sphereGradient(overlay,defaults.color,'draft-sphere-preview'));
  const preview=originPick ? [[hit.point]] : sphere ? [] : mode==='POLYGON' ? [[...polygon,hit.point]]
   : pending && mode!=='POINT' && mode!=='select' ? draftPaths(mode,mouseDimensions(mode,pending,hit.point)) : [[hit.point]];
  for (const path of preview) {
   const screen=path.map(adapter.project);
   if(screen.every(p=>p!==undefined))drawShape(overlay,screen,bounds,defaults.color,6);
  }
  if(hit.kind){
   const x=q.x-bounds.left,y=q.y-bounds.top;
   if(hit.kind==='point')element(overlay,'rect',{x:x-5,y:y-5,width:10,height:10,fill:'none',stroke:'#9a480b','stroke-width':2,'data-snap-marker':'point'});
   else if(hit.kind==='line')element(overlay,'path',{d:`M${x-6},${y} L${x},${y-6} L${x+6},${y} L${x},${y+6} Z`,fill:'none',stroke:'#69f5b6'});
   else element(overlay,'circle',{cx:x,cy:y,r:8,fill:'none',stroke:'#69f5b6'});
   command().textContent+=` · ${snapLabels[hit.kind]} · X ${measurementNumber(hit.point.x,1,false)} · Y ${measurementNumber(hit.point.y,1,false)} · Z ${measurementNumber(hit.point.z,1,false)} ${displayUnit()}`;
  }
 }
 function queue(){if(!frame)frame=requestAnimationFrame(()=>{frame=0;draw();});}
 function commit(type:DraftType,points:DraftPoint[]) {
  validateDraftGeometry(type,points);
  const f=ensure(),entity:DraftEntity={id:crypto.randomUUID(),type,points,color:defaults.color};
  if(entity.type==='POINT')entity.markerSize=defaults.markerSize;else entity.lineweight=defaults.lineweight;
  cadSelection.clear();
  edit(()=>f.entities.push(entity),()=>{f.entities=f.entities.filter(e=>e!==entity);});
  selected.clear();selected.add(entity);pending=undefined;polygon=[];showProperties();hint();
  if(isDraftSolid(type)) viewport.dispatchEvent(new CustomEvent('mx:draftsolidcreated',{bubbles:true}));
 }
 function start(type:DraftType) {
  if(!adapter.enabled()||viewport.dataset.projectLocked==='true')return;
  const f=ensure(),code=measurementUnitCode();if(f.units&&code&&f.units!==code){byId('notice').textContent='Las unidades del archivo de dibujo no coinciden con las de la escena. Crea un archivo de dibujo con las unidades de la escena o consulta los archivos individualmente; no se han escalado coordenadas.';byId('notice').hidden=false;return;}byId('tool-select').click();mode=type;pending=undefined;polygon=[];cursor=undefined;
  activateDefaultPoint();
  viewport.classList.add('drafting-mode');hint();changed();byId<HTMLDetailsElement>('draw-menu').open=false;
 }
 byId('draft-elevation').oninput=()=>{try{planeSource=inputToSource(Number(byId<HTMLInputElement>('draft-elevation').value)||0);}catch{command().textContent='Asigna las unidades del archivo antes de convertir la elevación.';}hint();queue();};
 byId('draw-point').onclick=()=>start('POINT');
 byId('draw-line').onclick=()=>start('LINE');
 byId('draw-new-file').onclick=()=>{newFile();changed();hint();};
 const dimensionLabel: Partial<Record<DraftType,string>> = {
  CIRCLE:'Radio',SQUARE:'Lado',SPHERE:'Diámetro',CUBE:'Lado',CYLINDER:'Radio',CONE:'Radio'
 };
 function mouseDimensions(type:DraftType,base:DraftPoint,edge:DraftPoint):DraftPoint[]{
  if(!isRoundSolid(type))return [base,edge];
  const height=Math.abs(edge.z-base.z)||2*Math.hypot(edge.x-base.x,edge.y-base.y);
  return [base,{...edge,z:base.z+height}];
 }
 function parseCoordinates(text:string) {
  const rows=text.trim().split(/\r?\n/).filter(row=>row.trim());
  if (!text.trim() || rows.length>1000) throw Error('Pega entre 1 y 1000 filas con X, Y y Z.');
  return rows.map(row=>{
   const separator=row.includes('\t')?'\t':row.includes(';')?';':undefined;
   const values=(separator?row.trim().split(separator):row.trim().split(/[,\s]+/))
    .map(value=>value.trim()).map(value=>value && Number(separator?value.replace(',','.'):value));
   if ((values.length!==2 && values.length!==3)||!values.every(Number.isFinite)) throw Error('Cada fila necesita X, Y y opcionalmente Z.');
   const [x,y,z]=values as number[];
   return {x,y,z:z??(elevation()*(measurementFactor()??1))};
  });
 }
 type CircleMethod='radius'|'diameter'|'edge';
 const figureSelect=byId<HTMLSelectElement>('draft-figure');
 for(const [type,label] of Object.entries(draftLabels))figureSelect.add(new Option(label,type));
 function openCoordinates(type:DraftType, editing?:DraftEntity, method:CircleMethod='radius', previous?:FormData) {
  if (!adapter.enabled() || viewport.dataset.projectLocked==='true') return;
  const unitFactor=measurementFactor();
  if(unitFactor===undefined){byId('notice').textContent='Asigna las unidades en General antes de introducir coordenadas convertidas.';byId('notice').hidden=false;return;}
  const factor=unitFactor;
  byId<HTMLDetailsElement>('draw-menu').open=false;
  const form=dialog.querySelector('form')!,fields=byId('draft-coordinate-fields'),error=byId('draft-error');
  form.querySelector('h2')!.textContent=(editing?'Editar ':'Crear ')+draftLabels[type].toLowerCase();
  form.querySelector('p')!.textContent='Este = X · Norte = Y · Elevación = Z · '+displayUnit();
  form.querySelector<HTMLButtonElement>('button[type=submit]')!.textContent=editing?'Aplicar cambios':'Crear';
  figureSelect.value=type;
  byId('draft-figure-label').hidden=!!editing;
  figureSelect.onchange=()=>{
   const next=figureSelect.value as DraftType;
   start(next);
   if(mode===next)openCoordinates(next);
  };
  const circleMethod=byId<HTMLSelectElement>('draft-circle-method');
  byId('draft-circle-method-label').hidden=type!=='CIRCLE';
  circleMethod.value=method;
  circleMethod.onchange=()=>{
   const next=circleMethod.value as CircleMethod,values=new FormData(form);
   const size=values.get('dimension');
   if(typeof size==='string'&&size&&method!=='edge'&&next!=='edge')
    values.set('dimension',String(Number(size)*(next==='diameter'?2:.5)));
   openCoordinates(type,editing,next,values);
  };
  fields.replaceChildren();
  const circle=type==='CIRCLE';
  const dimension=circle ? (method==='edge'?undefined:method==='diameter'?'Diámetro':'Radio') : dimensionLabel[type];
  const count=type==='POINT'||dimension?1:2;
  function beginOriginPick(apply:(point:DraftPoint)=>void) {
   const drafting=viewport.classList.contains('drafting-mode');
   activateDefaultPoint();
   originPick=point=>{
    originPick=undefined;
    if(!drafting) {
     viewport.classList.remove('drafting-mode');
     clearAutomaticPoint();
    }
    cursor=undefined;
    if(point)apply({x:point.x*factor,y:point.y*factor,z:point.z*factor});
    error.textContent='';
    if(!dialog.open)dialog.showModal();
    hint();queue();
   };
   viewport.classList.add('drafting-mode');
   dialog.close();
   hint();queue();
  }
  function originButton(label:string,apply:(point:DraftPoint)=>void) {
   const button=document.createElement('button');
   button.type='button';button.textContent=label;
   button.onclick=()=>beginOriginPick(apply);
   return button;
  }
  const numberField=(group:HTMLElement,label:string,name:string,value:string)=>{
   const l=document.createElement('label'),input=document.createElement('input');
   l.textContent=label;input.type='number';input.step='any';input.required=true;input.name=name;input.value=value;
   l.append(input);group.append(l);return input;
  };
  const paste=document.createElement('textarea'),pasteLabel=document.createElement('label');
  pasteLabel.textContent=type==='POLYGON'?'Vértices, uno por fila':'Pegar coordenadas, una fila por punto';
  paste.rows=type==='POLYGON'?6:3;paste.placeholder='350000 8400000 4500';pasteLabel.append(paste);
  if(type==='POLYGON'){
   paste.value=(editing?.points??polygon).map(p=>[p.x,p.y,p.z].map(v=>v*factor).join(' ')).join('\n');
   fields.append(pasteLabel,originButton('Marcar primer vértice en el dibujo',p=>{
    const rows=paste.value.trim()?paste.value.trim().split(/\r?\n/):[];
    rows[0]=[p.x,p.y,p.z].join(' ');
    paste.value=rows.join('\n');
   }));
  } else {
   for(let i=0;i<count;i++){
    const group=document.createElement('fieldset'),legend=document.createElement('legend');
    legend.textContent=type==='POINT'?'Punto':isRoundSolid(type)?'Centro de la base':circle&&i?'Punto del borde':type==='CIRCLE'||type==='SPHERE'?'Centro':i?'Final o esquina opuesta':'Inicio o esquina';
    group.append(legend);
    const p=editing?.points[i]??(!i?pending:undefined);
    for (const [axis,label] of [['x','Este (X)'],['y','Norte (Y)'],['z','Elevación (Z)']] as const) {
     const name=axis+i,value=previous?.get(name);
     numberField(group,label,name,typeof value==='string'?value:p?String(p[axis]*factor):axis==='z'?String(elevation()*factor):'');
    }
    if(!i)group.append(originButton(circle||type==='SPHERE'||isRoundSolid(type)?'Marcar centro en el dibujo':type==='POINT'?'Marcar punto en el dibujo':'Marcar origen en el dibujo',point=>{
     for(const [axis,value] of Object.entries(point))(form.elements.namedItem(axis+'0') as HTMLInputElement).value=String(value);
    }));
    fields.append(group);
   }
   const priorDimension=previous?.get('dimension');
   if(dimension)numberField(fields,dimension,'dimension',typeof priorDimension==='string'?priorDimension:editing?String(draftSize(type,editing.points)*factor*(circle&&method==='diameter'?2:1)):'');
   if(isRoundSolid(type))numberField(fields,'Altura','height',editing?String((editing.points[1].z-editing.points[0].z)*factor):'');
   const apply=document.createElement('button');apply.type='button';apply.textContent='Aplicar coordenadas pegadas';
   apply.onclick=()=>{
    try {
     const coords=parseCoordinates(paste.value);
     if(coords.length!==count)throw Error(`Se necesitan ${count} filas de coordenadas.`);
     coords.forEach((p,i)=>{for(const [axis,value] of Object.entries(p))(form.elements.namedItem(axis+i) as HTMLInputElement).value=String(value);});
     error.textContent='';
    }catch(cause){error.textContent=String(cause instanceof Error?cause.message:cause);}
   };
   pasteLabel.append(apply);fields.append(pasteLabel);
  }
  error.textContent='';
  form.onsubmit=event=>{
   event.preventDefault();
   try {
    const values=new FormData(form);
    const displayPoints=type==='POLYGON'?parseCoordinates(paste.value):Array.from({length:count},(_,i)=>({x:Number(values.get('x'+i)),y:Number(values.get('y'+i)),z:Number(values.get('z'+i))}));
    const points=displayPoints.map(p=>({x:inputToSource(p.x),y:inputToSource(p.y),z:inputToSource(p.z)}));
    if(dimension){
     const size=inputToSource(Number(values.get('dimension')))/(circle&&method==='diameter'?2:1);
     if(!Number.isFinite(size)||size<=0)throw Error('La dimensión debe ser un número mayor que cero.');
     const a=points[0], old=editing?.points;
     const square=type==='SQUARE'||type==='CUBE';
     const sx=square&&old&&old[1].x<old[0].x?-1:1,sy=old&&old[1].y<old[0].y?-1:1;
     const height=isRoundSolid(type)?inputToSource(Number(values.get('height'))):0;
     points.push({x:a.x+sx*size/(type==='SPHERE'?2:1),y:a.y+(square?sy*size:0),z:a.z+height});
    }
    validateDraftGeometry(type,points);
    if(editing){
     const before=editing.points;
     edit(()=>{editing.points=points;},()=>{editing.points=before;});
     showProperties();
    }else commit(type,points);
    dialog.close();
   }catch(cause){error.textContent=String(cause instanceof Error?cause.message:cause);}
  };
  if(!dialog.open)dialog.showModal();
 }
 byId('draw-coordinates').onclick=()=>{
  if(mode==='select') start('LINE');
  if(mode!=='select') openCoordinates(mode);
 };
 for(const button of document.querySelectorAll<HTMLButtonElement>('[data-draft-shape]'))button.onclick=()=>start(button.dataset.draftShape as DraftType);
 function finishPolygon(){
  try{commit('POLYGON',polygon);byId<HTMLDetailsElement>('draw-menu').open=false;}
  catch(cause){command().textContent=String(cause instanceof Error?cause.message:cause);}
  queue();
 }
 finishButton.onclick=finishPolygon;
 viewport.addEventListener('contextmenu', event => {
  if (mode!=='POLYGON'||!adapter.enabled()||viewport.dataset.projectLocked==='true') return;
  event.preventDefault();
  event.stopImmediatePropagation();
  if (polygon.length<3) {
   command().textContent='Marca al menos tres vértices antes de cerrar el polígono.';
   return;
  }
  finishPolygon();
 },true);
 byId('draft-cancel').onclick=()=>dialog.close();
 window.addEventListener('mx:unitschange',()=>{const f=active();if(f&&measurementSource().sourceId==='drawing:'+f.id&&!f.units)f.units=measurementUnitCode();byId<HTMLInputElement>('draft-elevation').value=String(planeSource*(measurementFactor()??1));showProperties();hint();queue();});
 function download(files:DxfSource[],name:string) {
  const url=URL.createObjectURL(new Blob([writeScopeDxf(files)],{type:'application/dxf'})),a=document.createElement('a');
  a.href=url;a.download=name.replace(/\.dxf$/i,'')+'.dxf';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
 }
 function exportScope(id:string) {
  const bounds=updateProjection(),source=id==='draw-export'?(active()?[active()!]:[]):draftStore.files;
  const frameEntities=new Set(projected.filter(p=>intersectsDraft(p,bounds)).map(p=>p.entity));
  const files=source.map(f=>({...f,entities:f.entities.filter(e=>{
   if(id==='draw-export')return true;
   if(id==='dxf-selection')return selected.has(e);
   return f.visible&&(id==='dxf-visible'||frameEntities.has(e));
  })})).filter(f=>f.entities.length).map(draftSource);
  const cad=adapter.cadSources(id,new Set(cadSelection.keys()),points=>polygonIntersects(points,bounds));
  files.push(...cad.sources);
  const included=new Set(cad.sources.map(f=>f.name));
  const omitted=id==='draw-export'||id==='dxf-selection'?[]:adapter.otherFiles().filter(name=>!included.has(name));
  const units=new Set(files.map(f=>f.units));
  const unitNote=units.size>1?'Unidades diferentes o sin declarar: el DXF queda sin unidad declarada. No se convierten coordenadas.':units.has(0)?'Unidades sin declarar.':'Unidades DXF conservadas (código '+[...units][0]+').';
  exportDialog.querySelector('h2')!.textContent=byId(id).textContent;
  exportDialog.querySelector('p')!.textContent=`${files.reduce((n,f)=>n+f.entities.length,0)} entidades. ${unitNote} Se conservan X, Y y Z. El tamaño de marcador en pantalla no se guarda. ${id==='dxf-frame'?'Se incluye la entidad completa si su proyección intersecta el encuadre, incluso detrás de otra. ':''}${omitted.length?'Archivos cargados sin exportación en este menú: '+omitted.join(', ')+'.':''} ${cad.warnings.join(' ')}`;
  const list=exportDialog.querySelector('ul')!;list.replaceChildren();
  for(const f of files){const li=document.createElement('li');li.textContent=`${f.name} · ${f.entities.length}`;list.append(li);}
  exportDialog.querySelector<HTMLButtonElement>('button[value=export]')!.disabled=!files.length;
  exportDialog.returnValue='';exportDialog.onclose=()=>{if(exportDialog.returnValue==='export'&&files.length)download(files,id==='draw-export'?files[0].name:'MX CAD.dxf');};
  byId<HTMLDetailsElement>('dxf-menu').open=false;exportDialog.showModal();
 }
 for(const id of ['draw-export','dxf-selection','dxf-visible','dxf-frame'])byId(id).onclick=()=>exportScope(id);
 function deleteSelection() {
  if (!selected.size) return adapter.deleteSessionSelection();
  const updates=draftStore.files.flatMap(file=>{
   const before=file.entities;
   const after=before.filter(entity=>!selected.has(entity));
   return before.length===after.length?[]:[{file,before,after}];
  });
  if(!updates.length)return false;
  selected.clear();
  edit(()=>updates.forEach(({file,after})=>{file.entities=[...after];}),
   ()=>updates.forEach(({file,before})=>{file.entities=[...before];}));
  showProperties();
  return true;
 }
 function select(items:DraftEntity[],modify:boolean,remove:boolean) {
  if(!modify&&!remove){selected.clear();cadSelection.clear();}
  for(const entity of new Set(items))if(remove||modify&&selected.has(entity))selected.delete(entity);else selected.add(entity);
  showProperties();queue();
 }
 const isSelect=()=>byId('tool-select').getAttribute('aria-pressed')==='true';
 const location=(e:PointerEvent)=>({x:e.clientX,y:e.clientY});
 viewport.parentElement!.addEventListener('pointerdown',e=>{
  if(!viewport.contains(e.target as Node)||!adapter.enabled()||e.button!==0||viewport.dataset.projectLocked==='true'||(!(e.target instanceof HTMLCanvasElement)&&!geometry.contains(e.target as Node)))return;
  if(!originPick&&mode==='select'&&!isSelect())return;
  down={point:location(e),id:e.pointerId,modify:e.shiftKey||e.ctrlKey||e.metaKey,remove:e.altKey};
  if(originPick||mode!=='select'||geometry.contains(e.target as Node)||viewport.dataset.view3d!=='true'){e.preventDefault();e.stopImmediatePropagation();}
 },true);
 viewport.addEventListener('pointerup',e=>{
  if(!down||e.pointerId!==down.id)return;
  const press=down;down=undefined;const p=location(e),drag=Math.hypot(p.x-press.point.x,p.y-press.point.y)>4;
  updateProjection();
  if(originPick){
   e.preventDefault();e.stopImmediatePropagation();
   if(!drag){
    const hit=capture(p);
    if(hit)originPick(hit.point);
    else command().textContent='No se encontró un punto en esa posición. Prueba otro lugar o pulsa Esc.';
   }
   return;
  }
  if(mode==='select'){
   const rect=rectangle(p,press.point);
   const solidId=drag?undefined:adapter.pickSolid(p);
   const items=solidId?projected.filter(item=>item.entity.id===solidId).slice(0,1):drag?projected.filter(item=>p.x>=press.point.x?item.points.every(v=>inside(v,rect)):intersectsDraft(item,rect)):
    [...near(p,8)].reverse().filter(item=>(!adapter.solidOnCanvas()||!isDraftSolid(item.entity.type))&&intersectsDraft(item,{left:p.x-6,right:p.x+6,top:p.y-6,bottom:p.y+6})).slice(0,1);
   if(items.length||drag||geometry.contains(e.target as Node)){
    e.preventDefault();e.stopImmediatePropagation();select(items.map(i=>i.entity),press.modify,press.remove);
    if(drag){
     viewport.dispatchEvent(new CustomEvent('mx:draftwindow'));
     const groups=new Map<CadEntity,ReturnType<Adapter['cadShapes']>>();
     for(const shape of adapter.cadShapes()){
      const group=groups.get(shape.entity)??[];group.push(shape);groups.set(shape.entity,group);
     }
     const containing=p.x>=press.point.x;
     for(const [entity,shapes] of groups){
      const intersects=(shape:typeof shapes[number])=>{
       const points=shape.points.map(adapter.project);
       if(!points.every(v=>v!==undefined))return false;
       if(containing)return points.every(v=>inside(v,rect));
       if(shape.closed)return polygonIntersects(points,rect);
       return points.length===1?inside(points[0],rect):points.some((v,i)=>i>0&&crosses([points[i-1],v],rect));
      };
      if(!(containing?shapes.every(intersects):shapes.some(intersects)))continue;
      if(press.remove||press.modify&&cadSelection.has(entity))cadSelection.delete(entity);
      else cadSelection.set(entity,shapes);
     }
     showProperties();queue();
    }
   }else if(!press.remove){if(!press.modify){selected.clear();cadSelection.clear();showProperties();queue();}if(viewport.dataset.view3d!=='true')adapter.selectCad(p,press.modify);}
   return;
  }
  e.preventDefault();e.stopImmediatePropagation();if(drag)return;
  const hit=capture(p);
  if(!hit){command().textContent='No se encontró una captura. Acerca el cursor a la geometría o usa coordenadas.';return;}
  try {
   if(mode==='POINT') commit('POINT',[hit.point]);
   else if(mode==='POLYGON'){
    const first=polygon[0]&&adapter.project(polygon[0]);
    if(polygon.length>=3&&first&&Math.hypot(first.x-p.x,first.y-p.y)<8) finishPolygon();
    else if(polygon.length<1000&&!polygon.some(v=>v.x===hit.point.x&&v.y===hit.point.y))polygon.push(hit.point);
   }else if(!pending)pending=hit.point;
   else commit(mode,mouseDimensions(mode,pending,hit.point));
  }catch(cause){command().textContent=String(cause instanceof Error?cause.message:cause);}

  queue();
 },true);
 viewport.addEventListener('pointermove',e=>{cursor=location(e);queue();});
 viewport.addEventListener('pointerleave',()=>{cursor=undefined;down=undefined;queue();});
 viewport.addEventListener('pointercancel',()=>{down=undefined;queue();});
 function stop() {
  originPick=undefined;
  clearAutomaticPoint();
  mode='select';pending=undefined;polygon=[];cursor=undefined;down=undefined;dirty=true;hint();
  viewport.classList.remove('drafting-mode');queue();
 }
 window.addEventListener('keydown',event=>{
  if(!originPick||event.key!=='Escape')return;
  event.preventDefault();event.stopImmediatePropagation();
  originPick();
 },true);
 window.addEventListener('keydown',e=>{
  if(e.key==='Delete'&&!e.repeat&&!e.ctrlKey&&!e.metaKey&&!e.altKey&&!e.shiftKey
    &&adapter.enabled()&&viewport.dataset.projectLocked!=='true'&&!document.querySelector('dialog[open]')
    &&!(e.target instanceof HTMLElement&&(e.target.isContentEditable||e.target.closest('input,textarea,select')))){
   if(deleteSelection())e.preventDefault();
  }
  if(e.key==='Enter'&&mode==='POLYGON'&&polygon.length>=3&&!document.querySelector('dialog[open]')&&!(e.target instanceof HTMLElement&&e.target.closest('input,textarea,button,summary,select'))){e.preventDefault();finishPolygon();}
  if(e.key==='Escape'&&!dialog.open&&!exportDialog.open){stop();selected.clear();cadSelection.clear();showProperties();}
 });
 viewport.addEventListener('mx:cadmode',()=>{
  stop();
  if(['tool-line','tool-polygon'].some(id=>byId(id).getAttribute('aria-pressed')==='true'))activateDefaultPoint();
 });
 viewport.addEventListener('mx:axes',queue);viewport.addEventListener('wheel',queue);
 new ResizeObserver(queue).observe(viewport);
 new MutationObserver(queue).observe(viewport,{attributes:true,attributeFilter:['data-project-locked','data-view3d','class']});
 for(const event of ['mx:selectshape','mx:objectselect'])viewport.addEventListener(event,()=>{selected.clear();cadSelection.clear();props.replaceChildren();queue();});
 window.addEventListener('mx:drafts-restored',()=>{stop();selected.clear();cadSelection.clear();undo.length=redo.length=0;props.replaceChildren();changed();});
 changed();
}
