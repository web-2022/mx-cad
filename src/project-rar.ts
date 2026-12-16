// A single extracted model can be recreated from its smaller source archive.
export const originalArchive=new WeakMap<File,File>();
export async function expandArchives(files:File[],operation:AbortController){
   const extracted:File[]=[];
   for(const file of files){
    const zip=/\.zip$/i.test(file.name);
    if(!/\.(rar|zip)$/i.test(file.name)){extracted.push(file);continue;}
    if(!zip&&file.size>512*1024*1024)throw Error('El archivo comprimido excede 512 MiB.');
    const group=await new Promise<File[]>((resolve,reject)=>{
     const worker=zip?new Worker(new URL('./zip-models.worker.ts',import.meta.url),{type:'module'}):new Worker(new URL('./rar-worker.ts',import.meta.url),{type:'module'});
     const abort=()=>{cleanup();reject(new DOMException('Cancelado','AbortError'));};
     const cleanup=()=>{worker.terminate();operation.signal.removeEventListener('abort',abort);};
     operation.signal.addEventListener('abort',abort,{once:true});
     worker.onmessage=({data})=>{cleanup();if(data.error)reject(Error(data.error));else resolve(data.files);};
     worker.onerror=()=>{cleanup();reject(Error('Falló el lector de archivos comprimidos.'));};
     worker.postMessage(file);
    });
    if(!zip&&group.length===1&&group[0].size>file.size)originalArchive.set(group[0],file);
    extracted.push(...group);
   }
   return extracted;
}
