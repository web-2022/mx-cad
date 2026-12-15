import type {MsrResult} from './msr';
export interface MsrReport {datamine?:boolean;markers?:number;dxf?:boolean;units?:number;indexed?:boolean;colors?:(string|null)[];pointFragments?:number;faceFragments?:number;records:number;meshes:number;curves:number;closedCurves:number;vertices:number;triangles:number;origin:number[];bounds:{min:number[];max:number[]};warnings:string[]}
export async function importMsr(file:File,signal:AbortSignal,forceNative=false):Promise<{file?:File;native?:MsrResult;report:MsrReport}>{
 if(file.size>128*1024*1024)throw Error('El lector MSR admite hasta 128 MiB por archivo.');
 const bytes=await file.arrayBuffer();if(signal.aborted)throw new DOMException('Cancelado','AbortError');
 return new Promise((resolve,reject)=>{
  const worker=new Worker(new URL('./msr.worker.ts',import.meta.url),{type:'module'});
  const finish=(error?:Error,data?:{dxf?:string;native?:MsrResult;report:MsrReport})=>{clearTimeout(timer);worker.terminate();signal.removeEventListener('abort',abort);if(error)reject(error);else{if(/\.msr%$/i.test(file.name))data!.report.warnings.push('Se abrió la variante .msr%. Su contenido puede diferir del .msr principal; no se presupone que sean idénticos.');resolve({native:data!.native,file:data!.dxf===undefined?undefined:new File([data!.dxf],file.name.replace(/\.msr%?$/i,'')+'-geometria.dxf',{type:'application/dxf'}),report:data!.report});}};
  const abort=()=>finish(new DOMException('Cancelado','AbortError'));signal.addEventListener('abort',abort,{once:true});
  const timer=setTimeout(()=>finish(Error('La lectura MSR excedió 60 segundos.')),60000);
  worker.onerror=()=>finish(Error('No se pudo ejecutar el lector local MSR.'));
  worker.onmessage=({data})=>data.error?finish(Error(data.error)):finish(undefined,data);
  worker.postMessage({bytes,forceNative},[bytes]);
 });
}
