import {openStatistics} from './block-stats-dialog';
import {SceneLayer} from './scene-layer';
import type {ProjectEntry} from './project-data';

import {OrbitNavigation} from './orbit-navigation';
import {measurementNumber,measurementValue,displayUnit} from './measurement-units';
import {checkOverviewLegend,equalOverviewIntervals,overviewDefaultLegend,overviewLegendModel} from './dm-overview-legend';
import {largeDm,type DmBounds,type DmSectorRequest,type readDmSector,type DmOverview,type DmOverviewRequest} from './datamine-sectors';
import {draftProjection,draftCapture} from './three-drafting';
import {MixedLayers} from './mixed-layers';
import type {MixedInput,MixedState,SceneSetting} from './mixed-types';
import * as T from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {column,value,record,identity,transform,inverse,defaultLegend,validateLegend,colorizer,validateFilter,compileFilter,describe,csv,config,readConfig,type Blocks,type Filter,type Condition,type Legend} from './block-data';
import {BlockIndex,type Box} from './block-index';
const btn=(text:string,fn:()=>void)=>{const b=document.createElement('button');b.type='button';b.textContent=text;b.onclick=fn;return b;};
const sel=(values:string[],chosen:string,fn:(v:string)=>void)=>{const s=document.createElement('select');values.forEach(v=>s.append(new Option(v,v)));s.value=chosen;s.onchange=()=>fn(s.value);return s;};
const inp=(v:string,type:string,fn:(v:string)=>void)=>{const i=document.createElement('input');i.type=type;i.value=v;if(type==='number')i.step='any';i.onchange=()=>fn(i.value);return i;};
const save=(name:string,data:string,type:string)=>{const u=URL.createObjectURL(new Blob([data],{type})),a=document.createElement('a');a.href=u;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(u),10000);};
type OverviewSession={active:boolean;query:DmOverviewRequest;legends:[string,Legend][];history:number[]};
export class BlockViewer{
 readonly canvas:HTMLCanvasElement;readonly orbitNavigation:OrbitNavigation;private stage=document.createElement('div');private panel=document.createElement('aside');private scene=new T.Scene();private renderer:any;private camera:any;private orbit:any;private mesh:any;private geometry=new T.BoxGeometry(1,1,1);private material:any;private outline:any;private observer:ResizeObserver;private frame=0;private worker?:Worker;private source?:Blocks;private basis:any;private localOrigin:number[]=[0,0,0];private centers=new Float64Array();private index?:BlockIndex;private rows:number[]=[];private visible=new Uint8Array();private selected?:number;private hidden=new Set<number>();private isolate?:number;private spatial:Record<string,[number,number]>={};private clips:Record<string,[number,number]>={};private filtered:number[]=[];private filter:Filter={join:'AND',children:[]};private draft:Filter=structuredClone(this.filter);private legends:Legend[]=[];private active=0;private library=document.createElement('div');private editor=document.createElement('div');private filterUI=document.createElement('div');private stats=document.createElement('pre');private props=document.createElement('div');private status=document.createElement('p');private error=document.createElement('p');private state=document.createElement('p');private legendBox=document.createElement('section');private legendContent=document.createElement('div');private pointer?:{x:number;y:number};private name='bloques';
 readonly metrics={prepareMs:0,filterMs:0,recolorMs:0,pickMs:0,drawSubmitMs:0,geometryBuilds:1};
 constructor(private host:HTMLElement){host.classList.add('block-surface');this.stage.className='block-stage';this.panel.className='block-panel';this.filterUI.className='block-filters';this.editor.className='block-legend-editor';this.library.className='block-library';this.status.className='block-counts';this.props.className='block-properties';host.append(this.stage,this.panel);this.renderer=new T.WebGLRenderer({antialias:true,preserveDrawingBuffer:true});this.canvas=this.renderer.domElement;this.canvas.setAttribute('aria-label','Modelo de bloques');this.renderer.setPixelRatio(Math.min(devicePixelRatio||1,2));this.renderer.localClippingEnabled=true;this.stage.append(this.canvas);this.scene.background=new T.Color('#111d31');this.camera=new T.OrthographicCamera(-1,1,1,-1,.01,1e9);this.camera.up.set(0,0,1);this.camera.position.set(1,-1,1);this.orbit=new OrbitControls(this.camera,this.canvas);this.orbit.mouseButtons.MIDDLE=T.MOUSE.PAN;this.orbit.addEventListener('change',()=>this.request());this.orbitNavigation=new OrbitNavigation({canvas:this.canvas,camera:this.camera,controls:this.orbit,vertical:new T.Vector3(0,0,1),pick:(x,y)=>this.orbitHit(x,y),center:()=>{const b=this.orbitBounds();return b.isEmpty()?undefined:b.getCenter(new T.Vector3());},selection:()=>this.selected===undefined?undefined:new T.Vector3(...this.model.positions.slice(this.selected*3,this.selected*3+3)).sub(new T.Vector3(...this.localOrigin)),hasSelection:()=>this.selected!==undefined,draw:()=>this.request()});this.scene.add(new T.HemisphereLight(0xffffff,0x3a465a,2));const sun=new T.DirectionalLight(0xffffff,2);sun.position.set(1,-2,3);this.scene.add(sun);this.material=new T.MeshLambertMaterial({color:0xffffff});this.outline=new T.LineSegments(new T.EdgesGeometry(this.geometry),new T.LineBasicMaterial({color:'#ffff00',depthTest:false}));this.outline.visible=false;this.outline.renderOrder=10;this.scene.add(this.outline);this.observer=new ResizeObserver(()=>this.resize());this.observer.observe(this.stage);this.canvas.onpointerdown=e=>this.pointer={x:e.clientX,y:e.clientY};this.canvas.onpointerup=e=>{if(e.button===0&&this.pointer&&Math.hypot(e.clientX-this.pointer.x,e.clientY-this.pointer.y)<4){const active=this.pick(e.clientX,e.clientY),other=this.mixedPick(e.clientX,e.clientY);if(other&&other.distance<(active?.distance??Infinity)){this.select(undefined);document.getElementById('viewport')?.dispatchEvent(new CustomEvent('mx:objectselect',{detail:other}));const p=other.point;this.props.textContent=other.name+' · Norte: '+(p.y+this.localOrigin[1])+' · Este: '+(p.x+this.localOrigin[0])+' · Elevación: '+((p.z??0)+this.localOrigin[2])+(other.attributes?'\n'+JSON.stringify(other.attributes,null,2):'');}else this.select(active?.row);}this.pointer=undefined;};this.canvas.onpointercancel=()=>this.pointer=undefined;}
 async load(file:File,_companions:File[],signal:AbortSignal,progress:(s:string)=>void,tableSpec?:any,dmSector?:DmSectorRequest,saved?:OverviewSession){this.name=file.name.replace(/\.[^.]+$/,'');progress('Leyendo modelo de bloques local…');let model:Blocks;
 if(/\.dmx$/i.test(file.name))throw Error('DMX no soportado. Usa DM heredado o una exportación CSV delimitada. No renombres DMX a DM.');
 if(largeDm(file)){
  const request=dmSector??{start:0};
  const result=await this.readSector(file,request,signal,progress);
  if(!result.model)throw Error('El sector no contiene bloques.');
  this.sector={file,request,total:result.total,next:result.next,history:saved?.history??[]};
  if(saved){
   this.overviewQuery=saved.query;
   for(const [name,legend] of saved.legends){
    validateLegend(result.model,legend);
    if(legend.field!==name||!['continuous','intervals'].includes(legend.mode))throw Error('Leyenda de vista general incompatible.');
    this.overviewLegends.set(name,legend);
   }
  }
  const firstSector=request.start===0&&request.end===undefined&&!request.bounds&&!request.filter;
  const overview=(saved?.active??firstSector)?await this.readOverview(file,this.overviewQuery,signal,progress):undefined;
  const model=await this.loadModel(result.model,file.name,signal,progress);
  this.mountSectorControls(overview);
  return model;
 }
 if(/\.dm$/i.test(file.name)){const bytes=await file.arrayBuffer();model=await new Promise<Blocks>((resolve,reject)=>{const worker=this.worker=new Worker(new URL('./block-worker.ts',import.meta.url),{type:'module'});const cleanup=()=>{worker.terminate();this.worker=undefined;signal.removeEventListener('abort',abort);};const abort=()=>{cleanup();reject(new DOMException('Cancelado','AbortError'));};signal.addEventListener('abort',abort,{once:true});worker.onerror=()=>{cleanup();reject(Error('Error del lector DM local.'));};worker.onmessage=e=>{cleanup();e.data.error?reject(Error(e.data.error)):resolve(e.data.model);};if(signal.aborted){abort();return;}worker.postMessage(bytes,[bytes]);});}
 else {const {importTable,readTable}=await import('./block-table');const result=tableSpec?readTable(await file.text(),tableSpec):await importTable(file,signal);if(!result)throw new DOMException('Importación cancelada','AbortError');model=result;}
 return this.loadModel(model,file.name,signal,progress);}
 async loadModel(model:Blocks,name:string,signal:AbortSignal,progress:(s:string)=>void,origin=model.origin){this.name=name.replace(/\.[^.]+$/,'');if(signal.aborted)throw new DOMException('Cancelado','AbortError');progress('Preparando instancias y selección espacial…');
 await new Promise<void>(resolve=>requestAnimationFrame(()=>resolve()));
 if(signal.aborted)throw new DOMException('Cancelado','AbortError');
 const start=performance.now(),first=!this.source,fileVisible=this.mesh?.visible??true;
 if(!first){
  const numeric=new Map(this.model.columns.map(c=>[c.name,c.numeric]));
  model.columns.forEach(c=>c.numeric=numeric.get(c.name)??c.numeric);
  this.scene.remove(this.mesh);this.mesh.dispose();this.rows=[];this.hidden.clear();this.isolate=undefined;this.select();
 }
 this.source=model;if(first)this.legends=[defaultLegend(model)];this.localOrigin=[...origin];for(const layer of this.layers.values())layer.align(this.localOrigin);this.basis=new T.Matrix4().set(model.basis[0],model.basis[3],model.basis[6],0,model.basis[1],model.basis[4],model.basis[7],0,model.basis[2],model.basis[5],model.basis[8],0,0,0,0,1);this.mesh=new T.InstancedMesh(this.geometry,this.material,model.count);this.mesh.frustumCulled=false;this.mesh.visible=fileVisible;this.mesh.count=0;this.scene.add(this.mesh);this.centers=new Float64Array(model.count*3);const boxes:Box[]=[];for(let i=0;i<model.count;i++){const c=inverse([0,1,2].map(a=>model.positions[i*3+a]-this.localOrigin[a]),model.basis);this.centers.set(c,i*3);boxes.push({row:i,min:c.map((v,a)=>v-model.sizes[i*3+a]/2),max:c.map((v,a)=>v+model.sizes[i*3+a]/2)});}this.index=new BlockIndex(boxes);this.visible=new Uint8Array(model.count);if(first)this.makeUI();else{this.updateClips();this.renderFilters();this.renderEditor();}this.apply();this.metrics.prepareMs=performance.now()-start;this.resize();this.fit(undefined,this.layers.size?[...this.rows]:this.rows);return{format:model.format,count:model.count};}
 modelData(){return this.sector?undefined:this.model;}
 private sector?:{file:File;request:DmSectorRequest;total:number;next:number|null;history:number[]};
 private sectorOperation?:AbortController;

 private readSector(file:File,request:DmSectorRequest,signal:AbortSignal,progress:(message:string)=>void){
  return new Promise<Awaited<ReturnType<typeof readDmSector>>>((resolve,reject)=>{
   if(signal.aborted){reject(new DOMException('Cancelado','AbortError'));return;}
   const worker=new Worker(new URL('./dm-sector-worker.ts',import.meta.url),{type:'module'});
   const cleanup=()=>{worker.terminate();signal.removeEventListener('abort',abort);};
   const abort=()=>{cleanup();reject(new DOMException('Cancelado','AbortError'));};
   signal.addEventListener('abort',abort,{once:true});
   worker.onerror=()=>{cleanup();reject(Error('Falló el lector de sectores DM.'));};
   worker.onmessage=({data})=>{
    if(data.scanned!==undefined){progress(`Leyendo registros DM: ${data.scanned.toLocaleString()} de ${data.total.toLocaleString()}`);return;}
    cleanup();
    if(data.error)reject(Error(data.error));else resolve(data.result);
   };
   worker.postMessage({file,request});
  });
 }

 private overview?:{data:DmOverview;mesh:any;box:any};
 private overviewActive=false;
 private overviewCache?:DmOverview;
 private overviewQuery:DmOverviewRequest={};
 private fileVisible=true;

 private readOverview(file:File,request:DmOverviewRequest,signal:AbortSignal,progress:(message:string)=>void){
  return new Promise<DmOverview>((resolve,reject)=>{
   if(signal.aborted){reject(new DOMException('Cancelado','AbortError'));return;}
   const worker=new Worker(new URL('./dm-overview-worker.ts',import.meta.url),{type:'module'});
   const cleanup=()=>{worker.terminate();signal.removeEventListener('abort',abort);};
   const abort=()=>{cleanup();reject(new DOMException('Cancelado','AbortError'));};
   signal.addEventListener('abort',abort,{once:true});
   worker.onerror=()=>{cleanup();reject(Error('Falló el lector de la vista general DM.'));};
   worker.onmessage=({data})=>{
    if(data.scanned!==undefined){progress(`Preparando vista general: ${Math.floor(data.scanned*100/data.total)} %`);return;}
    cleanup();
    if(data.error)reject(Error(data.error));else resolve(data.result);
   };
   worker.postMessage({file,request});
  });
 }

 private releaseOverview(){
  if(!this.overview)return;
  this.scene.remove(this.overview.mesh);
  this.overview.mesh.material.dispose();
  this.overview.mesh.dispose();
  this.overview=undefined;
 }

 private showOverview(data:DmOverview,legend:HTMLElement){
  const box=new T.Box3(),matrix=new T.Matrix4();
  const mesh=new T.InstancedMesh(this.geometry,new T.MeshLambertMaterial(),data.cells.length);
  data.cells.forEach((cell,index)=>{
   const {box:b}=cell;
   const min=new T.Vector3(b[0]-this.localOrigin[0],b[2]-this.localOrigin[1],b[4]-this.localOrigin[2]);
   const max=new T.Vector3(b[1]-this.localOrigin[0],b[3]-this.localOrigin[1],b[5]-this.localOrigin[2]);
   box.expandByPoint(min).expandByPoint(max);
   matrix.makeScale(max.x-min.x,max.y-min.y,max.z-min.z).setPosition(min.add(max).multiplyScalar(.5));
   mesh.setMatrixAt(index,matrix);
  });
  if(data.cells.length)mesh.computeBoundingSphere();
  this.releaseOverview();
  this.overview={data,mesh,box};this.scene.add(mesh);
  this.paintOverview(legend);
  this.toggleOverview(true);
 }

 private overviewLegends=new Map<string,Legend>();
 private paintOverview(legend:HTMLElement){
  const {data,mesh}=this.overview!;
  const model=data.field?overviewLegendModel(data):undefined;
  const custom=data.field?this.overviewLegends.get(data.field):undefined;
  const style=custom??(data.field&&data.numeric?overviewDefaultLegend(data):undefined);
  const pick=style&&model?colorizer(model,style):undefined;
  const observed=data.cells.flatMap(c=>c.mean===undefined?[]:[c.mean]);
  const observedMin=data.range?.min??Math.min(...observed),observedMax=data.range?.max??Math.max(...observed);
  const categories=[...new Set(data.cells.flatMap(c=>!c.mixed&&c.category!==undefined?[c.category]:[]))].sort();
  const palette=new Map(categories.slice(0,16).map((name,i)=>[name,'#'+new T.Color().setHSL((i*.61803398875)%1,.64,.58).getHexString()]));
  const mixed='#a4aabd',missing=style?.nullColor??'#555d71',other='#cf9b59';
  const maxCount=Math.max(2,...data.cells.map(c=>c.count)),color=new T.Color();
  const fmt=(n:number)=>String(Number(n.toPrecision(6)));
  legend.replaceChildren();
  const row=(name:string,swatch:string,exact?:string)=>{
   const item=document.createElement('div'),sample=document.createElement('span');
   if(exact)item.title=exact;
   sample.className='overview-swatch';sample.style.background=swatch;item.append(sample,name);legend.append(item);
  };
  if(data.field){
   const heading=document.createElement('strong');heading.textContent=data.field+(data.units?' · '+data.units:'');legend.append(heading);
   if(data.numeric){
    const range=document.createElement('p');
    range.textContent=data.range?`Bloques tras filtros · Mínimo: ${data.range.min} · Máximo: ${data.range.max}`:'Sin valores numéricos válidos';
    legend.append(range);
   }
   if(!custom&&style&&observedMin===observedMax){
    row('Valor único · '+observedMin,'#'+new T.Color(style.low).lerp(new T.Color(style.high),.5).getHexString());
   }else if(style?.mode==='continuous'&&(custom||observed.length)){
    const ramp=document.createElement('div');ramp.className='overview-ramp';ramp.style.background=`linear-gradient(90deg,${style.low},${style.high})`;
    const labels=document.createElement('div');labels.textContent=`Escala del promedio por grupo · ${fmt(custom?style.min:observedMin)} a ${fmt(custom?style.max:observedMax)}`;legend.append(ramp,labels);
    row('Fuera de rango',style.outside);
   }else if(style?.mode==='intervals'){
    legend.append('Promedio por grupo');
    for(const entry of style.entries){
     const prefix=entry.label?entry.label+' · ':'',end=entry.inclusive?']':')';
     const exact=`${prefix}[${entry.min}, ${entry.max}${end}`;
     const a=fmt(entry.min!),b=fmt(entry.max!);
     row(a===b?exact:`${prefix}[${a}, ${b}${end}`,entry.color,exact);
    }
    row('Fuera de intervalo',style.outside);
   }else if(!data.numeric){
    for(const [name,swatch] of palette)row(name,swatch);
    if(categories.length>palette.size)row('Otras categorías',other);
    if(data.cells.some(c=>c.mixed))row('Categorías mixtas',mixed);
   }
   if(data.cells.some(c=>!c.valid))row('Sin valor',missing);
  }
  if(!data.field){
   const ramp=document.createElement('div');ramp.className='overview-ramp';
   ramp.style.background='linear-gradient(90deg,hsl(198 65% 56%),hsl(47 65% 56%))';
   legend.append(ramp,'1 a '+maxCount.toLocaleString()+' bloques por grupo · escala logarítmica');
  }
  if(this.overviewActive)this.renderOverviewKey();
  data.cells.forEach((cell,i)=>{
   if(!data.field)color.setHSL(.55-.42*Math.log(cell.count)/Math.log(maxCount),.65,.56);
   else if(!cell.valid)color.set(missing);
   else if(!custom&&style&&observedMin===observedMax)color.set(style.low).lerp(new T.Color(style.high),.5);
   else if(pick)color.set(pick(i));
   else color.set(cell.mixed?mixed:palette.get(cell.category!)??other);
   mesh.setColorAt(i,color);
  });
  if(mesh.instanceColor)mesh.instanceColor.needsUpdate=true;
  this.request();
 }

 private toggleOverview(active:boolean){
  this.overviewActive=active;
  if(this.overview)this.overview.mesh.visible=active&&this.fileVisible;
  this.mesh.visible=!active&&this.fileVisible;
  this.select();
  this.panel.classList.toggle('dm-overview-active',active);
  if(active)this.renderOverviewKey();
  else this.renderLegend();
  this.legendBox.hidden=this.legendClosed||(active&&!this.overviewKeyRequested);
  this.fit(undefined,this.layers.size&&!active?[...this.rows]:this.rows);
 }

 private overviewAt(event:MouseEvent){
  if(!this.overview?.mesh.visible)return;
  const r=this.canvas.getBoundingClientRect(),ray=new T.Raycaster();
  this.camera.updateMatrixWorld();
  ray.setFromCamera(new T.Vector2((event.clientX-r.left)*2/r.width-1,1-(event.clientY-r.top)*2/r.height),this.camera);
  const instance=ray.intersectObject(this.overview.mesh,false)[0]?.instanceId;
  return instance===undefined?undefined:this.overview.data.cells[instance];
 }

 private mountSectorControls(initialOverview?:DmOverview){
  const sector=this.sector!;
  const section=document.createElement('section');section.className='dm-sectors';
  const title=document.createElement('h3');title.textContent='Sectores del archivo DM';
  const status=document.createElement('p');status.setAttribute('role','status');
  const controls=document.createElement('fieldset');
  const previous=btn('Anterior',()=>{void load({...sector.request,start:sector.history.at(-1)!},sector.history.slice(0,-1));});
  const next=btn('Siguiente',()=>{void load({...sector.request,start:sector.next!},[...sector.history,sector.request.start]);});
  const reset=btn('Inicio del archivo',()=>{void load({start:0},[]);});
  const jump=inp(String(sector.request.start+1),'number',()=>{});
  jump.min='1';jump.max=String(sector.total);jump.step='1';jump.setAttribute('aria-label','Registro desde el que cargar');
  const jumpLabel=document.createElement('label');jumpLabel.append('Cargar desde el registro ',jump);
  controls.append(previous,next,reset,jumpLabel,btn('Ir al registro',()=>{
   if(!jump.value||!jump.checkValidity()){status.textContent='Introduce un número de registro válido.';return;}
   void load({start:Number(jump.value)-1},[]);
  }));
  const spatial=document.createElement('details'),summary=document.createElement('summary');
  summary.textContent='Buscar por coordenadas XYZ';spatial.append(summary);
  const fields=['X mínima','X máxima','Y mínima','Y máxima','Z mínima','Z máxima'].map((name,index)=>{
   const label=document.createElement('label'),input=inp(String(sector.request.bounds?.[index]??''),'number',()=>{});
   label.append(name,' ',input);spatial.append(label);return input;
  });
  const search=btn('Buscar sector',()=>{
   if(fields.some(field=>!field.value.trim()||!field.checkValidity())){status.textContent='Introduce los seis límites del sector.';return;}
   void load({start:0,bounds:fields.map(field=>Number(field.value)) as DmBounds},[]);
  });
  spatial.append(search);controls.append(spatial);
  const cancel=btn('Cancelar lectura',()=>this.sectorOperation?.abort());cancel.hidden=true;
  const overviewButton=btn('Vista general',()=>{void overview();});
  const sectorButton=btn('Ver sector cargado',()=>{
   this.toggleOverview(false);setMode();status.textContent=describe();
  });
  const analysis=document.createElement('fieldset'),analysisTitle=document.createElement('legend');
  analysisTitle.textContent='Leyenda y filtros del modelo';analysis.append(analysisTitle);
  const columns=this.model.columns.map(({name,numeric})=>({name,numeric}));
  const attribute=document.createElement('select');
  attribute.setAttribute('aria-label','Atributo de la vista general');
  attribute.append(new Option('Cantidad de bloques',''),...columns.map(c=>new Option(c.name,c.name)));
  const label=document.createElement('label');label.append('Colorear por ',attribute);
  const join=document.createElement('select');join.setAttribute('aria-label','Combinar condiciones');
  join.append(new Option('Cumplir todas (AND)','AND'),new Option('Cumplir cualquiera (OR)','OR'));
  const filterHeading=document.createElement('h4');filterHeading.textContent='Filtros por atributo';
  const conditions=document.createElement('div');
  const rows:{field:HTMLSelectElement;op:HTMLSelectElement;input:HTMLInputElement;upper:HTMLInputElement;enabled:HTMLInputElement}[]=[];
  const addCondition=()=>{
   const row=document.createElement('div');row.className='dm-overview-filter';
   const field=sel(columns.map(c=>c.name),attribute.value||columns[0].name,()=>refresh());
   field.setAttribute('aria-label','Atributo del filtro');
   const op=document.createElement('select');op.setAttribute('aria-label','Operador del filtro');
   const input=inp('','number',()=>{});input.setAttribute('aria-label','Valor del filtro');
   const upper=inp('','number',()=>{});upper.setAttribute('aria-label','Máximo del filtro');upper.placeholder='Máximo';upper.hidden=true;
   const enabled=inp('','checkbox',()=>{});enabled.checked=true;
   const toggle=document.createElement('label');toggle.append(enabled,' Activa');
   const refresh=()=>{
    const numeric=columns.find(c=>c.name===field.value)!.numeric;
    const ops=numeric?['=','!=','>','>=','<','<=','between']:['=','!='];
    op.replaceChildren(...[...ops,'null','not-null'].map(v=>new Option(v==='null'?'Sin valor':v==='not-null'?'Con valor':v==='between'?'Entre (inclusive)':v,v)));
    input.type=numeric?'number':'text';input.hidden=false;input.value='';upper.hidden=true;upper.value='';input.placeholder='Valor';
   };
   op.onchange=()=>{input.hidden=['null','not-null'].includes(op.value);upper.hidden=op.value!=='between';input.placeholder=upper.hidden?'Valor':'Mínimo';};
   const condition={field,op,input,upper,enabled};rows.push(condition);
   row.append(field,op,input,upper,toggle,btn('Quitar',()=>{rows.splice(rows.indexOf(condition),1);row.remove();}));
   conditions.append(row);refresh();return {...condition,refresh};
  };
  const overviewLegend=document.createElement('div');overviewLegend.className='dm-overview-legend';
  const legendEditor=document.createElement('details'),legendSummary=document.createElement('summary'),legendFields=document.createElement('div');
  legendSummary.textContent='Editar escala y rangos';legendEditor.open=true;legendEditor.append(legendSummary,legendFields);legendEditor.hidden=true;
  const editLegend=()=>{
   const data=this.overview?.data;
   legendEditor.hidden=!data?.numeric||!data.range;
   legendFields.replaceChildren();
   if(!data?.numeric||!data.range)return;
   let draft=structuredClone(this.overviewLegends.get(data.field!)??overviewDefaultLegend(data));
   const error=document.createElement('p');error.setAttribute('role','alert');
   const fields=document.createElement('div');
   const upload=document.createElement('input');upload.type='file';upload.accept='.json';upload.hidden=true;
   const field=(host:HTMLElement,name:string,input:HTMLElement)=>{
    const label=document.createElement('label');input.setAttribute('aria-label',name);label.append(name+' ',input);host.append(label);
   };
   const number=(value:number|undefined,set:(v:number)=>void)=>inp(value===undefined?'':String(value),'number',v=>set(v.trim()?Number(v):NaN));
   const redraw=()=>{
    fields.replaceChildren();
    const mode=sel(['Continua','Por intervalos'],draft.mode==='intervals'?'Por intervalos':'Continua',v=>{
     draft.mode=v==='Continua'?'continuous':'intervals';
     if(draft.mode==='intervals'&&!draft.entries.length){
      try{draft.entries=equalOverviewIntervals(draft,5);error.textContent='';}
      catch(e){error.textContent=e instanceof Error?e.message:String(e);}
     }
     redraw();
    });
    field(fields,'Escala',mode);
    if(data.range?.min===data.range?.max)fields.append('Valor constante. Amplía los límites para generar intervalos.');

    field(fields,draft.mode==='intervals'?'Mínimo para generar':'Mínimo',number(draft.min,v=>draft.min=v));
    field(fields,draft.mode==='intervals'?'Máximo para generar':'Máximo',number(draft.max,v=>draft.max=v));
    field(fields,'Color sin valor',inp(draft.nullColor,'color',v=>draft.nullColor=v));
    field(fields,'Color fuera de rango',inp(draft.outside,'color',v=>draft.outside=v));
    if(draft.mode==='continuous'){
     field(fields,'Color mínimo',inp(draft.low,'color',v=>draft.low=v));
     field(fields,'Color máximo',inp(draft.high,'color',v=>draft.high=v));
     return;
    }
    let count=draft.entries.length||5;
    const segments=number(count,v=>count=v);segments.min='2';segments.max='64';segments.step='1';
    field(fields,'Cantidad de intervalos',segments);
    fields.append(btn('Generar intervalos iguales',()=>{
     try{draft.entries=equalOverviewIntervals(draft,count);redraw();error.textContent='';}
     catch(e){error.textContent=e instanceof Error?e.message:String(e);}
    }));
    const intervals=document.createElement('div');intervals.className='dm-legend-intervals';
    draft.entries.forEach((entry,i)=>{
     const group=document.createElement('fieldset'),heading=document.createElement('legend');group.className='dm-legend-interval';
     heading.textContent=`Intervalo ${i+1}`;group.append(heading);
     field(group,'Etiqueta',inp(entry.label,'text',v=>entry.label=v));
     const limits=document.createElement('div');limits.className='dm-legend-limits';
     field(limits,'Desde',number(entry.min,v=>entry.min=v));
     field(limits,'Hasta',number(entry.max,v=>entry.max=v));
     const swatch=inp(entry.color,'color',v=>entry.color=v);
     const hex=inp(entry.color,'text',v=>{
      entry.color=v.trim();
      if(/^#[0-9a-f]{6}$/i.test(entry.color))swatch.value=entry.color;
     });
     hex.maxLength=7;
     swatch.oninput=()=>{entry.color=swatch.value;hex.value=swatch.value;};
     field(limits,'Color',swatch);field(limits,'Código HEX',hex);group.append(limits);
     const inclusive=inp('','checkbox',()=>entry.inclusive=inclusive.checked);inclusive.checked=!!entry.inclusive;
     field(group,'Incluir el límite superior',inclusive);
     group.append(btn('Quitar intervalo',()=>{draft.entries.splice(i,1);redraw();}));
     intervals.append(group);
    });
    fields.append(intervals,btn('Añadir intervalo',()=>{
     if(draft.entries.length>=64){error.textContent='Se admiten hasta 64 intervalos.';return;}
     draft.entries.push({label:'',color:draft.high,min:draft.entries.at(-1)?.max??draft.min,max:undefined});
     redraw();
    }));
   };
   const apply=()=>{
    if(this.overview?.data!==data)return;
    try{
     const checked=structuredClone(draft);
     if(checked.mode==='intervals')checked.entries.sort((a,b)=>(a.min??NaN)-(b.min??NaN));
     checkOverviewLegend(data,checked);this.overviewLegends.set(data.field!,checked);
     draft=structuredClone(checked);redraw();error.textContent='';this.paintOverview(overviewLegend);
    }catch(e){error.textContent=e instanceof Error?e.message:String(e);}
   };
   upload.onchange=async()=>{
    try{
     const file=upload.files?.[0];if(!file)return;
     if(file.size>1024*1024)throw Error('El archivo de leyenda excede 1 MiB.');
     const payload=JSON.parse(await file.text());
     if(payload.format!=='mx-cad-overview-legend'||payload.version!==1)throw Error('Archivo de leyenda incompatible.');
     checkOverviewLegend(data,payload.legend);
     draft=payload.legend;apply();
    }catch(e){error.textContent=e instanceof Error?e.message:String(e);}
    finally{upload.value='';}
   };
   legendFields.append(fields,error,btn('Aplicar escala',apply),btn('Restablecer automática',()=>{
    this.overviewLegends.delete(data.field!);this.paintOverview(overviewLegend);editLegend();
   }),btn('Guardar leyenda JSON',()=>{
    try{checkOverviewLegend(data,draft);save(data.field+'-leyenda.json',JSON.stringify({format:'mx-cad-overview-legend',version:1,legend:draft},null,2),'application/json');}
    catch(e){error.textContent=e instanceof Error?e.message:String(e);}
   }),btn('Cargar leyenda JSON',()=>upload.click()),upload);
   redraw();
  };
  attribute.onchange=()=>void overview({...this.overviewQuery,field:attribute.value||undefined});
  analysis.append(label,overviewLegend,legendEditor,filterHeading,join,conditions,btn('Añadir condición',addCondition),btn('Aplicar filtros',()=>{
   const selected:(Filter|Condition)[]=[];
   for(const {field,op,input,upper,enabled} of rows){
    if(!enabled.checked)continue;
    const numeric=columns.find(c=>c.name===field.value)!.numeric;
    if(!input.hidden&&(!input.value.trim()||!input.checkValidity())){status.textContent='Completa el valor de cada condición.';return;}
    if(op.value==='between'){
     if(!upper.value.trim()||!upper.checkValidity()||Number(input.value)>Number(upper.value)){status.textContent='Introduce un mínimo y un máximo válidos para Entre.';return;}
     selected.push({join:'AND',children:[{field:field.value,op:'>=',value:Number(input.value)},{field:field.value,op:'<=',value:Number(upper.value)}]});
    }else selected.push({field:field.value,op:op.value,...(input.hidden?{}:{value:numeric?Number(input.value):input.value})});
   }
   void overview({field:attribute.value||undefined,filter:selected.length?{join:join.value as 'AND'|'OR',children:selected}:undefined});
  }),btn('Limpiar filtros',()=>{
   rows.length=0;conditions.replaceChildren();void overview({field:attribute.value||undefined});
  }));
  section.append(title,overviewButton,sectorButton,status,analysis,controls,cancel);
  this.panel.prepend(section);
  const describe=()=>`${sector.request.bounds?'Búsqueda XYZ · ':'Orden del archivo · '}${this.model.count.toLocaleString()} bloques cargados · ${sector.total.toLocaleString()} en el archivo · desde el registro ${(sector.request.start+1).toLocaleString()}. Filtros y CSV del sector actual.`;
  const describeOverview=()=>`Vista general · ${this.overview!.data.total.toLocaleString()} bloques en el archivo · ${this.overview!.data.matched.toLocaleString()} coinciden · ${this.overview!.data.cells.length.toLocaleString()} grupos. Haz doble clic en un grupo para ver sus bloques originales.`;
  const setMode=()=>{
   sectorButton.hidden=!this.overviewActive;controls.hidden=this.overviewActive;
   overviewButton.disabled=this.overviewActive;analysis.hidden=!this.overviewActive;
  };
  const overview=async(request=this.overviewQuery)=>{
   if(this.sectorOperation)return;
   const operation=new AbortController();
   this.sectorOperation=operation;controls.disabled=true;analysis.disabled=true;overviewButton.disabled=true;sectorButton.disabled=true;cancel.hidden=false;
   status.textContent='Leyendo el modelo completo por partes…';
   try{
    const cached=JSON.stringify(request)===JSON.stringify(this.overviewQuery)?this.overview?.data??this.overviewCache:undefined;
    const data=cached??await this.readOverview(sector.file,request,operation.signal,message=>status.textContent=message);
    this.overviewQuery=request;
    this.showOverview(data,overviewLegend);editLegend();status.textContent=describeOverview();
   }catch(error){status.textContent=operation.signal.aborted?'Lectura cancelada. '+(this.overviewActive?describeOverview():describe()):String(error);}
   finally{window.dispatchEvent(new Event('mx:session-change'));this.sectorOperation=undefined;controls.disabled=false;analysis.disabled=false;sectorButton.disabled=false;cancel.hidden=true;attribute.value=this.overviewQuery.field??'';setMode();}
  };
  this.canvas.addEventListener('dblclick',event=>{
   if(!this.overviewActive||this.sectorOperation)return;
   const cell=this.overviewAt(event);
   if(cell)void load({start:cell.first,end:cell.end,bounds:cell.center,...(this.overviewQuery.filter?{filter:this.overviewQuery.filter}:{})},[]);
  });
  const update=()=>{previous.disabled=!sector.history.length;next.disabled=sector.next===null;};
  const load=async(request:DmSectorRequest,history:number[])=>{
   if(this.sectorOperation)return;
   const operation=new AbortController();
   this.sectorOperation=operation;controls.disabled=true;analysis.disabled=true;overviewButton.disabled=true;sectorButton.disabled=true;cancel.hidden=false;
   status.textContent='Leyendo sector DM…';
   try{
    const result=await this.readSector(sector.file,request,operation.signal,message=>status.textContent=message);
    if(!result.model){
     if(request.bounds&&sector.request.bounds&&request.start===sector.next)sector.next=null;
     status.textContent='Sin bloques en el rango solicitado. '+(this.overviewActive?describeOverview():describe());return;
    }
    cancel.hidden=true;
    const overviewData=this.overview?.data;
    if(this.overviewActive)this.toggleOverview(false);
    await this.loadModel(result.model,sector.file.name,operation.signal,message=>status.textContent=message);
    // The overview uses the sector origin. Rebuild its matrices only when shown again.
    if(overviewData){this.releaseOverview();this.overviewCache=overviewData;}
    if(request.bounds)fields.forEach((field,i)=>field.value=String(request.bounds![i]));
    else fields.forEach(field=>field.value='');
    Object.assign(sector,{request,history,next:result.next});jump.value=String(request.start+1);
    status.textContent=describe();
   }catch(error){status.textContent=operation.signal.aborted?'Lectura cancelada. '+(this.overviewActive?describeOverview():describe()):String(error);}
   finally{window.dispatchEvent(new Event('mx:session-change'));this.sectorOperation=undefined;controls.disabled=false;analysis.disabled=false;sectorButton.disabled=false;cancel.hidden=true;setMode();update();}
  };
  attribute.value=this.overviewQuery.field??'';
  const filter=this.overviewQuery.filter;
  if(filter){
   join.value=filter.join;
   for(const criterion of filter.children){
    const pair='children' in criterion?criterion.children:undefined;
    const first=pair?.[0]??criterion,second=pair?.[1];
    if('children' in first||second&&'children' in second)continue;
    const row=addCondition();
    row.field.value=first.field;row.refresh();
    row.op.value=second?'between':first.op;
    row.op.dispatchEvent(new Event('change'));
    row.input.value=String(first.value??'');
    row.upper.value=String(second?.value??'');
   }
  }
  if(initialOverview){this.showOverview(initialOverview,overviewLegend);editLegend();}
  status.textContent=initialOverview?describeOverview():describe();setMode();update();
 }

 private draftBlock?:any;
 private mixedCad:MixedInput['cad']=[];
 private mixed?:MixedLayers;private mixedActive?:string;private activeOpacity=1;private activeTint?:string;
 private get model(){if(!this.source)throw Error('Modelo no cargado.');return this.source;}
 private matrix(i:number){const m=this.model,mat=this.basis.clone().scale(new T.Vector3(m.sizes[i*3],m.sizes[i*3+1],m.sizes[i*3+2]));mat.setPosition(m.positions[i*3]-this.localOrigin[0],m.positions[i*3+1]-this.localOrigin[1],m.positions[i*3+2]-this.localOrigin[2]);return mat;}
 private apply(){try{validateFilter(this.model,this.filter);const start=performance.now(),predicate=compileFilter(this.model,this.filter),rows:number[]=[],matching:number[]=[];for(let i=0;i<this.model.count;i++){if(!predicate(i))continue;matching.push(i);if(this.hidden.has(i)||this.isolate!==undefined&&i!==this.isolate)continue;if(Object.entries(this.spatial).some(([k,r])=>{const a='xyz'.indexOf(k),n=this.model.positions[i*3+a];return n<r[0]||n>r[1];}))continue;rows.push(i);}const same=rows.length===this.rows.length&&rows.every((v,i)=>v===this.rows[i]);this.filtered=matching;if(!same){this.rows=rows;this.visible.fill(0);rows.forEach((row,i)=>{this.visible[row]=1;this.mesh.setMatrixAt(i,this.matrix(row));});this.mesh.count=rows.length;this.mesh.instanceMatrix.needsUpdate=true;}if(this.selected!==undefined&&!this.visible[this.selected])this.select(undefined);this.recolor();this.status.textContent=`Totales: ${this.model.count.toLocaleString()} · Coincidentes: ${matching.length.toLocaleString()} · Visibles antes del recorte GPU: ${rows.length.toLocaleString()}`;this.state.textContent=describe(this.filter)+' · Franjas: '+JSON.stringify(this.spatial)+' · Recorte GPU: '+JSON.stringify(this.clips)+(this.isolate!==undefined?' · Aislamiento activo':'')+(this.hidden.size?' · Ocultos: '+this.hidden.size:'');this.updateStats();this.metrics.filterMs=performance.now()-start;this.request();}catch(e){this.fail(e);}}
 private recolor(){const start=performance.now(),legend=this.legends[this.active],fn=colorizer(this.model,legend),c=new T.Color();this.rows.forEach((row,i)=>this.mesh.setColorAt(i,c.set(this.activeTint??fn(row))));if(this.mesh.instanceColor)this.mesh.instanceColor.needsUpdate=true;this.material.opacity=legend.opacity*this.activeOpacity;this.material.transparent=this.material.opacity<1;this.material.depthWrite=this.material.opacity===1;this.material.needsUpdate=true;this.metrics.recolorMs=performance.now()-start;this.renderLegend();this.request();}
 private fail(e:unknown){this.error.textContent=String(e);}
 private makeUI(){const title=document.createElement('h2');title.textContent='Modelo de bloques · '+this.name;this.error.className='block-error';this.error.setAttribute('role','alert');this.status.setAttribute('role','status');this.panel.append(title,this.error,this.status,this.state);const detail=(label:string,child:HTMLElement,open=false)=>{const d=document.createElement('details');d.open=open;const s=document.createElement('summary');s.textContent=label;d.append(s,child);this.panel.append(d);};const representation=document.createElement('label');representation.textContent='Representación ';representation.append(sel(['Sólido','Wireframe'],'Sólido',v=>{this.material.wireframe=v==='Wireframe';const mode=this.props.querySelector('[data-representation]');if(mode)mode.textContent=this.material.wireframe?'Alámbrico':'Sólido';this.request();}));representation.querySelector('select')!.setAttribute('aria-label','Representación');this.panel.append(representation);detail('Filtros por atributos',this.filterUI,true);detail('Leyendas guardadas',this.library,true);detail('Editor de leyenda',this.editor);const cuts=document.createElement('div');this.cutsUI(cuts);detail('Cortes y ocultación',cuts);detail('Propiedades del bloque seleccionado',this.props,true);detail('Estadísticas del filtro de atributos',this.stats);this.props.textContent='Selecciona un bloque. Escape limpia la selección.';
 const exports=document.createElement('div');exports.append(btn('CSV · coincidentes por atributos',()=>save(this.name+'-filtrados.csv',csv(this.model,this.filtered),'text/csv;charset=utf-8')),btn('CSV · visibles antes del recorte GPU',()=>save(this.name+'-visibles.csv',csv(this.model,this.rows),'text/csv;charset=utf-8')),btn('Guardar leyendas y filtros JSON',()=>save(this.name+'-config.json',config(this.legends,this.filter,this.model),'application/json')));const upload=document.createElement('input');upload.type='file';upload.accept='.json';upload.hidden=true;upload.onchange=async()=>{try{const f=upload.files?.[0];if(!f)return;const c=readConfig(this.model,await f.text());if(c.fieldTypes)for(const[name,numeric]of Object.entries(c.fieldTypes))column(this.model,name).numeric=numeric;this.panel.querySelectorAll<HTMLSelectElement>('[data-field-type]').forEach(s=>s.value=column(this.model,s.dataset.fieldType!).numeric?'Numérico':'Categórico');this.legends=c.legends;this.active=0;this.filter=c.filter;this.draft=structuredClone(c.filter);this.renderFilters();this.renderLibrary();this.renderEditor();this.apply();}catch(e){this.fail(e);}finally{upload.value='';}};exports.append(btn('Cargar leyendas y filtros JSON',()=>upload.click()),upload,btn('PNG con leyenda',()=>this.png(true)),btn('PNG sin leyenda',()=>this.png(false)));detail('Exportación local',exports,true);
 const interpretation=document.createElement('div');const message=document.createElement('p');message.textContent='El tipo almacenado se conserva. Puedes interpretar códigos numéricos como categorías; los datos originales no cambian. Cambiar esta interpretación restablece filtros y leyendas de la sesión; guarda antes tu JSON.';interpretation.append(message);this.model.columns.forEach(c=>{const label=document.createElement('label');label.textContent=c.name+' ';const typeSelect=sel(['Numérico','Categórico'],c.numeric?'Numérico':'Categórico',v=>{if(v==='Numérico'&&!(c.data instanceof Float64Array)&&typeof c.implicit!=='number'){this.fail('Esta columna de texto no es numérica. Vuelve a importarla con una asignación numérica.');return;}c.numeric=v==='Numérico';this.draft={join:'AND',children:[]};this.filter=structuredClone(this.draft);this.legends=[defaultLegend(this.model,c.name)];this.active=0;this.renderFilters();this.renderLibrary();this.renderEditor();this.apply();});typeSelect.dataset.fieldType=c.name;label.append(typeSelect);interpretation.append(label);});detail('Interpretación de campos',interpretation);
 const compatibility=document.createElement('pre');compatibility.textContent=this.model.format+'\nUnidades: '+this.model.units+'\nOrigen local reversible: '+this.model.origin.join(', ')+'\n\n'+this.model.warnings.join('\n\n')+'\n\nLos JSON guardan filtros y leyendas; no contienen el modelo, cortes ni ocultaciones. CSV no escribe Datamine nativo.';detail('Compatibilidad y metadatos',compatibility);const perf=document.createElement('div'),values=document.createElement('pre');perf.append(btn('Actualizar mediciones',()=>values.textContent=JSON.stringify({...this.model.timings,...this.metrics,records:this.model.count,visible:this.rows.length,note:'Tiempos CPU; no son FPS ni tiempos GPU.'},null,2)),values);detail('Rendimiento de esta sesión',perf);
 this.legendBox.className='block-legend';const header=document.createElement('header'),heading=document.createElement('strong');heading.textContent='Leyenda';const close=btn('×',()=>{this.legendClosed=true;this.legendBox.hidden=true;});
 close.setAttribute('aria-label','Cerrar leyenda gráfica');
 const collapse=btn('− / ＋',()=>{this.legendContent.hidden=!this.legendContent.hidden;});
 collapse.setAttribute('aria-label','Contraer o expandir leyenda');
 header.append(heading,collapse,close);
 this.legendBox.setAttribute('aria-label','Leyenda gráfica');
 this.legendBox.setAttribute('role','region');
 this.legendBox.addEventListener('pointerdown',e=>e.stopPropagation());
 this.legendBox.addEventListener('pointerup',()=>this.keepLegendInside());
 this.legendBox.addEventListener('dblclick',e=>e.stopPropagation());
 this.legendBox.addEventListener('wheel',e=>e.stopPropagation());
 this.legendBox.append(header,this.legendContent);this.stage.append(this.legendBox);let drag:{x:number;y:number;left:number;top:number}|undefined;header.onpointerdown=e=>{if((e.target as HTMLElement).closest('button'))return;const r=this.legendBox.getBoundingClientRect(),s=this.stage.getBoundingClientRect();drag={x:e.clientX,y:e.clientY,left:r.left-s.left,top:r.top-s.top};header.setPointerCapture(e.pointerId);};header.onpointermove=e=>{if(!drag)return;this.legendBox.style.left=Math.max(0,Math.min(this.stage.clientWidth-this.legendBox.offsetWidth,drag.left+e.clientX-drag.x))+'px';this.legendBox.style.top=Math.max(0,Math.min(this.stage.clientHeight-this.legendBox.offsetHeight,drag.top+e.clientY-drag.y))+'px';this.legendBox.style.bottom='auto';};header.onpointerup=header.onpointercancel=()=>drag=undefined;this.renderFilters();this.renderLibrary();this.renderEditor();}
 private renderFilters(){this.filterUI.replaceChildren();const build=(f:Filter|Condition,parent?:Filter,index=0):HTMLElement=>{const box=document.createElement('fieldset'),enabled=inp('','checkbox',()=>{}),label=document.createElement('label');enabled.checked=f.enabled!==false;enabled.onchange=()=>f.enabled=enabled.checked;label.textContent='Activo ';label.append(enabled);box.append(label);if(parent)box.append(btn('Eliminar',()=>{parent.children.splice(index,1);this.renderFilters();}));if('children'in f){box.append(sel(['AND','OR'],f.join,v=>f.join=v as 'AND'|'OR'),btn('＋ Condición',()=>{const c=this.model.columns[0];f.children.push({field:c.name,op:'=',value:c.numeric?0:''});this.renderFilters();}),btn('＋ Grupo',()=>{f.children.push({join:'AND',children:[]});this.renderFilters();}));f.children.forEach((c,i)=>box.append(build(c,f,i)));}else{const c=column(this.model,f.field);box.append(sel(this.model.columns.map(c=>c.name),f.field,v=>{f.field=v;f.op='=';f.value=column(this.model,v).numeric?0:'';this.renderFilters();}),sel(c.numeric?['=','!=','>','>=','<','<=','in','null','not-null']:['=','!=','in','null','not-null'],f.op,v=>{f.op=v;if(v==='in')f.value=[];else f.value=c.numeric?0:'';this.renderFilters();}));if(f.op==='in'){const values=new Set<string>();for(let i=0;i<this.model.count;i++){const v=value(c,i);if(v!==null)values.add(String(v));}if(values.size>10000){const text=document.createElement('textarea');text.placeholder='Lista JSON de categorías, por ejemplo ["1","2"]';text.value=JSON.stringify(f.value);text.onchange=()=>{try{f.value=JSON.parse(text.value);}catch(e){this.fail(e);}};box.append(text);}else{const multi=document.createElement('select');multi.multiple=true;multi.size=5;for(const v of values){const o=new Option(v,v);o.selected=Array.isArray(f.value)&&f.value.includes(v);multi.append(o);}multi.onchange=()=>f.value=Array.from(multi.selectedOptions).map(o=>o.value);box.append(multi);}}else if(!['null','not-null'].includes(f.op))box.append(inp(String(f.value??''),c.numeric?'number':'text',v=>f.value=c.numeric?(v.trim()?Number(v):NaN):v));}return box;};this.filterUI.append(build(this.draft),btn('Aplicar filtros',()=>{try{validateFilter(this.model,this.draft);this.filter=structuredClone(this.draft);this.error.textContent='';this.apply();}catch(e){this.fail(e);}}),btn('Restablecer filtros',()=>{this.filter={join:'AND',children:[]};this.draft=structuredClone(this.filter);this.renderFilters();this.apply();}));}
 private renderLibrary(){this.library.replaceChildren();const list=document.createElement('select');list.setAttribute('aria-label','Leyenda activa');this.legends.forEach((l,i)=>list.append(new Option(l.name,String(i))));list.value=String(this.active);list.onchange=()=>{this.active=Number(list.value);this.renderEditor();this.recolor();};this.library.append(list,btn('Nueva',()=>{this.legends.push(defaultLegend(this.model));this.active=this.legends.length-1;this.renderLibrary();this.renderEditor();this.recolor();}),btn('Duplicar',()=>{const l=structuredClone(this.legends[this.active]);l.name+=' · copia';this.legends.push(l);this.active=this.legends.length-1;this.renderLibrary();this.renderEditor();}),btn('Eliminar',()=>{this.legends.splice(this.active,1);if(!this.legends.length)this.legends.push(defaultLegend(this.model));this.active=0;this.renderLibrary();this.renderEditor();this.recolor();}));const note=document.createElement('p');note.textContent='Límites fijos al filtrar. Guarda JSON para reutilizar las leyendas.';this.library.append(note);}
 private renderEditor(){const l=structuredClone(this.legends[this.active]);this.editor.replaceChildren();const field=(name:string,control:HTMLElement)=>{const label=document.createElement('label');label.textContent=name+' ';control.setAttribute('aria-label',name);label.append(control);this.editor.append(label);};field('Nombre',inp(l.name,'text',v=>l.name=v));field('Atributo',sel(this.model.columns.map(c=>c.name),l.field,v=>{this.legends[this.active]=defaultLegend(this.model,v);this.renderLibrary();this.renderEditor();this.recolor();}));field('Modo',sel(['uniform','continuous','intervals','categories'],l.mode,v=>{l.mode=v as Legend['mode'];if(v==='intervals'&&!l.entries.some(e=>e.min!==undefined))l.entries=[{label:'Intervalo',min:l.min,max:l.max,inclusive:true,color:l.color}];if(v==='categories'&&!l.entries.some(e=>e.value!==undefined)){const c=column(this.model,l.field),values=new Set<string>();for(let i=0;i<this.model.count;i++){const v=value(c,i);if(v!==null)values.add(String(v));if(values.size>10000){this.fail('Más de 10000 categorías: crea una selección explícita de entradas o usa otra escala.');break;}}l.entries=[...values].slice(0,10000).map((v,i)=>({label:v,value:v,color:['#56b4e9','#009e73','#e69f00','#cc79a7','#d55e00'][i%5]}));}modeEntries();}));field('Unidades del atributo',inp(l.units,'text',v=>l.units=v));for(const [key,label]of [['color','Uniforme'],['low','Mínimo'],['high','Máximo'],['nullColor','Nulos'],['outside','Fuera de rango / sin correspondencia']] as const)field(label,inp(l[key],'color',v=>l[key]=v));const lower=inp(String(l.min),'number',v=>l.min=v.trim()?Number(v):NaN);
 const upper=inp(String(l.max),'number',v=>l.max=v.trim()?Number(v):NaN);
 field('Límite mínimo',lower);field('Límite máximo',upper);
 const selected=column(this.model,l.field);
 if(selected.numeric){
  let min=Infinity,max=-Infinity;
  for(let i=0;i<this.model.count;i++){
   const v=value(selected,i);
   if(typeof v==='number'){min=Math.min(min,v);max=Math.max(max,v);}
  }
  const range=document.createElement('p');
  range.textContent=min<=max?`${this.sector?'Sector':'Modelo'} · Mínimo: ${min} · Máximo: ${max}`:'Sin valores numéricos válidos';
  this.editor.append(range);
  if(min===max){
   range.append(' · Valor constante. Define límites distintos para crear intervalos.');
   if(l.mode==='continuous'&&l.min===min&&l.max===min+1)upper.value=String(l.max=max);
  }
  if(min<max)this.editor.append(btn('Usar límites detectados',()=>{
   lower.value=String(l.min=min);upper.value=String(l.max=max);
  }));
 }
 field('Opacidad 0–1',inp(String(l.opacity),'number',v=>l.opacity=Number(v)));
 const entries=document.createElement('div');let page=0;const modeEntries=()=>{
  entries.replaceChildren();
  if(l.mode==='intervals'&&selected.numeric){
   const count=inp(String(l.entries.length>1?l.entries.length:5),'number',()=>{});
   count.min='2';count.max='64';count.step='1';
   const label=document.createElement('label');label.append('Cantidad de intervalos ',count);
   entries.append(label,btn('Generar intervalos iguales',()=>{
    try{
     l.entries=equalOverviewIntervals(l,Number(count.value));
     page=0;this.error.textContent='';modeEntries();
    }catch(e){this.fail(e);}
   }));
  }
  const start=page*40;const info=document.createElement('p');info.textContent=`Entradas ${start+1}–${Math.min(start+40,l.entries.length)} / ${l.entries.length}. Intervalos [mínimo,máximo); marca incluir máximo si corresponde.`;entries.append(info);l.entries.slice(start,start+40).forEach((e,j)=>{const i=start+j,row=document.createElement('fieldset');row.append(inp(e.label,'text',v=>e.label=v),inp(e.color,'color',v=>e.color=v));if(l.mode==='categories')row.append(inp(e.value??'','text',v=>e.value=v));if(l.mode==='intervals'){for(const [key,text] of [['min','Desde'],['max','Hasta']] as const){
   const limit=document.createElement('label');
   limit.append(text+' ',inp(String(e[key]??''),'number',v=>e[key]=v.trim()?Number(v):NaN));row.append(limit);
  }const label=document.createElement('label');label.textContent='Incluir máximo ';const check=inp('','checkbox',()=>{});check.checked=!!e.inclusive;check.onchange=()=>e.inclusive=check.checked;label.append(check);row.append(label);}row.append(btn('↑',()=>{if(i)[l.entries[i-1],l.entries[i]]=[l.entries[i],l.entries[i-1]];modeEntries();}),btn('Eliminar entrada',()=>{l.entries.splice(i,1);modeEntries();}));entries.append(row);});entries.append(btn('← Entradas',()=>{page=Math.max(0,page-1);modeEntries();}),btn('Entradas →',()=>{page=Math.min(Math.max(0,Math.ceil(l.entries.length/40)-1),page+1);modeEntries();}),btn('＋ Entrada',()=>{l.entries.push({label:'Nueva',color:l.color,value:'',min:0,max:1});page=Math.floor((l.entries.length-1)/40);modeEntries();}));};this.editor.append(entries);modeEntries();this.editor.append(btn('Guardar y aplicar leyenda',()=>{try{
   if(l.mode==='intervals')l.entries.sort((a,b)=>a.min!-b.min!);

   validateLegend(this.model,l);this.legends[this.active]=l;this.error.textContent='';this.renderLibrary();this.recolor();}catch(e){this.fail(e);}}));}
 private legendRows(){const l=this.legends[this.active];const rows=l.mode==='uniform'?[{label:'Uniforme',color:l.color}]:l.mode==='continuous'?[{label:String(l.min),color:l.low},{label:String(l.max),color:l.high}]:l.entries.map(e=>({label:e.label+(l.mode==='intervals'?` [${e.min}, ${e.max}${e.inclusive?']':')'}`:` = ${e.value}`),color:e.color}));return[...rows,{label:'Nulos',color:l.nullColor},{label:'Fuera de rango / sin correspondencia',color:l.outside}];}
 private legendClosed=false;
 private overviewKeyRequested=false;
 private statistics?:HTMLDialogElement;
 private renderOverviewKey(){
  const key=this.panel.querySelector('.dm-overview-legend');
  if(!key)return;
  this.legendBox.querySelector('strong')!.textContent=key.querySelector('strong')?.textContent??'Cantidad de bloques';
  const items=Array.from(key.childNodes).filter(node=>node.nodeName!=='STRONG').map(node=>node.cloneNode(true));
  this.legendContent.replaceChildren(...items);
  const range=this.legendContent.querySelector('p');
  const values=this.overview?.data.range;
  if(range&&values){
   range.title=range.textContent??'';
   range.textContent='Mín. '+Number(values.min.toPrecision(6))+' · Máx. '+Number(values.max.toPrecision(6));
  }
 }
 blockTool(action:string){
  if(action==='stats'){
   this.statistics?.close();
   this.statistics=openStatistics({model:this.model,rows:this.filtered,file:this.sector?.file,
    overview:this.overviewActive,filter:this.overviewQuery.filter});
   return;
  }
  if(action==='show'){
   this.overviewKeyRequested=true;this.legendClosed=false;
   this.legendBox.hidden=false;this.legendContent.hidden=false;
   this.renderLegend();
   this.keepLegendInside();
   return;
  }
  const filters=action==='filters';
  const target=this.overviewActive?this.panel.querySelector<HTMLElement>(filters?'.dm-sectors h4':'[aria-label="Atributo de la vista general"]'):(filters?this.filterUI:this.editor);
  if(!target)return;
  const details=target.closest('details');
  if(details)details.open=true;
  if(this.overviewActive&&!filters){
   const editor=this.panel.querySelector<HTMLDetailsElement>('.dm-sectors details');
   if(editor)editor.open=true;
  }
  requestAnimationFrame(()=>{
   target.scrollIntoView({block:'start'});
   target.animate([{backgroundColor:'#e6ab4450'},{backgroundColor:'transparent'}],{duration:1100});
  });
 }
 private keepLegendInside(){
  const box=this.legendBox;
  if(box.hidden||!this.stage.clientWidth)return;
  if(box.offsetLeft+box.offsetWidth>this.stage.clientWidth)box.style.left=Math.max(0,this.stage.clientWidth-box.offsetWidth)+'px';
  if(box.offsetTop+box.offsetHeight>this.stage.clientHeight||box.offsetTop<0){
   box.style.top=Math.max(0,this.stage.clientHeight-box.offsetHeight)+'px';box.style.bottom='auto';
  }
 }
 private renderLegend(){if(this.overviewActive){this.renderOverviewKey();return;}if(!this.legendBox.querySelector('strong'))return;const l=this.legends[this.active];this.legendBox.querySelector('strong')!.textContent=l.name+' · '+l.field+(l.units?' ('+l.units+')':'');this.legendContent.replaceChildren();if(l.mode==='continuous'){const gradient=document.createElement('div');gradient.style.cssText=`height:14px;background:linear-gradient(to right,${l.low},${l.high})`;gradient.setAttribute('aria-label','Escala continua');this.legendContent.append(gradient);}const rows=this.legendRows();let loaded=0;const more=()=>{const end=Math.min(loaded+200,rows.length);for(let i=loaded;i<end;i++){const row=document.createElement('div'),swatch=document.createElement('i'),text=document.createElement('span');swatch.style.background=rows[i].color;text.textContent=rows[i].label;row.append(swatch,text);this.legendContent.append(row);}loaded=end;if(loaded<rows.length){const b=btn(`Más entradas (${loaded}/${rows.length})`,()=>{b.remove();more();});this.legendContent.append(b);}};more();const fixed=document.createElement('small');fixed.textContent='Límites fijos · modelo completo';this.legendContent.append(fixed);}
 private cutsUI(host:HTMLElement){const note=document.createElement('p');note.textContent='Franjas por centroide: cambian visibles y CSV. Recorte GPU sin tapas: solo recorta la imagen; no altera recuentos ni CSV.';host.append(note);for(const type of ['Franjas','Recorte GPU'])for(const [k,label]of [['x','Este'],['y','Norte'],['z','Elevación']]){const row=document.createElement('label');row.textContent=type+' · '+label;const min=inp('','number',()=>{}),max=inp('','number',()=>{});min.placeholder='Mínimo';max.placeholder='Máximo';min.dataset.projectCut=type+'|'+k+'|0';max.dataset.projectCut=type+'|'+k+'|1';row.append(min,max,btn('Aplicar',()=>{const a=Number(min.value),b=Number(max.value);if(!min.value||!max.value||!Number.isFinite(a)||!Number.isFinite(b)||a>b){this.fail('Introduce límites válidos.');return;}(type==='Franjas'?this.spatial:this.clips)[k]=[a,b];this.updateClips();this.apply();}),btn('Quitar',()=>{delete(type==='Franjas'?this.spatial:this.clips)[k];min.value=max.value='';this.updateClips();this.apply();}));host.append(row);}host.append(btn('Aislar seleccionado',()=>{if(this.selected===undefined){this.fail('Selecciona un bloque.');return;}this.isolate=this.selected;this.apply();}),btn('Ocultar seleccionado',()=>{if(this.selected!==undefined){this.hidden.add(this.selected);this.apply();}}),btn('Restablecer vista completa',()=>{this.spatial={};this.clips={};this.hidden.clear();this.isolate=undefined;host.querySelectorAll<HTMLInputElement>('input').forEach(i=>i.value='');this.filter={join:'AND',children:[]};this.draft=structuredClone(this.filter);this.renderFilters();this.updateClips();this.apply();this.fit();}));}
 private updateClips(){const planes:any[]=[];for(const [k,r]of Object.entries(this.clips)){const a='xyz'.indexOf(k),n=[0,0,0];n[a]=1;planes.push(new T.Plane(new T.Vector3(...n),this.localOrigin[a]-r[0]));n[a]=-1;planes.push(new T.Plane(new T.Vector3(...n),r[1]-this.localOrigin[a]));}this.material.clippingPlanes=planes;this.outline.material.clippingPlanes=planes;this.request();}
 refreshMeasurements(){if(this.source)this.select(this.selected);}
 private updateStats(){const ranges:Record<string,unknown>={};for(const c of this.model.columns)if(c.numeric){let min=Infinity,max=-Infinity,nulls=0;for(const i of this.filtered){const v=value(c,i);if(typeof v==='number'){min=Math.min(min,v);max=Math.max(max,v);}else nulls++;}ranges[c.name]={min:Number.isFinite(min)?min:null,max:Number.isFinite(max)?max:null,nulls};}this.stats.textContent=JSON.stringify({count:this.filtered.length,ranges,volume:null,note:'Volumen agregado no disponible: solapes/jerarquías sin verificar. Volumen individual = XINC × YINC × ZINC. No se infieren toneladas ni ley ponderada.'},null,2);}
 private select(row?:number){
  if(row!==undefined)document.getElementById('viewport')?.dispatchEvent(new CustomEvent('mx:objectselect'));
  this.selected=row;this.outline.visible=row!==undefined;
  if(row===undefined)this.props.textContent='Selecciona un bloque. Escape limpia la selección.';
  else{
   const i=row*3,dimensions=[...this.model.sizes.slice(i,i+3)],units=this.model.units||'ud';
   const fmt=(n:number)=>measurementNumber(n,1,false);
   const rgb=new T.Color();const instance=this.rows.indexOf(row);
   this.mesh.getColorAt(instance,rgb);
   this.outline.matrixAutoUpdate=false;this.outline.matrix.copy(this.matrix(row));
   const dl=document.createElement('dl');
   for(const [name,value] of [
    ['Coordenadas XYZ',[...this.model.positions.slice(i,i+3)].map(fmt).join(' / ')],
    ['Dimensiones',dimensions.map(fmt).join(' × ')+' '+displayUnit()],
    ['Volumen',measurementValue(dimensions.reduce((product,size)=>product*size,1),3)],
    ['Color','#'+rgb.getHexString()],
    ['Representación',this.material.wireframe?'Alámbrico':'Sólido']
   ]){
    const term=document.createElement('dt'),desc=document.createElement('dd');term.textContent=name;desc.textContent=value;if(name==='Representación')desc.dataset.representation='';dl.append(term,desc);
   }
   const attributes=document.createElement('details'),summary=document.createElement('summary'),original=document.createElement('pre');
   summary.textContent='Registro original';original.textContent=JSON.stringify(record(this.model,row),null,2);attributes.append(summary,original);
   this.props.replaceChildren(dl,btn('Ajustar al bloque',()=>this.fit(undefined,[row])),attributes);
  }
  this.request();
 }

 private pick(x:number,y:number){if(!this.index||!this.mesh.visible)return;const start=performance.now(),r=this.canvas.getBoundingClientRect(),ray=new T.Raycaster();ray.setFromCamera(new T.Vector2((x-r.left)/r.width*2-1,1-(y-r.top)/r.height*2),this.camera);const o=ray.ray.origin.toArray(),d=ray.ray.direction.toArray();let near=0,far=Infinity;for(const [k,r]of Object.entries(this.clips)){const a='xyz'.indexOf(k),min=r[0]-this.localOrigin[a],max=r[1]-this.localOrigin[a];if(Math.abs(d[a])<1e-15){if(o[a]<min||o[a]>max)return;}else{let n=(min-o[a])/d[a],f=(max-o[a])/d[a];if(n>f)[n,f]=[f,n];near=Math.max(near,n);far=Math.min(far,f);}}if(near>far)return;const hit=this.index.hit(inverse(o,this.model.basis),inverse(d,this.model.basis),i=>!!this.visible[i],near,far);this.metrics.pickMs=performance.now()-start;if(!hit)return;const p=ray.ray.at(hit.distance,new T.Vector3()).toArray().map((v:number,a:number)=>v+this.localOrigin[a]);return{row:hit.row,distance:hit.distance,point:{x:p[0],y:p[1],z:p[2]}};}
 draftProject(p:{x:number;y:number;z:number}){return draftProjection(this.camera,this.canvas,this.localOrigin,p);}
 draftCapture(x:number,y:number,mode:string,z:number){
  if(this.overviewActive)return;
  const hit=mode==='none'?undefined:this.pick(x,y);
  let candidate:any=null;
  if(hit){
   candidate=this.draftBlock??=new T.Mesh(this.geometry,this.material);
   candidate.matrixAutoUpdate=false;
   candidate.matrix.copy(this.matrix(hit.row));
   candidate.updateMatrixWorld(true);
  }
  return draftCapture(this.camera,this.canvas,this.scene,this.localOrigin,x,y,mode,z,candidate);
 }
 cursorPoint(x:number,y:number){if(this.pointer)return;const r=this.canvas.getBoundingClientRect();if(x<r.left||x>r.right||y<r.top||y>r.bottom)return;const active=this.pick(x,y),other=this.mixedPick(x,y);return other&&other.distance<(active?.distance??Infinity)?{x:other.point.x+this.localOrigin[0],y:other.point.y+this.localOrigin[1],z:(other.point.z??0)+this.localOrigin[2]}:active?.point;}
 escape(){this.orbitNavigation.escape();this.pointer=undefined;this.select(undefined);}
 attachScene(input:MixedInput,onActive:(id:string)=>void,warnings:string[]){this.mixedCad=input.cad;this.mixedActive=input.active;this.mixed=new MixedLayers(this.scene,this.localOrigin,input,this.mesh,()=>this.request(),(s:SceneSetting)=>{this.mesh.visible=s.visible;this.activeOpacity=s.opacity;this.activeTint=s.color??undefined;this.recolor();},onActive,warnings);const actions=document.createElement('div');actions.append(btn('Ajustar toda la escena',()=>this.fit()),btn('Ajustar bloques activos',()=>this.fit(undefined,[...this.rows])));this.mixed.panel.append(actions);this.panel.prepend(this.mixed.panel);this.fit();}
 draftCadFiles(){
  return this.mixedCad.map(source=>({
   ...source,visible:(layer:string)=>this.mixed?.isCadLayerVisible(source.id,layer)===true
  }));
 }
 getMixedSession():MixedState|undefined{return this.mixed?{active:this.mixedActive!,origin:[...this.localOrigin],settings:this.mixed.settings()}:undefined;}
 restoreMixed(s:MixedState){if(!this.mixed||s.active!==this.mixedActive||!Array.isArray(s.origin)||s.origin.length!==3||s.origin.some((n,i)=>!Number.isFinite(n)||Math.abs(n-this.localOrigin[i])>1e-6))throw Error('La escena guardada no corresponde al origen o modelo activo.');this.mixed.restore(s.settings);}
 mixedMetrics(){return this.mixed?{...this.mixed.metrics,activeBlocks:this.mesh.visible?this.mesh.count:0,origin:[...this.localOrigin],files:Object.keys(this.mixed.settings()).length,drawCalls:this.renderer.info.render.calls}:undefined;}
 private mixedPick(x:number,y:number){if(!this.mixed)return;const r=this.canvas.getBoundingClientRect();if(x<r.left||x>r.right||y<r.top||y>r.bottom)return;this.camera.updateMatrixWorld();const ray=new T.Raycaster();ray.setFromCamera(new T.Vector2((x-r.left)/r.width*2-1,1-(y-r.top)/r.height*2),this.camera);return this.mixed.pick(ray.ray.origin,ray.ray.direction);}
 getSession(){return{...(this.sector?{dmSector:this.sector.request,overview:{active:this.overviewActive,query:this.overviewQuery,legends:[...this.overviewLegends],history:this.sector.history}}:{}),legendClosed:this.legendClosed,overviewKey:this.overviewKeyRequested,wire:!!this.material.wireframe,legendCollapsed:this.legendContent.hidden,legendPosition:{left:this.legendBox.style.left,top:this.legendBox.style.top,width:this.legendBox.style.width,height:this.legendBox.style.height},config:config(this.legends,this.filter,this.model),active:this.active,spatial:this.spatial,clips:this.clips,hidden:[...this.hidden],isolate:this.isolate??null,tableSpec:this.model.tableSpec??null};}
 restoreSession(s:any){
 this.legendClosed=s.legendClosed===true;
 this.overviewKeyRequested=s.overviewKey===true;
 this.legendBox.hidden=this.legendClosed||(this.overviewActive&&!this.overviewKeyRequested);
 this.material.wireframe=s.wire===true;this.material.needsUpdate=true;const representation=this.panel.querySelector('select[aria-label="Representación"]') as HTMLSelectElement;if(representation)representation.value=this.material.wireframe?'Wireframe':'Sólido';this.legendContent.hidden=s.legendCollapsed===true;
 for(const key of ['width','height'] as const){
  const size=s.legendPosition?.[key];
  if(typeof size==='string'&&/^\d+(?:\.\d+)?px$/.test(size))this.legendBox.style[key]=size;
 }
 for(const[k,maximum]of [['left',this.stage.clientWidth-60],['top',this.stage.clientHeight-30]] as const){const value=s.legendPosition?.[k];if(typeof value==='string'&&/^\d+(?:\.\d+)?px$/.test(value)){this.legendBox.style[k]=Math.max(0,Math.min(maximum,parseFloat(value)))+'px';this.legendBox.style.bottom='auto';}}const c=readConfig(this.model,s.config);const ranges=(value:any)=>{if(!value||typeof value!=='object'||Array.isArray(value))throw Error('Franjas no válidas.');for(const[k,r]of Object.entries<any>(value))if(!['x','y','z'].includes(k)||!Array.isArray(r)||r.length!==2||!r.every(Number.isFinite)||r[0]>r[1])throw Error('Rango espacial no válido.');return value;};if(!Array.isArray(s.hidden)||s.hidden.some((i:any)=>!Number.isInteger(i)||i<0||i>=this.model.count)||s.isolate!==null&&(!Number.isInteger(s.isolate)||s.isolate<0||s.isolate>=this.model.count))throw Error('Selección de bloques no válida.');this.spatial=ranges(s.spatial);this.clips=ranges(s.clips);if(c.fieldTypes)for(const[name,numeric]of Object.entries(c.fieldTypes))column(this.model,name).numeric=numeric;this.legends=c.legends;this.active=Number.isInteger(s.active)&&s.active>=0&&s.active<c.legends.length?s.active:0;this.filter=c.filter;this.draft=structuredClone(c.filter);this.hidden=new Set(s.hidden);this.isolate=s.isolate??undefined;this.panel.querySelectorAll<HTMLInputElement>('[data-project-cut]').forEach(i=>{const[t,k,a]=i.dataset.projectCut!.split('|'),r=(t==='Franjas'?this.spatial:this.clips)[k];i.value=r?String(r[Number(a)]):'';});this.panel.querySelectorAll<HTMLSelectElement>('[data-field-type]').forEach(s=>s.value=column(this.model,s.dataset.fieldType!).numeric?'Numérico':'Categórico');this.renderFilters();this.renderLibrary();this.renderEditor();this.updateClips();this.apply();}
 private orbitHit(x:number,y:number){if(this.overviewActive&&this.overview?.mesh.visible){const r=this.canvas.getBoundingClientRect(),ray=new T.Raycaster();this.camera.updateMatrixWorld();this.overview.mesh.updateMatrixWorld(true);ray.setFromCamera(new T.Vector2((x-r.left)*2/r.width-1,1-(y-r.top)*2/r.height),this.camera);return ray.intersectObject(this.overview.mesh,false)[0]?.point;}const p=this.cursorPoint(x,y);return p?new T.Vector3(p.x-this.localOrigin[0],p.y-this.localOrigin[1],p.z-this.localOrigin[2]):undefined;}
 private orbitBounds(){const box=new T.Box3();if(this.overviewActive&&this.overview?.mesh.visible)box.union(this.overview.box);if(this.source&&this.mesh?.visible)for(const row of this.rows)box.union(new T.Box3(new T.Vector3(-.5,-.5,-.5),new T.Vector3(.5,.5,.5)).applyMatrix4(this.matrix(row)));if(this.mixed)box.union(this.mixed.bounds());for(const[k,r]of Object.entries(this.clips)){const a='xyz'.indexOf(k),axis=['x','y','z'][a];box.min[axis]=Math.max(box.min[axis],r[0]-this.localOrigin[a]);box.max[axis]=Math.min(box.max[axis],r[1]-this.localOrigin[a]);}for(const layer of this.layers.values())if(layer.group.visible)box.union(layer.bounds());return box;}
 getWorldOrigin(){return [...this.localOrigin];}
 getState(){return{orbitPivot:this.orbitNavigation.snapshot(),up:this.camera.up.toArray(),position:this.camera.position.toArray(),target:this.orbit.target.toArray(),zoom:this.camera.zoom,left:this.camera.left,right:this.camera.right,top:this.camera.top,bottom:this.camera.bottom,near:this.camera.near,far:this.camera.far};}
 setState(s:any){if(s.up)this.camera.up.fromArray(s.up);this.camera.position.fromArray(s.position);this.orbit.target.fromArray(s.target);for(const k of ['zoom','left','right','top','bottom','near','far'])this.camera[k]=s[k];this.camera.updateProjectionMatrix();this.orbit.update();this.orbitNavigation.restore(s.orbitPivot);this.request();}
 setInteractionMode(mode:'select'|'pan'|'orbit'){this.orbitNavigation.setMode(mode);this.orbit.mouseButtons.LEFT=mode==='pan'?T.MOUSE.PAN:mode==='orbit'?T.MOUSE.ROTATE:-1;}
 fit(direction?:number[],rows=this.rows){
  const box=new T.Box3();
  if(this.overviewActive&&this.overview){
   if(this.overview.mesh.visible)box.union(this.overview.box);
  }else if(this.mesh.visible){
   for(const row of rows)box.union(new T.Box3(new T.Vector3(-.5,-.5,-.5),new T.Vector3(.5,.5,.5)).applyMatrix4(this.matrix(row)));
  }
  if(rows===this.rows){
   if(this.mixed)box.union(this.mixed.bounds());
   for(const layer of this.layers.values())if(layer.group.visible)box.union(layer.bounds());
  }
  if(!box.isEmpty())this.fitBounds(box,direction);
 }
 private fitBounds(box:any,direction?:number[]){if(box.isEmpty())return;const c=box.getCenter(new T.Vector3()),span=Math.max(box.getSize(new T.Vector3()).length(),1e-5),ratio=Math.max(this.stage.clientWidth,1)/Math.max(this.stage.clientHeight,1),dir=direction?new T.Vector3(...direction):this.camera.position.clone().sub(this.orbit.target);this.camera.left=-span*Math.max(1,ratio)*.55;this.camera.right=span*Math.max(1,ratio)*.55;this.camera.top=span*.55/Math.min(1,ratio);this.camera.bottom=-this.camera.top;this.camera.zoom=1;this.camera.near=Math.max(1e-5,span/1e6);this.camera.far=span*20;this.camera.position.copy(c).add(dir.normalize().multiplyScalar(span*3));this.orbit.target.copy(c);this.camera.updateProjectionMatrix();this.orbit.update();this.request();}
 fitFile(id:string){const layer=this.layers.get(id);if(layer)return this.fitBounds(layer.bounds());if(id===this.mixedActive||!this.mixed)this.fit(undefined,[...this.rows]);else{const box=this.mixed.fileBounds(id);if(box)this.fitBounds(box);}}
 preset(v:string){const dirs:Record<string,number[]>={top:[0,0,1],front:[0,-1,0],side:[1,0,0],iso:[1,-1,.8]};this.fit(dirs[v]??dirs.iso);}
 zoom(f:number){this.camera.zoom*=f;this.camera.updateProjectionMatrix();this.request();}
 zoomWindow(b:{x:number;y:number;width:number;height:number}){const w=this.stage.clientWidth,h=this.stage.clientHeight,p=new T.Vector3((b.x+b.width/2)/w*2-1,1-(b.y+b.height/2)/h*2,0).unproject(this.camera),normal=this.camera.getWorldDirection(new T.Vector3()),delta=p.sub(this.orbit.target);delta.addScaledVector(normal,-delta.dot(normal));this.camera.position.add(delta);this.orbit.target.add(delta);this.zoom(Math.min(w/b.width,h/b.height));this.orbit.update();}
 background(light:boolean){this.scene.background=new T.Color(light?'#f4f5f7':'#111d31');this.request();}
 resize(){const w=Math.max(this.stage.clientWidth,1),h=Math.max(this.stage.clientHeight,1),half=(this.camera.top-this.camera.bottom)*w/h/2;this.camera.left=-half;this.camera.right=half;this.camera.updateProjectionMatrix();this.renderer.setSize(w,h);this.request();}
 private request(){if(!this.frame)this.frame=requestAnimationFrame(()=>{this.frame=0;this.render();});}
 render(){const start=performance.now();
  const pixels=this.stage.clientHeight*this.camera.zoom/(this.camera.top-this.camera.bottom);
  for(const layer of this.layers.values())layer.detail(pixels);
  this.renderer.render(this.scene,this.camera);this.orbitNavigation?.draw();this.metrics.drawSubmitMs=performance.now()-start;const q=this.camera.quaternion.clone().invert(),axes:any={};for(const [name,p]of [['x',[1,0,0]],['y',[0,1,0]],['z',[0,0,1]]] as const){const a=new T.Vector3(...p).applyQuaternion(q);axes[name]={x:a.x,y:a.y};}document.getElementById('viewport')?.dispatchEvent(new CustomEvent('mx:axes',{detail:axes}));}
 png(legend=true){this.render();const out=document.createElement('canvas');out.width=this.canvas.width;out.height=this.canvas.height;const ctx=out.getContext('2d')!;ctx.drawImage(this.canvas,0,0);if(legend&&!this.overviewActive){const rows=this.legendRows(),l=this.legends[this.active],scale=out.width/this.stage.clientWidth;ctx.save();ctx.scale(scale,scale);const x=12,y=16,w=Math.min(320,this.stage.clientWidth-24),height=Math.min((rows.length+3)*20,this.stage.clientHeight-32),limit=Math.max(0,Math.floor(height/20)-3);ctx.fillStyle='#18253a';ctx.fillRect(x,y,w,height);ctx.font='11px sans-serif';ctx.fillStyle='white';ctx.fillText(l.name+' · '+l.field+' '+l.units,x+8,y+16,w-16);rows.slice(0,limit).forEach((r,i)=>{ctx.fillStyle=r.color;ctx.fillRect(x+8,y+26+i*20,12,12);ctx.fillStyle='white';ctx.fillText(r.label,x+28,y+37+i*20,w-36);});ctx.fillText(rows.length>limit?`Leyenda parcial: ${limit}/${rows.length}; consulta JSON.`:'Límites fijos · modelo completo',x+8,y+height-8,w-16);ctx.restore();}const a=document.createElement('a');a.href=out.toDataURL('image/png');a.download=this.name+'.png';a.click();}
 sceneBlockCount(){
  let n=this.sector?.total??this.model.count;
  for(const layer of this.layers.values())n+=layer.blockCount;
  return n;
 }
 private layers=new Map<string,SceneLayer>();
 private clearLayers(){for(const layer of this.layers.values())layer.dispose();this.layers.clear();}
 createLayer(entry:ProjectEntry,tint:string){return new SceneLayer(entry,this.localOrigin,tint);}
 async loadOverviewLayer(layer:SceneLayer,signal:AbortSignal,progress:(s:string)=>void){
  const state=layer.entry.state?.block;
  const request=state?.overview?.query??(state?.config?{filter:JSON.parse(state.config).filter}:{});
  const data=await this.readOverview(layer.entry.file,request,signal,progress);
  if(!signal.aborted)layer.overview(data);
 }
 attachLayers(layers:SceneLayer[]){
  this.clearLayers();
  for(const layer of layers){
   const e=layer.entry;
   layer.align(this.localOrigin);layer.style(e.color,e.opacity);
   this.layers.set(e.id,layer);this.scene.add(layer.group);
  }
  this.fit();this.request();
 }
 mixedLook(id:string,v:import('./file-properties').Visual){this.mixed?.fileLook(id,v);}
 propertyMeshes(id:string){return this.layers.get(id)?.meshes??[];}
 refreshMesh(){this.request();}
 setSourceStyle(id:string,color:string|undefined,opacity:number){
  this.layers.get(id)?.style(color,opacity);this.request();
 }
 setFileVisible(visible:boolean,id?:string){
  const layer=id&&this.layers.get(id);
  if(layer){
   void layer.show(visible).then(()=>this.request()).catch(error=>{
    if(error?.name!=='AbortError')this.status.textContent='No se pudo mostrar '+layer.entry.file.name+' · '+String(error);
   });
   this.request();return;
  }
  this.fileVisible=visible;this.mesh.visible=visible&&!this.overviewActive;if(this.overview)this.overview.mesh.visible=visible&&this.overviewActive;if(!visible)this.escape();this.request();}
 setCadLayer(id:string,name:string,visible:boolean){this.mixed?.setCadLayer(id,name,visible);}
 mountTools(target:HTMLElement){target.replaceChildren(this.panel);}
 destroy(){this.statistics?.close();this.clearLayers();this.orbitNavigation.dispose();this.panel.remove();this.mixed?.dispose();cancelAnimationFrame(this.frame);this.sectorOperation?.abort();this.releaseOverview();this.worker?.terminate();this.observer.disconnect();this.orbit.dispose();this.geometry.dispose();this.material.dispose();this.mesh?.dispose();this.outline.geometry.dispose();this.outline.material.dispose();this.renderer.dispose();this.renderer.forceContextLoss();this.host.replaceChildren();this.source=undefined;this.index=undefined;}
}
