import * as T from 'three';
export type OrbitRotation='upright'|'free';
/** Rotate camera AND its look-at target about a separate pivot. Changing the pivot
 * alone never aims/recenters the camera, so an off-centre hit stays under the cursor. */
export function rotateCameraAt(camera:any,target:any,pivot:any,dx:number,dy:number,height:number,rotation:OrbitRotation,vertical:any){
 if(!dx&&!dy)return;const speed=2*Math.PI/Math.max(height,1);camera.updateMatrixWorld();
 let delta:any;
 if(rotation==='upright'){
  const basis=new T.Quaternion().setFromUnitVectors(vertical,new T.Vector3(0,1,0)),offset=camera.position.clone().sub(target).applyQuaternion(basis),s=new T.Spherical().setFromVector3(offset);
  if(Math.sin(s.phi)<1e-5){const up=new T.Vector3(0,1,0).applyQuaternion(camera.quaternion).applyQuaternion(basis);s.theta=Math.atan2(-up.x,-up.z);}
  s.theta-=dx*speed;s.phi=Math.max(1e-5,Math.min(Math.PI-1e-5,s.phi-dy*speed));
  const direction=new T.Vector3().setFromSpherical(s).applyQuaternion(basis.invert());
  const next=new T.Quaternion().setFromRotationMatrix(new T.Matrix4().lookAt(direction,new T.Vector3(),vertical));delta=next.multiply(camera.quaternion.clone().invert());
 }else{
  const right=new T.Vector3(1,0,0).applyQuaternion(camera.quaternion),up=new T.Vector3(0,1,0).applyQuaternion(camera.quaternion);
  delta=new T.Quaternion().setFromAxisAngle(up,-dx*speed).multiply(new T.Quaternion().setFromAxisAngle(right,-dy*speed));
 }
 camera.position.sub(pivot).applyQuaternion(delta).add(pivot);target.sub(pivot).applyQuaternion(delta).add(pivot);
 if(rotation==='upright')camera.up.copy(vertical);else camera.up.applyQuaternion(delta).normalize();
 camera.lookAt(target);camera.updateMatrixWorld();
}
export interface OrbitPivotState {point:number[]|null;mode:'auto'|'fixed';source:'point'|'selection'|'visible';rotation:OrbitRotation}
export function validateOrbitPivot(s:any):s is OrbitPivotState{return !!s&&['auto','fixed'].includes(s.mode)&&['point','selection','visible'].includes(s.source)&&['upright','free'].includes(s.rotation)&&(s.point===null||Array.isArray(s.point)&&s.point.length===3&&s.point.every(Number.isFinite));}
/** Keep the same world-space pivot when a joint scene changes its precision origin. */
export function rebaseOrbitPivot(view:any,previous:number[],next:number[]){if(view.orbitPivot?.point)view.orbitPivot.point=view.orbitPivot.point.map((v:number,i:number)=>v+previous[i]-next[i]);}
