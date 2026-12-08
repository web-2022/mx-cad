import triangulate from 'cdt2d';
export interface TerrainCurve {points:{x:number;y:number;z?:number}[];closed:boolean}
export function terrain(curves:TerrainCurve[],maxEdge=0,unit=0,progress:(message:string)=>void=()=>{}){
 progress('Preparando vértices y restricciones…');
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
   if(points.length>=500000)throw Error('La conversión admite hasta 500 000 vértices únicos, sin simplificación. Divide por zonas o selecciona menos capas.');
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
 // A two-dimensional bounding-volume tree avoids comparing every pair whose X
 // ranges overlap (vertical contours were pathological for the old sweep).
 progress(`Validando topología de ${points.length.toLocaleString('es')} vértices…`);
 const boxes=edges.map(([a,b])=>({minX:Math.min(xy[a][0],xy[b][0]),maxX:Math.max(xy[a][0],xy[b][0]),minY:Math.min(xy[a][1],xy[b][1]),maxY:Math.max(xy[a][1],xy[b][1])}));
 type Box=typeof boxes[number];
 type Node=Box&{ids?:number[];left?:Node;right?:Node};
 const build=(ids:number[]):Node=>{
  const node:Node={minX:Infinity,minY:Infinity,maxX:-Infinity,maxY:-Infinity};
  for(const i of ids){const b=boxes[i];node.minX=Math.min(node.minX,b.minX);node.minY=Math.min(node.minY,b.minY);node.maxX=Math.max(node.maxX,b.maxX);node.maxY=Math.max(node.maxY,b.maxY);}
  if(ids.length<=8){node.ids=ids;return node;}
  const x=node.maxX-node.minX>=node.maxY-node.minY;
  ids.sort((a,b)=>x?(boxes[a].minX+boxes[a].maxX)-(boxes[b].minX+boxes[b].maxX):(boxes[a].minY+boxes[a].maxY)-(boxes[b].minY+boxes[b].maxY));
  const mid=ids.length>>1;node.left=build(ids.slice(0,mid));node.right=build(ids.slice(mid));return node;
 };
 const root=build(edges.map((_,i)=>i));
 const overlaps=(a:Box,b:Box)=>a.minX<=b.maxX&&a.maxX>=b.minX&&a.minY<=b.maxY&&a.maxY>=b.minY;
 let comparisons=0;
 for(let i=0;i<edges.length;i++){
  const pending=[root];
  while(pending.length){const node=pending.pop()!;if(!overlaps(boxes[i],node))continue;
   if(!node.ids){pending.push(node.left!,node.right!);continue;}
   for(const j of node.ids){if(j<=i||!overlaps(boxes[i],boxes[j]))continue;
    if(++comparisons>50000000)throw Error('La topología contiene demasiados segmentos superpuestos para validar en una operación; divide por zonas. No se ha omitido geometría.');
    const [ai,bi]=edges[i],[ci,di]=edges[j];
    const a=xy[ai],b=xy[bi],c=xy[ci],d=xy[di];
    if((cross(a,b,c)*cross(a,b,d)<0&&cross(c,d,a)*cross(c,d,b)<0)||
     (ci!==ai&&ci!==bi&&on(a,b,c))||(di!==ai&&di!==bi&&on(a,b,d))||
     (ai!==ci&&ai!==di&&on(c,d,a))||(bi!==ci&&bi!==di&&on(c,d,b)))throw Error('Hay curvas cruzadas, superpuestas o vértices sobre segmentos sin dividir. Corrige la topología antes de triangular.');
   }
  }
 }
 progress('Triangulando; la operación sigue siendo cancelable…');
 let removed=0;
 // Rotate only the numerical triangulation basis to avoid vertical sweep degeneracy.
 // This is a rigid transform: original coordinates and distances are unchanged.
 const angle=.371,cos=Math.cos(angle),sin=Math.sin(angle);
 const triangulationXY=xy.map(([x,y])=>[cos*x-sin*y,sin*x+cos*y]);
 const cells=triangulate(triangulationXY,edges,{exterior:true,interior:true}).filter(t=>{
  if(Math.abs(cross(xy[t[0]],xy[t[1]],xy[t[2]]))<1e-12)return false;
  if(maxEdge>0&&t.some((v,i)=>Math.hypot(xy[v][0]-xy[t[(i+1)%3]][0],xy[v][1]-xy[t[(i+1)%3]][1])>maxEdge)){removed++;return false;}
  if(cross(xy[t[0]],xy[t[1]],xy[t[2]])<0)[t[1],t[2]]=[t[2],t[1]];return true;
 });
 if(!cells.length)throw Error('No se generan caras: revisa curvas colineales o el límite de arista.');
 progress('Preparando el DXF de la superficie…');
 // Flush text in batches rather than retaining millions of individual strings.
 const chunks:string[]=[],out:string[]=[];const pair=(c:number,v:string|number)=>{out.push(String(c),String(v));if(out.length>=16384){chunks.push(out.join('\n')+'\n');out.length=0;}};
 pair(0,'SECTION');pair(2,'HEADER');pair(9,'$ACADVER');pair(1,'AC1021');pair(9,'$INSUNITS');pair(70,unit);pair(0,'ENDSEC');pair(0,'SECTION');pair(2,'ENTITIES');
 let remap=new Map<number,number>(),faces:number[][]=[],handle=256;
 const entity=(type:string)=>{pair(0,type);pair(5,(handle++).toString(16).toUpperCase());};
 const flush=()=>{if(!faces.length)return;entity('POLYLINE');pair(8,'VG_SUPERFICIE');pair(66,1);pair(70,64);pair(10,0);pair(20,0);pair(30,0);pair(71,remap.size);pair(72,faces.length);
  for(const index of remap.keys()){entity('VERTEX');pair(8,'VG_SUPERFICIE');pair(70,192);pair(10,points[index][0]);pair(20,points[index][1]);pair(30,points[index][2]);}
  for(const face of faces){entity('VERTEX');pair(8,'VG_SUPERFICIE');pair(70,128);pair(10,0);pair(20,0);pair(30,0);face.forEach((v,i)=>pair(71+i,v));}entity('SEQEND');remap=new Map();faces=[];
 };
 for(const t of cells){if(remap.size+3>32000||faces.length>=30000)flush();faces.push(t.map(v=>{if(!remap.has(v))remap.set(v,remap.size+1);return remap.get(v)!;}));}flush();pair(0,'ENDSEC');pair(0,'EOF');
 chunks.push(out.join('\n')+'\n');
 return {dxf:chunks.join(''),vertices:points.length,triangles:cells.length,rejected,removed};
}
