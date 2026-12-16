import {LineSegments2} from 'three/addons/lines/LineSegments2.js';
import {LineSegmentsGeometry} from 'three/addons/lines/LineSegmentsGeometry.js';
import {LineMaterial} from 'three/addons/lines/LineMaterial.js';
import {meshLook} from './mesh-look';
import type {Visual} from './file-properties';
import * as T from 'three';
import {BlockIndex,type Box} from './block-index';
import {TriangleIndex,type Triangle} from './cad-surfaces';
import {column,compileFilter,colorizer,defaultLegend,inverse,readConfig,record,type Blocks} from './block-data';
import {prepareCadOverlay} from './mixed-cad';
import type {MixedInput,SceneSetting} from './mixed-types';
type Layer={id:string;name:string;group:any;materials:any[];setting:SceneSetting;bounds:any;active:boolean;count:number;legend?:any;alphaFactor?:number;instances?:{mesh:any;colors:Float32Array};cad?:Map<string,any>;};
export class MixedLayers {
 readonly panel=document.createElement('section');private root=new T.Group();private layers:Layer[]=[];private resources:any[]=[];private triangleIndex=new TriangleIndex([]);private triangleOwners:{file:number;group:any}[]=[];private extra:{layer:Layer;model:Blocks;index:BlockIndex;clips:any}[]=[];
 readonly metrics={cadSegments:0,cadTriangles:0,extraBlocks:0,geometryBuilds:1};
 constructor(private scene:any,private origin:number[],input:MixedInput,activeMesh:any,private changed:()=>void,private activeStyle:(s:SceneSetting)=>void,onActive:(id:string)=>void,warnings:string[]){
  this.panel.className='mixed-layers';const title=document.createElement('h2');title.textContent='Archivos en la misma escena';this.panel.append(title);
  const note=document.createElement('p');note.textContent='Coordenadas originales · origen visual común · sin alineación automática. Los filtros y cortes del panel se aplican al modelo de bloques activo.';this.panel.append(note);
  const label=document.createElement('label');label.textContent='Editar filtros y leyenda de ';const select=document.createElement('select');select.setAttribute('aria-label','Modelo de bloques activo');for(const b of input.blocks)select.add(new Option(b.name,b.id));select.value=input.active;select.onchange=()=>onActive(select.value);label.append(select);this.panel.append(label);
  const triangles:Triangle[]=[];
  for(const source of input.cad){const data=prepareCadOverlay(source.doc,true),group=new T.Group(),materials:any[]=[],bounds=new T.Box3();const position=(values:number[])=>{const local=new Float32Array(values.length);for(let i=0;i<values.length;i++){local[i]=values[i]-origin[i%3];}return local;};const colors=(values:number[])=>{const out=new Float32Array(values.length*3),c=new T.Color();values.forEach((n,i)=>{c.setHex(n);out.set([c.r,c.g,c.b],i*3);});return out;};
   const geometry=(values:number[],rgb:number[])=>{const g=new T.BufferGeometry();g.setAttribute('position',new T.BufferAttribute(position(values),3));g.setAttribute('color',new T.BufferAttribute(colors(rgb),3));g.computeBoundingBox();bounds.union(g.boundingBox!);this.resources.push(g);return g;};
   const cad=new Map<string,any>();const owner=this.layers.length;const layerData=new Map<string,{lines:number[];lineColors:number[];faces:number[];faceColors:number[]}>();
   const bucket=(name:string)=>{let item=layerData.get(name);if(!item){item={lines:[],lineColors:[],faces:[],faceColors:[]};layerData.set(name,item);}return item;};
   for(let i=0;i<data.lines.length;i+=6){const item=bucket(data.lineLayers[i/3]??'0');for(let j=0;j<6;j++)item.lines.push(data.lines[i+j]);item.lineColors.push(data.lineColors[i/3],data.lineColors[i/3+1]);}
   for(let i=0;i<data.faces.length;i+=9){const item=bucket(data.faceLayers[i/3]??'0');for(let j=0;j<9;j++)item.faces.push(data.faces[i+j]);for(let j=0;j<3;j++)item.faceColors.push(data.faceColors[i/3+j]);}
   for(const[name,item]of layerData){const child=new T.Group(),flags=source.doc.layers[name];child.visible=flags?.isVisible!==false&&!flags?.isFrozen;group.add(child);cad.set(name,child);
    if(item.lines.length){const m=new T.LineBasicMaterial({vertexColors:true}),object=new T.LineSegments(geometry(item.lines,item.lineColors),m);materials.push(m);child.add(object);object.raycast=()=>{};this.metrics.cadSegments+=item.lines.length/6;}
    if(item.faces.length){const g=geometry(item.faces,item.faceColors);g.computeVertexNormals();const m=new T.MeshPhongMaterial({vertexColors:true,side:T.DoubleSide,shininess:5});materials.push(m);child.add(new T.Mesh(g,m));const triangleOwner=this.triangleOwners.length;this.triangleOwners.push({file:owner,group:child});for(let i=0;i<item.faces.length;i+=9){const p=(n:number)=>({x:item.faces[n]-origin[0],y:item.faces[n+1]-origin[1],z:item.faces[n+2]-origin[2]});triangles.push({a:p(i),b:p(i+3),c:p(i+6),owner:triangleOwner});}this.metrics.cadTriangles+=item.faces.length/9;}
   }
   const layer:Layer={id:source.id,name:source.name,group,materials,cad,setting:{visible:true,opacity:source.opacity,color:source.color??null},bounds,active:false,count:data.lines.length/6+data.faces.length/9};this.layers.push(layer);this.root.add(group);this.resources.push(...materials);this.row(layer,`${data.lines.length/6} segmentos · ${data.faces.length/9} caras`);for(const warning of data.warnings)warnings.push(source.name+': '+warning);
  }
  const boxGeometry=new T.BoxGeometry(1,1,1);this.resources.push(boxGeometry);
  for(const source of input.blocks){if(source.id===input.active){const layer:Layer={id:source.id,name:source.name,group:activeMesh,materials:[],setting:{visible:true,opacity:source.opacity,color:source.color??null},bounds:new T.Box3(),active:true,count:source.model.count};this.layers.push(layer);this.row(layer,`${source.model.count} bloques · filtros editables abajo`);continue;}
   const model={...source.model,columns:source.model.columns.map(c=>({...c}))},s=source.state?.block,c=s?.config?readConfig(model,s.config):{legends:[defaultLegend(model)],filter:{join:'AND' as const,children:[]},fieldTypes:undefined};if(c.fieldTypes)for(const[name,numeric]of Object.entries(c.fieldTypes))column(model,name).numeric=numeric;
   const legend=c.legends[Math.max(0,Math.min(c.legends.length-1,s?.active??0))],fn=colorizer(model,legend),predicate=compileFilter(model,c.filter),hidden=new Set(s?.hidden??[]),rows:number[]=[],spatial=s?.spatial??{},clips=s?.clips??{};
   for(let i=0;i<model.count;i++)if(predicate(i)&&!hidden.has(i)&&(s?.isolate==null||s.isolate===i)&&!Object.entries<any>(spatial).some(([k,r])=>{const value=model.positions[i*3+'xyz'.indexOf(k)];return value<r[0]||value>r[1];}))rows.push(i);
   const material=new T.MeshLambertMaterial({wireframe:!!s?.wire,side:T.DoubleSide}),mesh=new T.InstancedMesh(boxGeometry,material,rows.length),bounds=new T.Box3(),boxes:Box[]=[],basis=new T.Matrix4().set(model.basis[0],model.basis[3],model.basis[6],0,model.basis[1],model.basis[4],model.basis[7],0,model.basis[2],model.basis[5],model.basis[8],0,0,0,0,1),color=new T.Color();mesh.frustumCulled=false;mesh.raycast=()=>{};
   rows.forEach((row,i)=>{const matrix=basis.clone().scale(new T.Vector3(model.sizes[row*3],model.sizes[row*3+1],model.sizes[row*3+2]));matrix.setPosition(model.positions[row*3]-origin[0],model.positions[row*3+1]-origin[1],model.positions[row*3+2]-origin[2]);mesh.setMatrixAt(i,matrix);mesh.setColorAt(i,color.set(fn(row)));bounds.union(new T.Box3(new T.Vector3(-.5,-.5,-.5),new T.Vector3(.5,.5,.5)).applyMatrix4(matrix));const center=inverse([0,1,2].map(a=>model.positions[row*3+a]-origin[a]),model.basis);boxes.push({row,min:center.map((v,a)=>v-model.sizes[row*3+a]/2),max:center.map((v,a)=>v+model.sizes[row*3+a]/2)});});
   const planes:any[]=[];for(const[k,r]of Object.entries<any>(clips)){const a='xyz'.indexOf(k),n=[0,0,0];n[a]=1;planes.push(new T.Plane(new T.Vector3(...n),origin[a]-r[0]));n[a]=-1;planes.push(new T.Plane(new T.Vector3(...n),r[1]-origin[a]));}material.clippingPlanes=planes;
   const group=new T.Group();group.add(mesh);this.root.add(group);const layer:Layer={id:source.id,name:source.name,group,materials:[material],setting:{visible:true,opacity:source.opacity,color:source.color??null},bounds,active:false,count:rows.length,legend,alphaFactor:legend.opacity,instances:{mesh,colors:mesh.instanceColor?new Float32Array(mesh.instanceColor.array):new Float32Array()}};this.layers.push(layer);this.extra.push({layer,model,index:new BlockIndex(boxes),clips});this.resources.push(material,mesh);this.metrics.extraBlocks+=rows.length;this.row(layer,`${rows.length}/${model.count} bloques · leyenda: ${legend.name}`);
   const legendInfo=document.createElement('details'),summary=document.createElement('summary');summary.textContent='Leyenda de '+source.name;legendInfo.append(summary);const text=document.createElement('p');text.textContent=legend.name+' · '+legend.field+' '+legend.units;legendInfo.append(text);if(legend.mode==='continuous'){const gradient=document.createElement('div');gradient.style.cssText=`height:12px;background:linear-gradient(to right,${legend.low},${legend.high})`;legendInfo.append(gradient);const range=document.createElement('small');range.textContent=legend.min+' a '+legend.max;legendInfo.append(range);}else for(const e of legend.entries.slice(0,100)){const p=document.createElement('p'),swatch=document.createElement('span');swatch.style.cssText='display:inline-block;width:12px;height:12px;margin-right:6px;background:'+e.color;p.append(swatch,document.createTextNode(e.label));legendInfo.append(p);}this.panel.append(legendInfo);
  }
  this.triangleIndex=new TriangleIndex(triangles);this.scene.add(this.root);for(const layer of this.layers)this.apply(layer);const info=document.createElement('details'),summary=document.createElement('summary');summary.textContent='Compatibilidad y unidades de la escena';info.append(summary);for(const warning of [...new Set(warnings)]){const p=document.createElement('p');p.textContent=warning;info.append(p);}this.panel.append(info);
 }
 private looks=new Map<string,string>();
 fileLook(id:string,v:Visual){
  const layer=this.layers.find(l=>l.id===id&&l.cad),key=JSON.stringify(v);
  if(!layer||this.looks.get(id)===key)return;
  this.looks.set(id,key);
  for(const child of layer.cad!.values())for(const object of [...child.children]){
   if(object.isMesh&&!object.isLineSegments2){
    meshLook(object,v);
    for(const edge of object.children)if(!this.resources.includes(edge.material))this.resources.push(edge.material);
   }
   if(!object.isLineSegments||object.isLineSegments2||v.width===undefined)continue;
   let wide=object.userData.wide;
   if(!wide&&v.width>1){
    const g=new LineSegmentsGeometry(),a=object.geometry.attributes;
    g.setPositions(a.position.array);g.setColors(a.color.array);
    const m=new LineMaterial({vertexColors:true});
    wide=new LineSegments2(g,m);object.userData.wide=wide;
    child.add(wide);layer.materials.push(m);this.resources.push(g,m);
    m.color.copy(object.material.color);m.vertexColors=object.material.vertexColors;
    m.opacity=object.material.opacity;m.transparent=object.material.transparent;
   }
   object.visible=v.width<=1;
   if(wide){wide.visible=!object.visible;wide.material.linewidth=v.width;}
  }
  this.changed();
 }
 private apply(layer:Layer){layer.group.visible=layer.setting.visible;if(layer.active)this.activeStyle(layer.setting);else {if(layer.instances&&layer.instances.mesh.instanceColor){const attribute=layer.instances.mesh.instanceColor;if(layer.setting.color){const c=new T.Color(layer.setting.color);for(let i=0;i<attribute.count;i++)attribute.setXYZ(i,c.r,c.g,c.b);}else attribute.array.set(layer.instances.colors);attribute.needsUpdate=true;}for(const m of layer.materials){m.vertexColors=layer.instances?false:!layer.setting.color;m.color.set(layer.instances?'#ffffff':layer.setting.color??'#ffffff');m.opacity=layer.setting.opacity*(layer.alphaFactor??1);m.transparent=m.opacity<1;m.depthWrite=m.opacity>=1;m.needsUpdate=true;}}this.changed();}
 private row(layer:Layer,description:string){const row=document.createElement('fieldset'),label=document.createElement('label'),visible=document.createElement('input');visible.type='checkbox';visible.checked=layer.setting.visible;visible.setAttribute('aria-label','Mostrar en escena '+layer.name);visible.onchange=()=>{layer.setting.visible=visible.checked;this.apply(layer);};label.append(visible,document.createTextNode(layer.name));const info=document.createElement('small');info.textContent=description;info.style.display='block';row.append(label,info);const opacity=document.createElement('input');opacity.type='range';opacity.min='0';opacity.max='1';opacity.step='.05';opacity.value=String(layer.setting.opacity);opacity.setAttribute('aria-label','Opacidad en escena '+layer.name);opacity.oninput=()=>{layer.setting.opacity=Number(opacity.value);this.apply(layer);};const color=document.createElement('input');color.type='color';color.value=layer.setting.color??'#ffffff';color.setAttribute('aria-label','Color en escena '+layer.name);const uniform=document.createElement('input');uniform.type='checkbox';uniform.checked=!!layer.setting.color;const tint=document.createElement('label');tint.append(uniform,document.createTextNode('Color uniforme'));uniform.onchange=()=>{layer.setting.color=uniform.checked?color.value:null;this.apply(layer);};color.onchange=()=>{uniform.checked=true;layer.setting.color=color.value;this.apply(layer);};row.append(opacity,tint,color);row.dataset.sceneId=layer.id;this.panel.append(row);}
 isCadLayerVisible(id:string,name:string){
  const layer=this.layers.find(item=>item.id===id);
  return !!layer?.setting.visible&&layer.setting.opacity>0&&layer.cad?.get(name)?.visible!==false;
 }
 setCadLayer(id:string,name:string,visible:boolean){const child=this.layers.find(l=>l.id===id)?.cad?.get(name);if(child){child.visible=visible;this.changed();}}
 fileBounds(id:string){const layer=this.layers.find(l=>l.id===id);return layer?.bounds.clone();}
 settings(){return Object.fromEntries(this.layers.map(l=>[l.id,{...l.setting}]));}
 restore(settings:Record<string,SceneSetting>){for(const layer of this.layers){const s=settings?.[layer.id];if(!s)continue;if(typeof s.visible!=='boolean'||!Number.isFinite(s.opacity)||s.opacity<0||s.opacity>1||s.color!==null&&!/^#[0-9a-f]{6}$/i.test(s.color))throw Error('Aspecto de escena no válido.');layer.setting={...s};const row=this.panel.querySelector(`[data-scene-id="${CSS.escape(layer.id)}"]`)!;const checks=row.querySelectorAll<HTMLInputElement>('input[type=checkbox]');checks[0].checked=s.visible;checks[1].checked=!!s.color;(row.querySelector('input[type=range]') as HTMLInputElement).value=String(s.opacity);(row.querySelector('input[type=color]') as HTMLInputElement).value=s.color??'#ffffff';this.apply(layer);}}
 bounds(){const box=new T.Box3();for(const layer of this.layers)if(!layer.active&&layer.group.visible)box.union(layer.bounds);return box;}
 pick(origin:any,direction:any){let result:any=this.triangleIndex.hit(origin,direction,i=>{const owner=this.triangleOwners[i];return owner?.group.visible&&this.layers[owner.file]?.group.visible;});if(result)result={...result,fileID:this.layers[this.triangleOwners[result.owner].file].id,name:this.layers[this.triangleOwners[result.owner].file].name};const o=origin.toArray(),d=direction.toArray();for(const extra of this.extra){if(!extra.layer.group.visible)continue;let near=0,far=result?.distance??Infinity;for(const[k,r]of Object.entries<any>(extra.clips)){const a='xyz'.indexOf(k),lo=r[0]-this.origin[a],hi=r[1]-this.origin[a];if(Math.abs(d[a])<1e-15){if(o[a]<lo||o[a]>hi){far=-1;break;}}else{let x=(lo-o[a])/d[a],y=(hi-o[a])/d[a];if(x>y)[x,y]=[y,x];near=Math.max(near,x);far=Math.min(far,y);}}if(near>far)continue;const hit=extra.index.hit(inverse(o,extra.model.basis),inverse(d,extra.model.basis),()=>true,near,far);if(hit&&hit.distance<(result?.distance??Infinity)){const p=origin.clone().addScaledVector(direction,hit.distance);result={...hit,point:{x:p.x,y:p.y,z:p.z},fileID:extra.layer.id,name:extra.layer.name,attributes:record(extra.model,hit.row)};}}return result;}
 dispose(){this.scene.remove(this.root);for(const item of this.resources)item.dispose?.();this.panel.remove();this.layers=[];this.extra=[];}
}
