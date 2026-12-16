// Keep large expansions outside the browser's temporary Blob pool. Each tab
// owns a directory while open. Reclaim abandoned directories on the next load.
const prefix='mx-cad-rar-';
let folder:Promise<FileSystemDirectoryHandle|undefined>|undefined;
async function scratch(){
 if(!navigator.storage?.getDirectory||!navigator.locks)return;
 const root=await navigator.storage.getDirectory();
 const keys=(root as FileSystemDirectoryHandle & {keys():AsyncIterable<string>}).keys();
 for await(const key of keys){
  if(!/^mx-cad-rar-[0-9a-f-]{36}$/.test(key))continue;
  await navigator.locks.request(key,{ifAvailable:true},async lock=>{
   if(lock)await root.removeEntry(key,{recursive:true}).catch(()=>{});
  });
 }
 const name=prefix+crypto.randomUUID();
 return new Promise<FileSystemDirectoryHandle>((resolve,reject)=>{
  void navigator.locks.request(name,async()=>{
   resolve(await root.getDirectoryHandle(name,{create:true}));
   await new Promise<void>(done=>window.addEventListener('pagehide',()=>done(),{once:true}));
  }).catch(reject);
 });
}
export function reclaimArchives(){
 if(!folder)return;
 const current=folder;folder=undefined;
 void current.then(async dir=>{
  if(!dir)return;
  const root=await navigator.storage.getDirectory();
  await root.removeEntry(dir.name,{recursive:true});
 }).catch(()=>{});
}
export const originalArchive=new WeakMap<File,File>();
export async function expandArchives(files:File[],operation:AbortController){
   const extracted:File[]=[];
   for(const file of files){
    const zip=/\.zip$/i.test(file.name);
    if(!/\.(rar|zip)$/i.test(file.name)){extracted.push(file);continue;}
    if(!zip&&file.size>512*1024*1024)throw Error('El archivo comprimido excede 512 MiB.');
    const directory=zip?undefined:await (folder??=scratch().catch(()=>undefined));
    const group=await new Promise<File[]>((resolve,reject)=>{
     const worker=zip?new Worker(new URL('./zip-models.worker.ts',import.meta.url),{type:'module'}):new Worker(new URL('./rar-worker.ts',import.meta.url),{type:'module'});
     const abort=()=>{cleanup();reject(new DOMException('Cancelado','AbortError'));};
     const cleanup=()=>{worker.terminate();operation.signal.removeEventListener('abort',abort);};
     operation.signal.addEventListener('abort',abort,{once:true});
     worker.onmessage=({data})=>{cleanup();if(data.error)reject(Error(data.error));else resolve(data.files);};
     worker.onerror=()=>{cleanup();reject(Error('Falló el lector de archivos comprimidos.'));};
     worker.postMessage(zip?file:{file,directory});
    });
    if(!zip&&group.reduce((n,f)=>n+f.size,0)>file.size)for(const member of group)originalArchive.set(member,file);
    extracted.push(...group);
   }
   return extracted;
}
