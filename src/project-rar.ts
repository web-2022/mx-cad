// A single extracted model can be recreated from its smaller source archive.
export const originalArchive=new WeakMap<File,File>();
export async function expandArchives(files:File[],operation:AbortController){
   const extracted:File[]=[];
   for(const file of files){
    if(!/\.rar$/i.test(file.name)){extracted.push(file);continue;}
    if(file.size>512*1024*1024)throw Error('El archivo comprimido excede 512 MiB.');
    const group=await new Promise<File[]>((resolve,reject)=>{
     const worker=new Worker(new URL('./rar-worker.ts',import.meta.url),{type:'module'});
     const abort=()=>{cleanup();reject(new DOMException('Cancelado','AbortError'));};
     const cleanup=()=>{worker.terminate();operation.signal.removeEventListener('abort',abort);};
     operation.signal.addEventListener('abort',abort,{once:true});
     worker.onmessage=({data})=>{cleanup();if(data.error)reject(Error(data.error));else resolve(data.files);};
     worker.onerror=()=>{cleanup();reject(Error('Falló el lector RAR.'));};
     worker.postMessage(file);
    });
    if(group.length===1&&group[0].size>file.size)originalArchive.set(group[0],file);
    extracted.push(...group);
   }
   return extracted;
}
