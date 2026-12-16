import * as T from 'three';
import type {Visual} from './file-properties';
export function meshLook(mesh:any,v:Visual){
 const m=mesh.material;
 if(v.mode)m.wireframe=v.mode==='wire';
 if(v.shine!==undefined){
  const amount=v.shine/100;
  if(m.isMeshPhongMaterial){m.shininess=5+100*amount;m.specular.setScalar(.04+.8*amount);}
  else{m.roughness=.95-.86*amount;m.metalness=.32*amount;}
 }
 if(v.alpha!==undefined){
  m.opacity=1-v.alpha/100;m.transparent=m.opacity<1;m.depthWrite=!m.transparent;
 }
 const edges=v.mode==='edges';
 m.polygonOffset=edges;m.polygonOffsetFactor=1;m.polygonOffsetUnits=1;
 let outline=mesh.children.find((o:any)=>o.name==='mx-triangulation');
 if(edges&&!outline){
  outline=new T.Mesh(mesh.geometry,new T.MeshBasicMaterial({color:0x162b43,wireframe:true,side:T.DoubleSide}));
  outline.name='mx-triangulation';outline.raycast=()=>{};mesh.add(outline);
 }
 if(outline){outline.visible=edges;outline.material.opacity=m.opacity;outline.material.transparent=m.transparent;outline.material.depthWrite=m.depthWrite;}
}
