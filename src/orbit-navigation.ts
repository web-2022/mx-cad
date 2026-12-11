import * as T from 'three';
import {rotateCameraAt,validateOrbitPivot,type OrbitPivotState,type OrbitRotation} from './orbit-camera.ts';
interface Options {canvas:HTMLCanvasElement;camera:any;controls:any;vertical:any;pick(x:number,y:number):any;center():any;selection():any;hasSelection():boolean;draw():void;start?():void;end?():void}
export class OrbitNavigation {
 private point?:any;private mode:'auto'|'fixed'='auto';private source:OrbitPivotState['source']='visible';private rotation:OrbitRotation='upright';private picking=false;private action='orbit';private shown=true;
 private marker=document.createElement('span');private abort=new AbortController();private frame=0;
 private drag?:{id:number;x:number;y:number;lastX:number;lastY:number;nextX:number;nextY:number;moved:boolean;candidate:any;before:any};
 constructor(private o:Options){
  this.marker.className='orbit-pivot';this.marker.hidden=true;this.marker.setAttribute('role','img');this.marker.setAttribute('aria-label','Centro de giro');o.canvas.parentElement!.append(this.marker);
  // Rotation is handled here; OrbitControls retains pan, touch navigation and wheel zoom.
  o.controls.enableRotate=false;o.controls.zoomToCursor=true;o.controls.enableDamping=false;
  const signal=this.abort.signal;
  o.canvas.addEventListener('pointerdown',e=>this.down(e),{capture:true,signal});
  o.canvas.addEventListener('pointermove',e=>this.move(e),{capture:true,signal});
  o.canvas.addEventListener('pointerup',e=>this.up(e),{capture:true,signal});
  o.canvas.addEventListener('pointercancel',()=>this.cancel(),{capture:true,signal});
  o.canvas.addEventListener('lostpointercapture',()=>{if(this.drag)this.cancel();},{signal});
  window.addEventListener('blur',()=>this.cancel(),{signal});
 }
 private changed(){document.getElementById('viewport')?.dispatchEvent(new CustomEvent('mx:orbitstate'));this.o.draw();}
 status(){return {mode:this.mode,source:this.source,rotation:this.rotation,picking:this.picking,hasSelection:this.o.hasSelection(),point:this.point?.toArray()??null};}
 snapshot():OrbitPivotState{return {point:this.point?.toArray()??null,mode:this.mode,source:this.source,rotation:this.rotation};}
 restore(s:any){if(s===undefined){this.point=undefined;this.mode='auto';this.source='visible';this.rotation='upright';}else{if(!validateOrbitPivot(s))throw Error('Centro de órbita no válido.');this.point=s.point?new T.Vector3(...s.point):undefined;this.mode=s.mode;this.source=s.source;this.rotation=s.rotation;}this.picking=false;this.changed();}
 setMode(mode:string){this.cancel();this.action=mode;this.o.controls.enableRotate=false;this.shown=mode==='orbit';if(mode==='orbit'&&!this.point)this.point=this.o.center()?.clone();if(mode!=='orbit')this.picking=false;this.changed();}
 automatic(){this.mode='auto';this.picking=false;this.shown=true;this.changed();}
 beginPick(){this.picking=true;this.shown=true;this.changed();}
 selection(){const p=this.o.selection();if(!p)return false;this.point=p.clone();this.mode='fixed';this.source='selection';this.picking=false;this.shown=true;this.changed();return true;}
 reset(){const p=this.o.center();this.point=p?.clone();this.mode='auto';this.source='visible';this.picking=false;this.shown=true;this.changed();}
 framed(){if(this.mode==='auto'){this.point=undefined;this.source='visible';}this.picking=false;this.o.draw();}
 setVertical(axis:any){this.o.vertical.copy(axis).normalize();}
 setRotation(mode:OrbitRotation){this.rotation=mode;this.changed();}
 private down(e:PointerEvent){
  if(e.pointerType==='touch'){this.o.controls.enableRotate=this.action==='orbit';return;}
  if(e.button!==0||this.action!=='orbit'&&!this.picking||this.drag||!this.o.controls.enabled)return;
  e.preventDefault();e.stopImmediatePropagation();this.shown=true;
  const camera=this.o.camera;this.drag={id:e.pointerId,x:e.clientX,y:e.clientY,lastX:e.clientX,lastY:e.clientY,nextX:e.clientX,nextY:e.clientY,moved:false,candidate:this.picking||this.mode==='auto'?this.o.pick(e.clientX,e.clientY):undefined,before:{position:camera.position.clone(),up:camera.up.clone(),target:this.o.controls.target.clone(),pivot:this.snapshot()}};
  this.o.canvas.setPointerCapture(e.pointerId);
 }
 private move(e:PointerEvent){const d=this.drag;if(!d||e.pointerId!==d.id)return;e.preventDefault();e.stopImmediatePropagation();if(this.picking)return;
  d.nextX=e.clientX;d.nextY=e.clientY;if(!d.moved&&Math.hypot(e.clientX-d.x,e.clientY-d.y)<4)return;
  if(!d.moved){d.moved=true;if(this.mode==='auto'&&d.candidate){this.point=d.candidate.clone();this.source='point';}if(!this.point){this.point=this.o.center()?.clone();this.source='visible';}this.o.start?.();this.changed();}
  if(!this.frame)this.frame=requestAnimationFrame(()=>{this.frame=0;this.rotate();});
 }
 private rotate(){const d=this.drag;if(!d?.moved||!this.point)return;rotateCameraAt(this.o.camera,this.o.controls.target,this.point,d.nextX-d.lastX,d.nextY-d.lastY,this.o.canvas.clientHeight,this.rotation,this.o.vertical);d.lastX=d.nextX;d.lastY=d.nextY;this.o.controls.update();this.o.draw();}
 private up(e:PointerEvent){if(e.pointerType==='touch'){this.o.controls.enableRotate=false;return;}const d=this.drag;if(!d||d.id!==e.pointerId)return;e.preventDefault();e.stopImmediatePropagation();if(this.frame){cancelAnimationFrame(this.frame);this.frame=0;}this.rotate();
  if(this.picking){if(d.candidate&&Math.hypot(e.clientX-d.x,e.clientY-d.y)<4){this.point=d.candidate.clone();this.source='point';this.mode='fixed';this.picking=false;}else this.marker.dataset.miss='true';}
  this.drag=undefined;if(this.o.canvas.hasPointerCapture(e.pointerId))this.o.canvas.releasePointerCapture(e.pointerId);if(d.moved)this.o.end?.();this.changed();
 }
 private cancel(){const d=this.drag;if(!d)return;cancelAnimationFrame(this.frame);this.frame=0;this.drag=undefined;if(d.moved){this.o.camera.position.copy(d.before.position);this.o.camera.up.copy(d.before.up);this.o.controls.target.copy(d.before.target);const s=d.before.pivot;this.point=s.point?new T.Vector3(...s.point):undefined;this.mode=s.mode;this.source=s.source;this.o.controls.update();this.o.end?.();}if(this.o.canvas.hasPointerCapture(d.id))this.o.canvas.releasePointerCapture(d.id);this.o.draw();}
 escape(){this.cancel();this.picking=false;this.shown=false;this.marker.hidden=true;this.changed();}
 draw(){
  if(!this.shown||!this.point||!this.o.canvas.clientWidth){this.marker.hidden=true;return;}
  const p=this.point.clone().project(this.o.camera),r=this.o.canvas.getBoundingClientRect(),host=this.o.canvas.parentElement!.getBoundingClientRect();this.marker.hidden=!Number.isFinite(p.x)||p.z< -1||p.z>1||Math.abs(p.x)>1||Math.abs(p.y)>1;
  this.marker.style.left=r.left-host.left+(p.x+1)*r.width/2+'px';this.marker.style.top=r.top-host.top+(1-p.y)*r.height/2+'px';this.marker.dataset.source=this.source;this.marker.title='Centro de giro · '+({point:'punto de la geometría',selection:'selección',visible:'geometría visible'}[this.source]);
 }
 dispose(){this.cancel();this.abort.abort();this.marker.remove();}
}
