import * as T from 'three';
import type {ProjectEntry} from './project-data';
import type {readDmGeometry} from './datamine-sectors';
import type {DmOverview} from './datamine-sectors';
import type {MsrResult} from './msr';
import type {CadOverlay} from './mixed-cad';

// Keep the original coordinates in doubles. GPU coordinates stay local to each file.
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
 async dm(signal:AbortSignal){
  const model=await new Promise<Awaited<ReturnType<typeof readDmGeometry>>>((resolve,reject)=>{
   const worker=new Worker(new URL('./dm-geometry.worker.ts',import.meta.url),{type:'module'});
   const stop=()=>{worker.terminate();signal.removeEventListener('abort',abort);};
   const abort=()=>{stop();reject(new DOMException('Cancelado','AbortError'));};
   if(signal.aborted)return abort();
   signal.addEventListener('abort',abort,{once:true});
   worker.onerror=()=>{stop();reject(Error('No se pudo leer la geometría DM.'));};
   worker.onmessage=({data})=>{stop();if(data.error)reject(Error(data.error));else resolve(data.model);};
   worker.postMessage(this.entry.file);
  });
  this.blocks(model);
 }
 blocks(model:{positions:Float64Array;sizes:Float64Array;count:number;basis:ArrayLike<number>}){
  this.blockCount=model.count;
  const b=model.basis,base=new T.Matrix4().set(b[0],b[3],b[6],0,b[1],b[4],b[7],0,b[2],b[5],b[8],0,0,0,0,1);
  const mesh=new T.InstancedMesh(new T.BoxGeometry(),new T.MeshLambertMaterial(),model.count);
  const mat=new T.Matrix4(),size=new T.Vector3();
  for(let i=0;i<model.count;i++){
   const j=i*3,p=model.positions;
   mat.copy(base).scale(size.fromArray(model.sizes,j)).setPosition(p[j]-this.origin[0],p[j+1]-this.origin[1],p[j+2]-this.origin[2]);
   mesh.setMatrixAt(i,mat);
  }
  mesh.computeBoundingBox();this.box.union(mesh.boundingBox);this.group.add(mesh);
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
   const m=obj.material;m.color.set(color??this.tint);m.opacity=opacity;m.transparent=opacity<1;m.depthWrite=!m.transparent;
  }
 }
 dispose(){
  this.group.removeFromParent();
  this.group.traverse((o:any)=>{if(o.parent===this.group)o.geometry?.dispose();o.material?.dispose();if(o.isInstancedMesh)o.dispose();});
 }
}
