export interface Part {xyz:ArrayLike<number>; faces:ArrayLike<number>[]}
export interface Result {area:number;volume?:number;reason?:string}

// Weld duplicate CAD corners. Large indexed Datamine meshes already share vertices.
export function measureMesh(parts:Part[]):Result{
 let area=0,volume=0,reason='';
 const count=parts.reduce((n,p)=>n+p.faces.reduce((k,f)=>k+f.length,0),0);
 const weld=count<=1500000;
 const ids=new Map<string,number>();
 const edges=new Map<number,number>();
 const stride=count+1;
 const parent:number[]=[],integrals:number[]=[];
 function root(i:number){while(parent[i]!==i){parent[i]=parent[parent[i]];i=parent[i];}return i;}
 const origin=[parts[0].xyz[0],parts[0].xyz[1],parts[0].xyz[2]];
 for(const {xyz:p,faces} of parts){
  const n=p.length/3;
  let sum=0;
  function vertex(i:number){
   const key=p[i]+','+p[i+1]+','+p[i+2];
   let id=ids.get(key);
   if(id===undefined){id=ids.size;ids.set(key,id);}
   return id;
  }
  for(const f of faces)for(let i=0;i<f.length;i+=3){
   const a=f[i]*3,b=f[i+1]*3,c=f[i+2]*3;
   const ux=p[b]-p[a],uy=p[b+1]-p[a+1],uz=p[b+2]-p[a+2];
   const vx=p[c]-p[a],vy=p[c+1]-p[a+1],vz=p[c+2]-p[a+2];
   const x=uy*vz-uz*vy,y=uz*vx-ux*vz,z=ux*vy-uy*vx;
   const twice=Math.sqrt(x*x+y*y+z*z);
   if(!(twice>0))reason='Hay caras degeneradas';
   area+=twice/2;
   const v=((p[a]-origin[0])*x+(p[a+1]-origin[1])*y+(p[a+2]-origin[2])*z)/6;
   sum+=v;
   if(!weld||reason)continue;
   const face=parent.length;
   parent.push(face);integrals.push(v);
   const t=[vertex(a),vertex(b),vertex(c)];
   for(let j=0;j<3;j++){
    const u=t[j],w=t[(j+1)%3],key=Math.min(u,w)*stride+Math.max(u,w);
    const prev=edges.get(key);
    if(prev===undefined)edges.set(key,(face+1)*(u<w?1:-1));
    else if(!prev||(prev>0)===(u<w))reason='Aristas repetidas u orientación inconsistente';
    else{parent[root(face)]=root(Math.abs(prev)-1);edges.set(key,0);}
   }
  }
  if(weld)continue;
  // Sort directed edges in bounded batches to keep memory independent of file size.
  const size=faces.reduce((k,f)=>k+f.length,0);
  const batches=Math.ceil(size/3000000);
  if(2*n*n>Number.MAX_SAFE_INTEGER)reason='Índices fuera de rango';
  for(let batch=0;batch<batches&&!reason;batch++){
   let keys=new Float64Array(Math.ceil(size/batches)),used=0;
   for(const f of faces)for(let i=0;i<f.length;i++){
    const u=f[i],w=f[i%3===2?i-2:i+1],lo=Math.min(u,w);
    if(lo%batches!==batch)continue;
    if(used===keys.length){const more=new Float64Array(used*2);more.set(keys);keys=more;}
    keys[used++]=2*(lo*n+Math.max(u,w))+Number(u>w);
   }
   keys.subarray(0,used).sort();
   for(let i=0;i<used;i+=2)if(keys[i]%2||keys[i]+1!==keys[i+1]){reason='Malla abierta o aristas inconsistentes';break;}
  }
  volume+=Math.abs(sum);
 }
 if(weld&&!reason){
  for(const e of edges.values())if(e){reason='Malla abierta';break;}
  const totals=new Map<number,number>();
  integrals.forEach((v,i)=>{const r=root(i);totals.set(r,(totals.get(r)??0)+v);});
  for(const v of totals.values())volume+=Math.abs(v);
 }
 return reason||!volume?{area,reason:reason||'Volumen no verificable'}:{area,volume};
}
