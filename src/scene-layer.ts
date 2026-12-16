import * as T from 'three';
import type {ProjectEntry} from './project-data';
import type {readDmGeometry} from './datamine-sectors';
import type {DmOverview} from './datamine-sectors';
import type {MsrResult} from './msr';
import type {CadOverlay} from './mixed-cad';

// Keep the original coordinates in doubles. GPU coordinates stay local to each file.
type Geometry=Awaited<ReturnType<typeof readDmGeometry>>;
// One decoder per sequential import. Terminate on cancellation or failure.
export class GeometryReader{
 private worker?:Worker;
 close(){this.worker?.terminate();this.worker=undefined;}
 read(entry:ProjectEntry,signal:AbortSignal){
  return new Promise<Geometry>((resolve,reject)=>{
   const worker=this.worker??=new Worker(new URL('./dm-geometry.worker.ts',import.meta.url),{type:'module'});
   const stop=()=>{signal.removeEventListener('abort',abort);worker.onmessage=null;worker.onerror=null;};
   const abort=()=>{stop();this.close();reject(new DOMException('Cancelado','AbortError'));};
   if(signal.aborted)return abort();
   signal.addEventListener('abort',abort,{once:true});
   worker.onerror=()=>{stop();this.close();reject(Error('No se pudo leer la geometría DM.'));};
   worker.onmessage=({data})=>{stop();if(data.error)reject(Error(data.error));else resolve(data.model);};
   worker.postMessage({file:entry.file,state:entry.state?.block});
  });
 }
}
export class SceneLayer {
 blockCount=0;
 readonly group=new T.Group();
 readonly meshes:any[]=[];
 private box=new T.Box3();
 private tint:string;
 private origin:number[];
 readonly entry:ProjectEntry;
 constructor(entry:ProjectEntry,origin:number[],tint:string){
  this.entry=entry;this.origin=[...origin];this.tint=tint;this.group.visible=entry.visible;
 }
 private geometry(points:ArrayLike<number>){
  const g=new T.BufferGeometry(),local=new Float32Array(points.length);
  for(let i=0;i<points.length;i++)local[i]=points[i]-this.origin[i%3];
  g.setAttribute('position',new T.BufferAttribute(local,3));
  g.computeBoundingBox();this.box.union(g.boundingBox);
  return g;
 }
 private surface(points:ArrayLike<number>,indices?:Uint32Array){
  const g=this.geometry(points);
  g.setIndex(new T.BufferAttribute(indices??Uint32Array.from({length:points.length/3},(_,i)=>i),1));
  const material=new T.MeshPhongMaterial({flatShading:true,side:T.DoubleSide,shininess:0});
  material.forceSinglePass=true;
  const mesh=new T.Mesh(g,material);
  this.meshes.push(mesh);this.group.add(mesh);
 }
 native(data:MsrResult){
  this.origin=[...data.origin];
  for(const m of data.meshes)this.surface(m.positions,m.indices);
  for(const c of data.curves)this.group.add(new (c.closed?T.LineLoop:T.Line)(this.geometry(c.positions),new T.LineBasicMaterial()));
  for(const p of data.markers??[])this.group.add(new T.Points(this.geometry(p),new T.PointsMaterial({size:4,sizeAttenuation:false})));
 }
 cad(data:CadOverlay){
  if(data.faces.length)this.surface(data.faces);
  if(data.lines.length)this.group.add(new T.LineSegments(this.geometry(data.lines),new T.LineBasicMaterial()));
 }
 private reload?: (signal:AbortSignal)=>Promise<void>;
 private pending?:AbortController;
 private dots?:any;
 private cubes?:any;
 private typicalSize=0;
 private colored=false;
 grouped=false;
 private refund?:()=>void;
 async dm(signal:AbortSignal,reader:GeometryReader,budget:{remaining:number},overview:(signal:AbortSignal,initial:boolean)=>Promise<void>){
  // Include matrix, point representation, optional colors and upload overhead.
  const bytes=this.blockCount*104;
  const load=async(signal:AbortSignal,initial=false)=>{
   this.grouped=bytes>budget.remaining;
   if(this.grouped){
    this.box.makeEmpty();this.colored=false;
    await overview(signal,initial);
    return;
   }
   budget.remaining-=bytes;
   this.refund=()=>{budget.remaining+=bytes;};
   const decoder=initial?reader:new GeometryReader();
   try{
    const model=await decoder.read(this.entry,signal);
    if(!signal.aborted)this.blocks(model);
   }catch(error){
    if(!signal.aborted)this.release();
    throw error;
   }finally{if(!initial)decoder.close();}
  };
  this.reload=load;
  if(this.entry.visible)await load(signal,true);
 }
 async show(visible:boolean){
  this.group.visible=visible;
  if(!this.reload)return;
  this.pending?.abort();
  if(!visible){this.release();return;}
  if(this.group.children.length||this.refund)return;
  const op=this.pending=new AbortController();
  await this.reload(op.signal);
  this.style(this.entry.color,this.entry.opacity);
 }
 detail(pixels:number){
  if(!this.dots||!this.group.visible)return;
  const far=pixels*this.typicalSize<2.5;
  this.dots.visible=far;this.cubes.visible=!far;
 }
 blocks(model:{positions:Float64Array;sizes:Float64Array;count:number;total?:number;colors?:Uint32Array;basis:ArrayLike<number>}){
  this.blockCount=model.total??model.count;
  this.box.makeEmpty();
  if(!model.count)return;
  const centers=model.count>=4096?new Float32Array(model.count*3):undefined;
  const color=new T.Color();
  this.colored=!!model.colors;
  let sum=0;
  const b=model.basis,base=new T.Matrix4().set(b[0],b[3],b[6],0,b[1],b[4],b[7],0,b[2],b[5],b[8],0,0,0,0,1);
  const mesh=new T.InstancedMesh(new T.BoxGeometry(),new T.MeshLambertMaterial(),model.count);
  const mat=new T.Matrix4(),size=new T.Vector3();
  for(let i=0;i<model.count;i++){
   const j=i*3,p=model.positions;
   mat.copy(base).scale(size.fromArray(model.sizes,j)).setPosition(p[j]-this.origin[0],p[j+1]-this.origin[1],p[j+2]-this.origin[2]);
   mesh.setMatrixAt(i,mat);
   if(model.colors)mesh.setColorAt(i,color.setHex(model.colors[i]));
   if(centers){
    centers[j]=mat.elements[12];centers[j+1]=mat.elements[13];centers[j+2]=mat.elements[14];
    sum+=Math.max(size.x,size.y,size.z);
   }
  }
  mesh.computeBoundingBox();this.box.union(mesh.boundingBox);this.group.add(mesh);
  if(centers){
   this.cubes=mesh;this.typicalSize=sum/model.count;
   const g=new T.BufferGeometry();
   g.setAttribute('position',new T.BufferAttribute(centers,3));
   if(mesh.instanceColor)g.setAttribute('color',new T.BufferAttribute(mesh.instanceColor.array,3));
   this.dots=new T.Points(g,new T.PointsMaterial({size:2,sizeAttenuation:false,vertexColors:this.colored}));
   this.dots.visible=false;this.group.add(this.dots);
  }
 }
 overview(data:DmOverview){
  this.blockCount=data.total;
  const mesh=new T.InstancedMesh(new T.BoxGeometry(),new T.MeshLambertMaterial(),data.cells.length);
  const mat=new T.Matrix4();
  data.cells.forEach(({box:b},i)=>{
   const lo=new T.Vector3(b[0]-this.origin[0],b[2]-this.origin[1],b[4]-this.origin[2]);
   const hi=new T.Vector3(b[1]-this.origin[0],b[3]-this.origin[1],b[5]-this.origin[2]);
   this.box.expandByPoint(lo).expandByPoint(hi);
   mesh.setMatrixAt(i,mat.makeScale(hi.x-lo.x,hi.y-lo.y,hi.z-lo.z).setPosition(lo.add(hi).multiplyScalar(.5)));
  });
  this.group.add(mesh);
 }
 align(origin:number[]){this.group.position.set(this.origin[0]-origin[0],this.origin[1]-origin[1],this.origin[2]-origin[2]);}
 bounds(){return this.box.clone().translate(this.group.position);}
 style(color:string|undefined,opacity:number){
  for(const obj of this.group.children){
   const m=obj.material;m.color.set(color??(this.colored?'#ffffff':this.tint));m.opacity=opacity;m.transparent=opacity<1;m.depthWrite=!m.transparent;
  }
 }
 dispose(){this.pending?.abort();this.group.removeFromParent();this.release();}
 private release(){
  this.refund?.();this.refund=undefined;
  this.group.traverse((o:any)=>{if(o.parent===this.group)o.geometry?.dispose();o.material?.dispose();if(o.isInstancedMesh)o.dispose();});
  this.group.clear();this.dots=this.cubes=undefined;
 }
}
