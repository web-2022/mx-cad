import {readVisual,type Visual} from './file-properties.ts';
export interface ProjectEntry {visual?:Visual;id:string;file:File;companions:File[];resources:File[];state:any;visible:boolean;opacity:number;color?:string;label?:string;expanded?:boolean;}
export const modelFile=(name:string)=>/\.(dwg|dxf|zip|dmwf|msr%?|ifc|glb|gltf|dm|dmx|csv|txt|tsv)$/i.test(name);
const limit=128*1024*1024;
export function safeState(value:unknown):any{
 let count=0;const visit=(v:any,depth:number):any=>{if(depth>32||++count>2000000)throw Error('Estado de proyecto demasiado complejo.');if(v===null||typeof v==='string'||typeof v==='boolean')return v;if(typeof v==='number'){if(!Number.isFinite(v))throw Error('Número no válido en el proyecto.');return v;}if(Array.isArray(v))return v.map(x=>visit(x,depth+1));if(v&&typeof v==='object'){const out:Record<string,any>=Object.create(null);for(const[k,x]of Object.entries(v)){if(['__proto__','constructor','prototype'].includes(k))throw Error('Clave de proyecto no válida.');out[k]=visit(x,depth+1);}return out;}throw Error('Valor de proyecto no válido.');};return visit(value,0);
}
async function packed(file:File){const bytes=new Uint8Array(await file.arrayBuffer());let data='';for(let i=0;i<bytes.length;i+=24576)data+=btoa(String.fromCharCode(...bytes.subarray(i,i+24576)));const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))).map(n=>n.toString(16).padStart(2,'0')).join('');return{name:file.name,type:file.type,lastModified:file.lastModified,size:file.size,sha256:hash,data};}
export async function writeProject(entries:ProjectEntry[],active:string|undefined,light:boolean,combined=false,combinedState:any=null,ui:any=null){
 const files=originals(entries);
 if(totalSize(files)>limit)throw Error('Usa el formato binario para proyectos grandes.');
 const assets=[];for(const f of files)assets.push(await packed(f));
 return JSON.stringify(manifest(2,files,assets,entries,active,light,combined,combinedState,ui));
}
function originals(entries:ProjectEntry[]){
 return [...new Set(entries.flatMap(e=>[e.file,...e.companions,...e.resources]))];
}
function totalSize(files:File[]){return files.reduce((sum,f)=>sum+f.size,0);}
function manifest(version:number,files:File[],assets:unknown[],entries:ProjectEntry[],active:string|undefined,light:boolean,combined:boolean,combinedState:any,ui:any){
 return {format:'mx-cad-project',version,active,light,ui:safeState(ui),combined,combinedState:safeState(combinedState),assets,entries:entries.map(e=>({id:e.id,visual:e.visual,label:e.label??e.file.name,expanded:e.expanded??false,file:files.indexOf(e.file),companions:e.companions.map(f=>files.indexOf(f)),resources:e.resources.map(f=>files.indexOf(f)),state:safeState(e.state??null),visible:e.visible,opacity:e.opacity,color:e.color??null}))};
}
export async function readProject(text:string):Promise<{entries:ProjectEntry[];active?:string;light:boolean;combined:boolean;combinedState:any;ui:any}>{
 if(text.length>192*1024*1024)throw Error('Proyecto demasiado grande.');const p=JSON.parse(text);if(p.format!=='mx-cad-project'||![1,2].includes(p.version)||!Array.isArray(p.assets)||!Array.isArray(p.entries)||p.entries.length>100||p.assets.length>1000)throw Error('Formato de proyecto incompatible.');
 let total=0;const files:File[]=[];
 for(const a of p.assets){if(typeof a.name!=='string'||a.name.length>512||/[\x00-\x1f]/.test(a.name)||!Number.isSafeInteger(a.size)||a.size<0||(total+=a.size)>limit||typeof a.data!=='string'||a.data.length!==4*Math.ceil(a.size/3)||!/^[A-Za-z0-9+/]*={0,2}$/.test(a.data))throw Error('Archivo de proyecto no válido.');const data=atob(a.data),bytes=Uint8Array.from(data,c=>c.charCodeAt(0));if(bytes.length!==a.size)throw Error('Tamaño de archivo incorrecto.');const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))).map(n=>n.toString(16).padStart(2,'0')).join('');if(hash!==a.sha256)throw Error('La integridad de '+a.name+' no coincide.');files.push(new File([bytes],a.name,{type:typeof a.type==='string'?a.type:'',lastModified:Number.isFinite(a.lastModified)?a.lastModified:0}));}
 return restore(p,files);
}
function restore(p:any,files:File[]){
 const ids=new Set<string>(),get=(n:any)=>{if(!Number.isInteger(n)||!files[n])throw Error('Referencia de archivo no válida.');return files[n];};
 const entries=p.entries.map((e:any)=>{if(typeof e.id!=='string'||e.id.length>100||ids.has(e.id)||typeof e.visible!=='boolean'||!Number.isFinite(e.opacity)||e.opacity<0||e.opacity>1||e.color!==null&&!/^#[0-9a-f]{6}$/i.test(e.color)||!Array.isArray(e.companions)||!Array.isArray(e.resources))throw Error('Entrada de proyecto no válida.');ids.add(e.id);const file=get(e.file);if(!modelFile(file.name))throw Error('Modelo de proyecto no compatible.');if(e.label!==undefined&&(typeof e.label!=='string'||e.label.length>512||/[\x00-\x1f]/.test(e.label)))throw Error('Nombre mostrado no válido.');if(e.expanded!==undefined&&typeof e.expanded!=='boolean')throw Error('Rama no válida.');return{id:e.id,visual:readVisual(e.visual),label:e.label??file.name,expanded:e.expanded??false,file,companions:e.companions.map(get),resources:e.resources.map(get),state:safeState(e.state),visible:e.visible,opacity:e.opacity,color:e.color??undefined};});
 if(p.active!==undefined&&!ids.has(p.active))throw Error('Archivo activo no válido.');return{entries,ui:safeState(p.ui??null),active:p.active,light:p.light===true,combined:p.combined===true,combinedState:safeState(p.combinedState??null)};
}

// V3: magic, little-endian manifest length, UTF-8 manifest and consecutive raw
// files. Linked projects end after the manifest. Verify one block at a time.
const magic='MXCAD3\r\n';
const block=8*1024**2, metadataLimit=64*1024**2;
export const portableLimit=2*1024**3;
type Asset={name:string;size:number;type:string;lastModified:number;hashes:string[]};
type Progress=(label:string)=>void;
type ChooseFiles=(names:string[])=>Promise<File[]>;

async function hashes(file:File,progress:Progress,copy?:Blob[]){
 const list:string[]=[];
 for(let start=0;start<file.size;start+=block){
  progress(file.name+' · '+Math.ceil(Math.min(file.size,start+block)*100/file.size)+' %');
  const bytes=await file.slice(start,start+block).arrayBuffer();
  copy?.push(new Blob([bytes]));
  const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
  list.push(Array.from(digest,b=>b.toString(16).padStart(2,'0')).join(''));
 }
 return list;
}

export async function savePackage(linked:boolean,progress:Progress,...args:Parameters<typeof writeProject>){
 const [entries,active,light,combined=false,state=null,ui=null]=args;
 const files=originals(entries);
 const size=totalSize(files);
 if(files.length>1000||entries.length>100)throw Error('Demasiados archivos para el proyecto.');
 if(!linked&&size>portableLimit)throw Error('Los originales superan 2 GiB. Usa «Guardar como vinculado».');
 if(!linked&&size<16*1024**2)return writeProject(...args);
 const assets:Asset[]=[];
 const data=manifest(3,files,assets,entries,active,light,combined,state,ui);
 for(const file of files){
  assets.push({name:file.name,size:file.size,type:file.type,lastModified:file.lastModified,hashes:await hashes(file,progress)});
 }
 const bytes=new TextEncoder().encode(JSON.stringify({...data,linked}));
 if(bytes.length>metadataLimit)throw Error('Los ajustes del proyecto superan 64 MiB.');
 const length=new DataView(new ArrayBuffer(4));
 length.setUint32(0,bytes.length,true);
 return new Blob([magic,length.buffer,bytes,...(linked?[]:files)],{type:'application/octet-stream'});
}

export async function loadPackage(file:File,choose:ChooseFiles,progress:Progress){
 const prefix=await file.slice(0,12).arrayBuffer();
 if(new TextDecoder().decode(prefix.slice(0,8))!==magic){
  if(file.size>192*1024**2)throw Error('Proyecto antiguo demasiado grande.');
  return {...await readProject(await file.text()),linked:false};
 }
 if(prefix.byteLength!==12)throw Error('Cabecera de proyecto incompleta.');
 const length=new DataView(prefix).getUint32(8,true);
 let at=12+length;
 if(length>metadataLimit||at>file.size)throw Error('Cabecera de proyecto incorrecta.');
 const p=JSON.parse(await file.slice(12,at).text());
 if(p.format!=='mx-cad-project'||p.version!==3||typeof p.linked!=='boolean'||
    !Array.isArray(p.entries)||p.entries.length>100||!Array.isArray(p.assets)||p.assets.length>1000)
    throw Error('Formato de proyecto incompatible.');
 const assets:Asset[]=p.assets;
 let total=0;
 for(const a of assets){
  if(typeof a.name!=='string'||!a.name||a.name.length>512||/[\x00-\x1f]/.test(a.name)||
     !Number.isSafeInteger(a.size)||a.size<0||!Array.isArray(a.hashes)||
     a.hashes.length!==Math.ceil(a.size/block)||a.hashes.some(h=>typeof h!=='string'||!/^[a-f0-9]{64}$/.test(h)))
     throw Error('Referencia de archivo incorrecta.');
  total+=a.size;
 }
 if((!p.linked&&total>portableLimit)||file.size!==at+(p.linked?0:total))throw Error('Tamaño de proyecto incorrecto.');
 const selected=p.linked&&assets.length?await choose(assets.map(a=>a.name)):[];
 const files:File[]=[];
 const verified=new Map<File,string[]>();
 for(const a of assets){
  const candidates=p.linked?selected.filter(f=>f.name===a.name&&f.size===a.size):
    [new File([file.slice(at,at+a.size)],a.name,{type:typeof a.type==='string'?a.type:'',lastModified:Number.isFinite(a.lastModified)?a.lastModified:0})];
  // Detach embedded files from the package before a later in-place save
  // invalidates the browser's file snapshot. Reuse the verified blocks.
  const copy:Blob[]|undefined=p.linked?undefined:[];
  let match:File|undefined;
  for(const candidate of candidates){
   const actual=verified.get(candidate)??await hashes(candidate,progress,copy);
   verified.set(candidate,actual);
   if(actual.every((h,i)=>h===a.hashes[i])){match=candidate;break;}
  }
  if(!match)throw Error('Falta el original o cambió su contenido — '+a.name);
  files.push(copy?new File(copy,a.name,{type:match.type,lastModified:match.lastModified}):match);
  if(!p.linked)at+=a.size;
 }
 return {...restore(p,files),linked:p.linked as boolean};
}

// Local recovery keeps large binary assets outside the JSON project state.
export function sessionData(entries:ProjectEntry[],active:string|undefined,light:boolean,combined:boolean,combinedState:any,ui:any){
 const files=originals(entries);
 return {files,state:manifest(3,files,[],entries,active,light,combined,combinedState,ui)};
}
export function recoverData(state:any,files:File[]){
 if(state?.format!=='mx-cad-project'||state.version!==3||!Array.isArray(state.entries)||state.entries.length>100)
  throw Error('Sesión local no válida.');
 return {...restore(state,files),linked:false};
}
