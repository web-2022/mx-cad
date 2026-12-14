import type {Surface} from "./dxf-surface";
export function importSurface(file:File,signal:AbortSignal,progress:(n:number)=>void){
    return new Promise<Surface|undefined>((resolve,reject)=>{
        const worker=new Worker(new URL('./dxf-surface.worker.ts',import.meta.url),{type:'module'});
        function close(){worker.terminate();signal.removeEventListener('abort',abort);}
        function abort(){close();reject(new DOMException('Cancelado','AbortError'));}
        if(signal.aborted)return abort();
        signal.addEventListener('abort',abort,{once:true});
        worker.onmessage=({data})=>{
            if(data.progress!==undefined)return progress(data.progress);
            close();
            if(data.error)reject(Error(data.error));else resolve(data.surface);
        };
        worker.onerror=()=>{close();reject(Error('No se pudo leer la superficie DXF.'));};
        worker.postMessage(file);
    });
}
