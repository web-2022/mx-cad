import {terrain} from './terrain';
import {prepareContours,cropContours} from './terrain-input';
self.onmessage=e=>{try{
 self.postMessage({progress:'Preparando curvas con la tolerancia elegida…'});
 const sourceVertices=e.data.packed.counts.reduce((n:number,v:number)=>n+v,0);
 const crop=e.data.bounds?cropContours(e.data.packed,e.data.bounds):undefined;
 const prepared=prepareContours(crop?.packed??e.data.packed,e.data.tolerance??0);
 const result=terrain(prepared.curves,e.data.maxEdge,e.data.unit,message=>self.postMessage({progress:message}));
 self.postMessage({result:{...result,rejected:result.rejected+prepared.rejected+(crop?.rejected??0),bounds:e.data.bounds,sourceVertices,keptVertices:prepared.keptVertices,tolerance:prepared.tolerance}});
}catch(error){self.postMessage({error:error instanceof Error?error.message:String(error)});}};
