import triangulate from 'cdt2d';
export interface TerrainCurve {points:{x:number;y:number;z?:number}[];closed:boolean}
export function terrain(curves:TerrainCurve[],maxEdge=0,unit=0){
 const points:number[][]=[],edges:number[][]=[],seen=new Map<string,number>(),edgeSet=new Set<string>();
 let rejected=0;
 for(const curve of curves){
  if(curve.points.length<2)continue;
  if(curve.points.some(p=>![p.x,p.y,p.z??0].every(Number.isFinite)))throw Error('Hay coordenadas inválidas.');
  const zs=curve.points.map(p=>p.z??0);
  if(zs.reduce((a,b)=>Math.max(a,b),-Infinity)-zs.reduce((a,b)=>Math.min(a,b),Infinity)>1e-6){rejected++;continue;}
  const ids=curve.points.map(p=>{
   const key=`${p.x},${p.y}`,old=seen.get(key);
   if(old!==undefined){if(Math.abs(points[old][2]-(p.z??0))>1e-6)throw Error('Dos curvas tienen la misma posición XY y distinta elevación.');return old;}
   if(points.length>=100000)throw Error('Máximo 100 000 vértices por conversión; selecciona menos capas.');
   seen.set(key,points.length);points.push([p.x,p.y,p.z??0]);return points.length-1;
  });
  for(let i=1;i<ids.length+(curve.closed?1:0);i++){
   const a=ids[i-1],b=ids[i%ids.length];if(a===b)continue;
   const key=a<b?`${a}:${b}`:`${b}:${a}`;if(!edgeSet.has(key)){edgeSet.add(key);edges.push([a,b]);}
  }
 }
 if(points.length<3)throw Error('Selecciona capas con al menos tres vértices de curvas horizontales.');
 const origin=points[0],xy=points.map(p=>[p[0]-origin[0],p[1]-origin[1]]);
 const z=points.map(p=>p[2]);if(z.reduce((a,b)=>Math.max(a,b),-Infinity)-z.reduce((a,b)=>Math.min(a,b),Infinity)<=1e-6)throw Error('Las curvas deben tener al menos dos elevaciones reales diferentes; no se deducen alturas de textos.');
 const cross=(a:number[],b:number[],c:number[])=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
 const on=(a:number[],b:number[],c:number[])=>Math.abs(cross(a,b,c))<1e-10&&c[0]>=Math.min(a[0],b[0])&&c[0]<=Math.max(a[0],b[0])&&c[1]>=Math.min(a[1],b[1])&&c[1]<=Math.max(a[1],b[1]);
 const sorted=edges.map(e=>({e,min:Math.min(xy[e[0]][0],xy[e[1]][0]),max:Math.max(xy[e[0]][0],xy[e[1]][0])})).sort((a,b)=>a.min-b.min);
 let comparisons=0;
 for(let i=0;i<sorted.length;i++)for(let j=i+1;j<sorted.length&&sorted[j].min<=sorted[i].max;j++){
  if(++comparisons>5000000)throw Error('Validación demasiado compleja: convierte menos capas a la vez.');
  const [ai,bi]=sorted[i].e,[ci,di]=sorted[j].e;
  const a=xy[ai],b=xy[bi],c=xy[ci],d=xy[di];
  if(Math.max(a[1],b[1])<Math.min(c[1],d[1])||Math.max(c[1],d[1])<Math.min(a[1],b[1]))continue;
  if((cross(a,b,c)*cross(a,b,d)<0&&cross(c,d,a)*cross(c,d,b)<0)||
   (ci!==ai&&ci!==bi&&on(a,b,c))||(di!==ai&&di!==bi&&on(a,b,d))||
   (ai!==ci&&ai!==di&&on(c,d,a))||(bi!==ci&&bi!==di&&on(c,d,b)))throw Error('Hay curvas cruzadas, superpuestas o vértices sobre segmentos sin dividir. Corrige la topología antes de triangular.');
 }
 let removed=0;
 const cells=triangulate(xy,edges,{exterior:true,interior:true}).filter(t=>{
  if(Math.abs(cross(xy[t[0]],xy[t[1]],xy[t[2]]))<1e-12)return false;
  if(maxEdge>0&&t.some((v,i)=>Math.hypot(xy[v][0]-xy[t[(i+1)%3]][0],xy[v][1]-xy[t[(i+1)%3]][1])>maxEdge)){removed++;return false;}
  if(cross(xy[t[0]],xy[t[1]],xy[t[2]])<0)[t[1],t[2]]=[t[2],t[1]];return true;
 });
 if(!cells.length)throw Error('No se generan caras: revisa curvas colineales o el límite de arista.');
 const out:string[]=[];const pair=(c:number,v:string|number)=>{out.push(String(c),String(v));};
 pair(0,'SECTION');pair(2,'HEADER');pair(9,'$ACADVER');pair(1,'AC1021');pair(9,'$INSUNITS');pair(70,unit);pair(0,'ENDSEC');pair(0,'SECTION');pair(2,'ENTITIES');
 let remap=new Map<number,number>(),faces:number[][]=[];
 const flush=()=>{if(!faces.length)return;pair(0,'POLYLINE');pair(8,'VG_SUPERFICIE');pair(66,1);pair(70,64);pair(10,0);pair(20,0);pair(30,0);pair(71,remap.size);pair(72,faces.length);
  for(const index of remap.keys()){pair(0,'VERTEX');pair(8,'VG_SUPERFICIE');pair(70,192);pair(10,points[index][0]);pair(20,points[index][1]);pair(30,points[index][2]);}
  for(const face of faces){pair(0,'VERTEX');pair(8,'VG_SUPERFICIE');pair(70,128);pair(10,0);pair(20,0);pair(30,0);face.forEach((v,i)=>pair(71+i,v));}pair(0,'SEQEND');remap=new Map();faces=[];
 };
 for(const t of cells){if(remap.size+3>32000||faces.length>=30000)flush();faces.push(t.map(v=>{if(!remap.has(v))remap.set(v,remap.size+1);return remap.get(v)!;}));}flush();pair(0,'ENDSEC');pair(0,'EOF');
 return {dxf:out.join('\n')+'\n',vertices:points.length,triangles:cells.length,rejected,removed};
}
