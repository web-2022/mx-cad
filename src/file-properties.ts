import {shapesFromDocument} from './geometry.ts';
import {surfacesFromDocument} from './cad-surfaces.ts';
import {polylineSummary,segmentInfo,segmentCount} from './mining-metrics.ts';
import type {ProjectEntry} from './project-data';
import type {CadDocument} from './vendor/cad/core/types';
import type {Part,Result} from './mesh-measure';

export interface Visual {width?:number;digits?:number;mode?:'wire'|'edges'|'gloss'|'shaded';shine?:number;alpha?:number}
export function readVisual(v:any):Visual|undefined{
 if(!v)return;
 const out:Visual={};
 if(['wire','edges','gloss','shaded'].includes(v.mode))out.mode=v.mode;
 for(const [key,min,max] of [['width',0,20],['digits',0,8],['shine',0,100],['alpha',0,100]] as const)
  if(Number.isInteger(v[key])&&v[key]>=min&&v[key]<=max)out[key]=v[key];
 return out;
}
const results=new WeakMap<object,Promise<Result>>();
function analyse(key:object,parts:Part[]){
 let pending=results.get(key);
 if(!pending){
  pending=new Promise<Result>((resolve,reject)=>{
   const worker=new Worker(new URL('./mesh-measure.worker.ts',import.meta.url),{type:'module'});
   worker.onmessage=e=>{worker.terminate();resolve(e.data);};
   worker.onerror=()=>{worker.terminate();reject();};
   worker.postMessage(parts);
  });
  results.set(key,pending);
 }
 return pending;
}
export function fileProperties(host:HTMLElement,e:ProjectEntry,doc:CadDocument|undefined,meshes:any[],unit:string,apply:()=>void,mixed:boolean){
 const lines=doc?shapesFromDocument({...doc,entities:doc.entities.filter(x=>!x.isInPaperSpace&&/^(LINE|LWPOLYLINE|POLYLINE|POLYLINE_2D|POLYLINE_3D|3DPOLYLINE|INSERT)$/i.test(x.type)&&!x.meshFaces)},{world3D:true}).filter(s=>s.points.length>1&&!s.surface):[];
 const parts:Part[]=[];
 const buffers=new Map<object,Part>();
 for(const mesh of meshes){
  const xyz=mesh.geometry.attributes.position.array;
  let part=buffers.get(xyz);
  if(!part){part={xyz,faces:[]};parts.push(part);buffers.set(xyz,part);}
  part.faces.push(mesh.geometry.index.array);
 }
 if(doc&&!parts.length)for(const s of surfacesFromDocument(doc).surfaces){
  if(s.triangles.length)parts.push({xyz:s.points.flatMap(p=>[p.x,p.y,p.z??0]),faces:[s.triangles]});
 }
 if(!lines.length&&!parts.length)return;
 const style=e.visual??={};
 const box=document.createElement('section');box.className='file-geometry';host.append(box);
 const add=(tag:string,text='')=>{const node=document.createElement(tag);node.textContent=text;box.append(node);return node;};
 const fmt=(x:number)=>x.toFixed(style.digits??3);
 const refresh=()=>{drawLine();drawMesh();};
 function number(label:string,value:number,min:number,max:number,change:(v:number)=>void,range=false){
  const row=add('label'),caption=document.createElement('span'),input=document.createElement('input');
  caption.textContent=label;input.type=range?'range':'number';input.min=String(min);input.max=String(max);input.value=String(value);
  input.setAttribute('aria-label',label);row.append(caption,input);
  const update=()=>{if(range)caption.textContent=label+' '+input.value+' %';};
  update();input.oninput=()=>{if(input.value&&input.validity.valid){update();change(input.valueAsNumber);refresh();}};
  return input;
 }
 let drawLine=()=>{},drawMesh=()=>{};
 add('strong','Geometría · '+unit);
 number('Decimales',style.digits??3,0,8,n=>style.digits=n);
 if(lines.length){
  number('Grosor (px, 0 automático)',style.width??0,0,20,n=>{style.width=n;apply();});
  let index=0,segment=0;
  const line=number('Línea de '+lines.length,1,1,lines.length,n=>{index=n-1;segment=0;step.value='1';});
  line.parentElement!.hidden=lines.length===1;
  const step=number('Tramo',1,1,1,n=>segment=n-1);
  const values=add('div');
  const summaries=new Map<number,ReturnType<typeof polylineSummary>>();
  drawLine=()=>{
   const s=lines[index],p=s.points;
   if(!summaries.has(index))summaries.set(index,polylineSummary(p,s.closed));
   const summary=summaries.get(index)!;
   const count=segmentCount(p,s.closed);
   step.max=String(count);step.parentElement!.hidden=count===1;
   step.previousElementSibling!.textContent='Tramo de '+count;
   const t=segmentInfo(p,segment,s.closed)!;
   const coords=(q:typeof t.start)=>'Este '+fmt(q.x)+'\nNorte '+fmt(q.y)+'\nZ · Elevación '+fmt(q.z??0);
   const slope=t.slope?fmt(t.slope.degrees)+'° · '+fmt(t.slope.percent)+' %':t.rise?Math.sign(t.rise)*90+'° · % indefinido':'Indefinida';
   values.textContent=[s.type+' · '+s.layer,'Longitud total 3D '+fmt(summary.length3d)+' '+unit,
    'Inicio\n'+coords(t.start),'Fin\n'+coords(t.end),'Horizontal '+fmt(t.horizontal)+' '+unit,
    'Longitud 3D '+fmt(t.length3d)+' '+unit,'Desnivel '+fmt(t.rise)+' '+unit,'Gradiente '+slope,
    'Azimut '+(t.azimuth===undefined?'—':fmt(t.azimuth)+'°')].join('\n');
  };
 }
 if(parts.length){
  const stats=add('div','Calculando área y volumen…');
  analyse(meshes[0]?.geometry.attributes.position.array??doc!.entities,parts).then(r=>{
   drawMesh=()=>stats.textContent='Área '+fmt(r.area)+' '+unit+'²\nVolumen '+(r.volume===undefined?'no disponible · '+r.reason:fmt(r.volume)+' '+unit+'³');
   drawMesh();
  }).catch(()=>stats.textContent='No se pudo verificar la malla.');
  const row=add('label','Superficie'),select=document.createElement('select');
  for(const [value,text] of [['shaded','Sombreada'],['wire','Wireframe'],['gloss','Alto brillo'],['edges','Con aristas']])select.add(new Option(text,value));
  select.value=style.mode??'shaded';row.append(select);
  const shine=number('Brillo',style.shine??20,0,100,n=>{style.shine=n;apply();},true);
  select.onchange=()=>{style.mode=select.value as Visual['mode'];style.shine=select.value==='gloss'?95:20;shine.value=String(style.shine);shine.dispatchEvent(new Event('input'));};
  if(!mixed)number('Transparencia',style.alpha??Math.round((1-e.opacity)*100),0,100,n=>{style.alpha=n;apply();},true);
 }
 refresh();
}
