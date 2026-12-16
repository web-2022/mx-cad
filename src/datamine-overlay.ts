import * as T from 'three';
import type {Surface} from './dxf-surface';
import type {ProjectEntry} from './project-data';

export function dataminePair<E extends Pick<ProjectEntry,'file'>>(entries:E[]){
 if(entries.length!==2)return;
 const terrain=entries.find(e=>/\.(zip|dmwf)$/i.test(e.file.name));
 const blocks=entries.find(e=>/\.dm$/i.test(e.file.name));
 if(terrain&&blocks)return {terrain,blocks};
}

// Keep a fixed mesh origin and translate it when a new sector changes the block origin.
export class DatamineOverlay{
 readonly mesh;
 readonly id:string;
 private readonly origin:number[];
 constructor(entry:ProjectEntry,surface:Surface){
  this.id=entry.id;
  this.origin=surface.result.origin;
  const source=surface.result.meshes[0];
  if(!source||surface.result.meshes.length!==1||!surface.report.datamine)throw Error('Malla Datamine no compatible.');
  const xyz=new Float32Array(source.positions.length);
  for(let i=0;i<xyz.length;i++)xyz[i]=source.positions[i]-this.origin[i%3];
  const geometry=new T.BufferGeometry();
  geometry.setAttribute('position',new T.BufferAttribute(xyz,3));
  geometry.setIndex(new T.BufferAttribute(source.indices,1));
  geometry.computeBoundingBox();
  const material=new T.MeshPhongMaterial({flatShading:true,side:T.DoubleSide,shininess:0});
  material.forceSinglePass=true;
  this.mesh=new T.Mesh(geometry,material);
  this.mesh.visible=entry.visible;
  this.style(entry.color,entry.opacity);
 }
 align(origin:number[]){
  this.mesh.position.set(this.origin[0]-origin[0],this.origin[1]-origin[1],this.origin[2]-origin[2]);
 }
 bounds(){return this.mesh.geometry.boundingBox!.clone().translate(this.mesh.position);}
 style(color:string|undefined,opacity:number){
  const m=this.mesh.material;
  m.color.set(color??'#779bc2');
  m.opacity=opacity;
  m.transparent=opacity<1;
  m.depthWrite=opacity===1;
  m.needsUpdate=true;
 }
 dispose(){
  this.mesh.removeFromParent();
  for(const child of this.mesh.children)(child as any).material?.dispose();
  this.mesh.geometry.dispose();
  this.mesh.material.dispose();
 }
}
