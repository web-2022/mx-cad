import {expandArchives,originalArchive,reclaimArchives} from './project-rar';
import {recoverData,type sessionData} from './project-data';

type Capture=ReturnType<typeof sessionData>&{name:string};
type StoredFile=File|{archive:File;name:string;size:number}|{gzip:Blob;name:string;size:number;modified:number;type:string};
type RecordData={keys:string[];json:string;revision:string};
const dbName='mx-cad-session-v1',store='session',head='current';
const pendingKey=dbName+'-last-view';

async function pack(file:File):Promise<StoredFile>{
 const archive=originalArchive.get(file);
 if(archive)return {archive,name:file.name,size:file.size};
 if(file.size>=64*1024**2&&/\.(dm|dmwf)$/i.test(file.name)&&typeof CompressionStream!=='undefined'&&typeof DecompressionStream!=='undefined'){
  const gzip=await new Response(file.stream().pipeThrough(new CompressionStream('gzip'))).blob();
  if(gzip.size<file.size)return {gzip,name:file.name,size:file.size,modified:file.lastModified,type:file.type};
 }
 return file;
}
async function unpack(data:StoredFile){
 if(data instanceof File)return data;
 if('archive' in data){
  const files=await expandArchives([data.archive],new AbortController());
  if(files.length===1&&files[0].name===data.name&&files[0].size===data.size)return files[0];
 }else{
  const blob=await new Response(data.gzip.stream().pipeThrough(new DecompressionStream('gzip'))).blob();
  if(blob.size===data.size)return new File([blob],data.name,{type:data.type,lastModified:data.modified});
 }
 throw Error('No se pudo recuperar el archivo local.');
}
function connect(){
 return new Promise<IDBDatabase>((resolve,reject)=>{
  const request=indexedDB.open(dbName,1);
  request.onupgradeneeded=()=>request.result.createObjectStore(store);
  request.onsuccess=()=>resolve(request.result);
  request.onerror=()=>reject(request.error);
 });
}
function readCopy(db:IDBDatabase){
 return new Promise<{record?:RecordData;files:Map<string,StoredFile>}>((resolve,reject)=>{
  const tx=db.transaction(store),obj=tx.objectStore(store);
  const read=obj.get(head);
  const files=new Map<string,StoredFile>();
  read.onsuccess=()=>{
   const record:RecordData|undefined=read.result;
   new Set(record?.keys).forEach(key=>{
    const f=obj.get(key);f.onsuccess=()=>files.set(key,f.result);
   });
  };
  tx.oncomplete=()=>resolve({record:read.result,files});
  tx.onabort=()=>reject(tx.error);
 });
}

export class LocalSession {
 private db?:IDBDatabase;
 private fileIds=new WeakMap<File,string>();
 private last?:RecordData;
 private writing?:Promise<void>;
 private timer=0;
 private ready=false;
 private conflict=false;
 private failedRestore=false;
 private status=document.getElementById('local-session')!;
 constructor(private capture:()=>Capture|null|undefined){}
 private message(text:string,failed=false){
  this.status.textContent=text;
  this.status.classList.toggle('session-error',failed);
  this.status.title='En este navegador y dispositivo. Guarda un .mxproject para tener una copia independiente.';
  const trigger=document.getElementById('project-trigger')!;
  trigger.title=text;
  trigger.classList.toggle('session-pending',text.endsWith('…'));
 }
 private describe(data:Capture|null){
  const members=(data?.files??[]).map(file=>originalArchive.has(file)?{name:file.name,size:file.size}:null);
  const keys=(data?.files??[]).map(source=>{
   const file=originalArchive.get(source)??source;
   let id=this.fileIds.get(file);
   if(!id){id=crypto.randomUUID();this.fileIds.set(file,id);}
   return id;
  });
  return {keys,json:JSON.stringify(data?{name:data.name,state:data.state,keys,members}:null)};
 }
 async start(restore:(name:string,p:ReturnType<typeof recoverData>)=>Promise<boolean>){
  try{
   this.db=await connect();
   const saved=await readCopy(this.db);
   this.last=saved.record;
   let json=this.last?.json;
   try{
    const quick=JSON.parse(sessionStorage.getItem(pendingKey)??'null');
    if(quick&&quick.revision===(this.last?.revision??null))json=quick.json;
   }catch{/* Session storage is optional. */}
   const state=json?JSON.parse(json):null;
   if(state){
    this.message('Restaurando sesión…');
    const files:File[]=[];
    const expanded=new Map<string,File[]>();
    for(const [i,key] of state.keys.entries()){
     const f=saved.files.get(key);
     if(!f)throw Error('Falta un archivo de recuperación.');
     const member=state.members?.[i];
     if(member&&f instanceof File){
      if(!expanded.has(key))expanded.set(key,await expandArchives([f],new AbortController()));
      const item=expanded.get(key)!.find(x=>x.name===member.name&&x.size===member.size);
      if(!item)throw Error('Falta '+member.name+' en el RAR.');
      this.fileIds.set(f,key);files.push(item);continue;
     }
     const file=await unpack(f);
     this.fileIds.set(file,key);files.push(file);
    }
    if(!await restore(state.name,recoverData(state.state,files)))throw Error('No se pudo restaurar la sesión.');
   }
   this.message(state?'Sesión restaurada':'Guardado local activo');
  }catch{
   this.message('No se pudo recuperar la sesión. Guarda tu trabajo en un archivo y usa Nuevo proyecto para reiniciar el guardado local.',true);
   if(!this.db)return;
   this.failedRestore=true;
  }
  this.ready=true;
  for(const event of ['pointerup','keyup','change','input','wheel','mx:draftchange','mx:unitschange','mx:session-change']){
   window.addEventListener(event,()=>this.schedule(),{capture:true,passive:true});
  }
  document.addEventListener('visibilitychange',()=>{if(document.hidden)void this.save();});
  window.addEventListener('beforeunload',()=>this.quickSave(),true);
  this.schedule();
 }
 schedule(){
  if(!this.ready||this.conflict||this.failedRestore)return;
  clearTimeout(this.timer);
  this.timer=window.setTimeout(()=>void this.save(),450);
 }
 // Keep the latest view for immediate refresh only if its assets are committed.
 private quickSave(){
  if(!this.ready||this.conflict||this.failedRestore)return;
  try{
   const data=this.capture();
   if(data===undefined)return;
   const {keys,json}=this.describe(data);
   if(keys.every(k=>this.last?.keys.includes(k))){
    sessionStorage.setItem(pendingKey,JSON.stringify({revision:this.last?.revision??null,json}));
   }
  }catch{/* The last complete IndexedDB transaction remains intact. */}
 }
 async clear(){
  clearTimeout(this.timer);
  try{sessionStorage.removeItem(pendingKey);}catch{}
  if(!this.db)return;
  await this.writing?.catch(()=>{});
  this.failedRestore=false;
  await this.save(true);reclaimArchives();
 }
 private async commit(data:Capture|null,record:RecordData){
  const previous=this.last;
  const fresh=new Map<string,StoredFile>();
  for(const [i,file] of (data?.files??[]).entries()){
   if(!previous?.keys.includes(record.keys[i])&&!fresh.has(record.keys[i]))fresh.set(record.keys[i],await pack(originalArchive.get(file)??file));
  }
  // Compare revisions and replace files and metadata in a single transaction.
  await new Promise<void>((resolve,reject)=>{
   const tx=this.db!.transaction(store,'readwrite'),obj=tx.objectStore(store);
   tx.oncomplete=()=>resolve();tx.onabort=()=>reject(tx.error);
   const read=obj.get(head);
   read.onsuccess=()=>{
    if(read.result?.revision!==previous?.revision){this.conflict=true;tx.abort();return;}
    try{
     previous?.keys.forEach(key=>{if(!record.keys.includes(key))obj.delete(key);});
     fresh.forEach((file,key)=>obj.put(file,key));
     obj.put(record,head);
    }catch{tx.abort();}
   };
  });
  this.last=record;
  try{sessionStorage.removeItem(pendingKey);}catch{}
  this.message(data?'Sesión guardada localmente':'Guardado local activo');
 }
 private async save(clear=false){
  if(!this.ready||!this.db||this.conflict||this.failedRestore)return;
  if(this.writing){this.schedule();return;}
  try{
   const data=clear?null:this.capture();
   if(data===undefined)return;
   const {keys,json}=this.describe(data);
   if(json===(this.last?.json??'null'))return;
   this.message('Guardando localmente…');
   this.writing=this.commit(data,{keys,json,revision:crypto.randomUUID()});
   await this.writing;
  }catch(e){
   const reason=this.conflict?'Otra pestaña actualizó la sesión.':e instanceof DOMException&&e.name==='QuotaExceededError'?'Espacio local insuficiente.':'No se pudo guardar la sesión local.';
   this.message(reason+' Guarda un .mxproject.',true);
  }finally{this.writing=undefined;}
 }
}
