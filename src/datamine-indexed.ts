import {unzipSync} from 'fflate';
import {datamineHeader} from './datamine-reader.ts';
import type {Surface} from './dxf-surface.ts';

function table(bytes:Uint8Array,fields:string[]){
 const buffer=bytes.buffer as ArrayBuffer;
 const {defs,count,width,page,word,little,perPage,headerPages}=datamineHeader(buffer);
 const view=new DataView(buffer);
 const columns=fields.map(name=>{
  const field=defs.find(d=>d.name.trim().toUpperCase()===name&&d.numeric);
  if(!field)throw Error('Falta el campo '+name);
  return field;
 });
 function get(row:number,j:number){
  const c=columns[j];
  const offset=(headerPages+Math.floor(row/perPage))*page+(row%perPage*width+c.position-1)*word;
  const v=!c.position?Number(c.fallback):word===8?view.getFloat64(offset,little):view.getFloat32(offset,little);
  if(!Number.isFinite(v)||Math.abs(v+1e30)<2e23)throw Error(`${fields[j]} inválido en registro ${row+1}`);
  return v;
 }
 return {count,get};
}

export async function indexedSurface(file:File,progress:(n:number)=>void):Promise<Surface>{
 let pt:Uint8Array,tr:Uint8Array;
 if(/\.zip$/i.test(file.name)){
  let total=0,entries=0;
  const files=unzipSync(new Uint8Array(await file.arrayBuffer()),{filter:e=>{
   if(!/(?:\.(?:pt|tr)|(?:pt|tr)\.dm)$/i.test(e.name)||e.name.startsWith('__MACOSX/'))return false;
   if(++entries>2||(total+=e.originalSize)>1500*1024**2)throw Error('Usa un ZIP con un único par Datamine de hasta 1500 MiB descomprimidos.');
   return true;
  }});
  const keys=Object.keys(files),p=keys.find(k=>/(\.pt|pt\.dm)$/i.test(k));
  const t=p&&keys.find(k=>k.toLowerCase()===p.toLowerCase().replace(/pt(\.dm)?$/,'tr$1'));
  if(!p||!t)throw Error('El ZIP debe contener un par binario pt.dm y tr.dm con el mismo nombre base.');
  pt=files[p];tr=files[t];
 }else{
  const size=new DataView(await file.slice(0,4).arrayBuffer()).getUint32(0,true);
  pt=new Uint8Array(await file.slice(4,size+4).arrayBuffer());
  tr=new Uint8Array(await file.slice(size+4).arrayBuffer());
 }
 progress(35);
 const points=table(pt,['PID','XP','YP','ZP']),faces=table(tr,['PID1','PID2','PID3']);
 const positions=new Float64Array(points.count*3),indices=new Uint32Array(faces.count*3);
 const min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity];
 // Dense 1-based identifiers need no hash table, even for millions of points.
 let lookup:Map<number,number>|undefined;
 for(let i=0;i<points.count;i++){
  const id=points.get(i,0);
  if(id!==i+1&&!lookup){
   lookup=new Map();
   for(let j=0;j<i;j++)lookup.set(j+1,j);
  }
  if(!Number.isSafeInteger(id)||lookup?.has(id))throw Error('PID inválido o duplicado: '+id);
  lookup?.set(id,i);
  for(let j=0;j<3;j++){
   const v=points.get(i,j+1);
   positions[3*i+j]=v;min[j]=Math.min(min[j],v);max[j]=Math.max(max[j],v);
  }
 }
 progress(60);
 for(let i=0;i<faces.count;i++){
  for(let j=0;j<3;j++){
   const id=faces.get(i,j),index=lookup?lookup.get(id):id-1;
   if(index===undefined||!Number.isSafeInteger(index)||index<0||index>=points.count)throw Error(`Triángulo ${i+1}: PID ${id} ausente.`);
   indices[3*i+j]=index;
  }
  const a=indices[i*3],b=indices[i*3+1],c=indices[i*3+2];
  if(a===b||b===c||a===c)throw Error('Vértices repetidos en triángulo '+(i+1));
  if(i%500000===0)progress(60+Math.floor(39*i/faces.count));
 }
 const origin=min.map((v,i)=>(v+max[i])/2),records=faces.count;
 return {result:{origin,records,curves:[],warnings:[],meshes:[{name:file.name,positions,indices,pointRecord:0,faceRecord:0}]},
 report:{datamine:true,indexed:true,records,triangles:records,vertices:points.count,meshes:1,origin,bounds:{min,max},curves:0,closedCurves:0,warnings:[]}};
}
