import type {TerrainCurve} from './terrain';
export interface PackedContours {coordinates:Float64Array;counts:Uint32Array;closed:Uint8Array}
/** Transfer compact coordinates to the worker rather than cloning millions of JS objects. */
export function packContours(curves:TerrainCurve[]):PackedContours{
 const total=curves.reduce((n,c)=>n+c.points.length,0);
 if(total>10000000)throw Error('Más de 10 millones de vértices de entrada: selecciona una zona o menos capas.');
 const coordinates=new Float64Array(total*3),counts=new Uint32Array(curves.length),closed=new Uint8Array(curves.length);let offset=0;
 curves.forEach((curve,i)=>{counts[i]=curve.points.length;closed[i]=Number(curve.closed);for(const p of curve.points){coordinates[offset++]=p.x;coordinates[offset++]=p.y;coordinates[offset++]=p.z??0;}});
 return {coordinates,counts,closed};
}
/** Douglas-Peucker on XY with distance to the finite segment, preserving original XYZ. */
export function prepareContours(input:PackedContours,tolerance=0){
 if(!Number.isFinite(tolerance)||tolerance<0)throw Error('La tolerancia debe ser un número mayor o igual que cero.');
 const {coordinates:p,counts,closed}=input,curves:TerrainCurve[]=[];let offset=0,sourceVertices=0,keptVertices=0,rejected=0;
 for(let c=0;c<counts.length;c++){
  const n=counts[c],base=offset;offset+=n*3;sourceVertices+=n;
  if(n<2)continue;
  let minZ=Infinity,maxZ=-Infinity;
  for(let i=base;i<offset;i+=3){if(!Number.isFinite(p[i])||!Number.isFinite(p[i+1])||!Number.isFinite(p[i+2]))throw Error('Hay coordenadas inválidas.');minZ=Math.min(minZ,p[i+2]);maxZ=Math.max(maxZ,p[i+2]);}
  if(maxZ-minZ>1e-6){rejected++;continue;}
  const keep=new Uint8Array(n);keep[0]=keep[n-1]=1;
  if(tolerance===0)keep.fill(1);
  else{
   const tasks:number[]=[0,n-1];
   // Split closed loops before simplification, retaining at least three anchors.
   if(closed[c]){
    if(n<=3)keep.fill(1);
    else{const a=Math.max(1,Math.floor((n-1)/3)),b=Math.min(n-2,Math.max(a+1,Math.floor(2*(n-1)/3)));keep[a]=keep[b]=1;tasks.splice(0,2,0,a,a,b,b,n-1);}
   }
   while(tasks.length){const end=tasks.pop()!,start=tasks.pop()!;const ax=p[base+start*3],ay=p[base+start*3+1],dx=p[base+end*3]-ax,dy=p[base+end*3+1]-ay,den=dx*dx+dy*dy;let index=-1,max=tolerance*tolerance;
    for(let i=start+1;i<end;i++){const x=p[base+i*3]-ax,y=p[base+i*3+1]-ay,t=den?Math.max(0,Math.min(1,(x*dx+y*dy)/den)):0,d=(x-t*dx)**2+(y-t*dy)**2;if(d>max){index=i;max=d;}}
    if(index>=0){keep[index]=1;tasks.push(start,index,index,end);}
   }
  }
  const points:TerrainCurve['points']=[];
  for(let i=0;i<n;i++)if(keep[i])points.push({x:p[base+i*3],y:p[base+i*3+1],z:p[base+i*3+2]});
  keptVertices+=points.length;
  if(keptVertices>750000)throw Error(`La entrada contiene ${counts.reduce((n,v)=>n+v,0).toLocaleString('es')} vértices y conserva más de 750 000 puntos de curvas. Elige una tolerancia mayor para la superficie o selecciona menos capas. El original no se modifica.`);
  curves.push({points,closed:!!closed[c]});
 }
 return {curves,sourceVertices,keptVertices,rejected,tolerance};
}
export interface TerrainBounds {minX:number;minY:number;maxX:number;maxY:number}
/** Explicit XY work zone: clip segments, never join across an excluded stretch. */
export function cropContours(input:PackedContours,b:TerrainBounds){
 if(!Object.values(b).every(Number.isFinite)||b.minX>=b.maxX||b.minY>=b.maxY)throw Error('Los límites XY de la zona no son válidos.');
 const p=input.coordinates,curves:TerrainCurve[]=[];let offset=0,rejected=0;
 for(let c=0;c<input.counts.length;c++){
  const n=input.counts[c],base=offset;offset+=n*3;if(n<2)continue;
  let low=Infinity,high=-Infinity,allInside=true;
  for(let i=base;i<offset;i+=3){if(![p[i],p[i+1],p[i+2]].every(Number.isFinite))throw Error('Hay coordenadas inválidas.');low=Math.min(low,p[i+2]);high=Math.max(high,p[i+2]);if(p[i]<b.minX||p[i]>b.maxX||p[i+1]<b.minY||p[i+1]>b.maxY)allInside=false;}
  if(high-low>1e-6){rejected++;continue;}
  let piece:TerrainCurve['points']=[];
  const flush=()=>{if(piece.length>=2)curves.push({points:piece,closed:!!input.closed[c]&&allInside});piece=[];};
  for(let j=1;j<n+(input.closed[c]?1:0);j++){
   const ai=base+(j-1)*3,bi=base+(j%n)*3,ax=p[ai],ay=p[ai+1],dx=p[bi]-ax,dy=p[bi+1]-ay;
   let enter=0,exit=1,valid=true;
   for(const [den,num]of [[-dx,ax-b.minX],[dx,b.maxX-ax],[-dy,ay-b.minY],[dy,b.maxY-ay]]){
    if(den===0){if(num<0){valid=false;break;}continue;}const t=num/den;if(den<0)enter=Math.max(enter,t);else exit=Math.min(exit,t);if(enter>exit){valid=false;break;}
   }
   if(!valid||enter===exit){flush();continue;}
   const point=(t:number)=>t===0?{x:ax,y:ay,z:p[ai+2]}:t===1?{x:p[bi],y:p[bi+1],z:p[bi+2]}:{x:Math.max(b.minX,Math.min(b.maxX,ax+t*dx)),y:Math.max(b.minY,Math.min(b.maxY,ay+t*dy)),z:p[ai+2]+t*(p[bi+2]-p[ai+2])};
   const a=point(enter),z=point(exit),last=piece.at(-1);if(last&&(last.x!==a.x||last.y!==a.y))flush();if(!piece.length)piece.push(a);piece.push(z);if(exit<1)flush();
  }
  flush();
 }
 return {packed:packContours(curves),rejected};
}
