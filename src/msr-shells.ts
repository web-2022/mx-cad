import {readMsrResource,type MsrRecord,type MsrCurve} from './msr-resource.ts';
import type {MsrMesh,MsrResult} from './msr';
import {checkSurfaceBudget} from './surface-integrity.ts';

// MineSight 2.02 stores independent shells in two parallel arrays. Each
// face refers to the point array at the same ordinal, with local indices.
export function readShells(bytes:Uint8Array,records:MsrRecord[]):MsrResult {
 const t=readMsrResource(bytes,records);
 type Node=typeof t.geometry;
 const fail=(message:string):never=>{throw Error('MSR de mallas múltiples — '+message);};
 const root=t.resource(1),version=t.dict(root).get('version');
 if(version?.type!==3||!t.strings.get(version.value)?.startsWith('2.02.00'))fail('versión sin verificar.');
 const cache=new Map<number,ReturnType<typeof t.dict>>();
 function fields(node:Node){
  if(!cache.has(node.id))cache.set(node.id,t.dict(node));
  return cache.get(node.id)!;
 }
 const visited=new Set<number>(),buffers=new Set<number>();
 function child(parent:Node,key:string,kind:number,schema?:number){
  const field=fields(parent).get(key);
  if(field?.type!==11||!field.value)throw Error('Referencia MSR inválida — '+key);
  const node=t.resource(field.value);
  if(node.parent!==parent.id||node.kind!==kind||(schema!==undefined&&node.schema!==schema)||visited.has(node.id))fail('referencia incorrecta — '+key);
  visited.add(node.id);
  return node;
 }
 function array(parent:Node,key:string){
  const list=child(parent,key,2,10);
  return t.packed(t.block(list.offset));
 }
 function buffer(offset:number){
  if(!offset||buffers.has(offset))fail('registro de geometría vacío o repetido.');
  buffers.add(offset);
  const b=t.block(offset);
  return new DataView(b.buffer,b.byteOffset,b.length);
 }
 // Text records have their own placement metadata, never mesh coordinates.
 let annotations=0;
 function checkText(parent:Node){
  const list=child(parent,'ntext',2,11);
  for(const id of t.packed(t.block(list.offset))){
   const note=t.resource(id);
   if(note.parent!==list.id||note.kind!==1||visited.has(id))fail('anotación sin pertenencia válida.');
   visited.add(id);
   const props=fields(note);
   if([...props.keys()].some(k=>!['text','plist','non transformed'].includes(k))||
      props.get('plist')?.type!==10||props.get('non transformed')?.type!==9)fail('anotación desconocida.');
   t.block(props.get('plist')!.value);
   child(note,'text',2,7);
   annotations++;
  }
 }
 for(const key of t.geo.keys()){
  if(['##3d','architecture','origin','dorigin','*Texture_Siro_Flag'].includes(key))continue;
  const plane=key.startsWith('##pln_eqn:')?key.slice(10).trim().split(/\s+/).map(Number):[];
  if(plane.length!==4||!plane.every(Number.isFinite)||Math.hypot(...plane.slice(0,3))===0)fail('geometría sin verificar — '+key);
  const node=child(t.geometry,key,1);
  for(const [name,prop] of fields(node)){
   if(name==='ntext')checkText(node);
   else if(name==='options'&&prop.type===7)t.block(prop.value);
   else if(name!=='*Texture_Siro_Flag')fail('geometría de plano sin verificar — '+name);
  }
 }
 const spatial=child(t.geometry,'##3d',1);
 const points=array(spatial,'shellpoints'),faces=array(spatial,'shellfaces');
 if(!points.length||points.length!==faces.length||points.length>10000)fail('listas de mallas incompatibles.');
 const meshes:MsrMesh[]=[],curves:MsrCurve[]=[],markers:Float64Array[]=[];
 let vertices=0,triangles=0;
 function coordinates(offset:number,minimum:number){
  const view=buffer(offset),count=view.byteLength/12;
  if(!Number.isInteger(count)||count<minimum)fail('lista de puntos incompleta.');
  vertices+=count;
  checkSurfaceBudget(vertices,triangles,bytes.length);
  const xyz=new Float64Array(count*3);
  for(let i=0;i<count;i++){
   const j=12*i;
   xyz[3*i]=t.origin[0]+view.getFloat32(j,true);
   xyz[3*i+1]=t.origin[1]+view.getFloat32(j+8,true);
   xyz[3*i+2]=t.origin[2]+view.getFloat32(j+4,true);
  }
  if(!xyz.every(Number.isFinite))fail('coordenada no válida.');
  return xyz;
 }
 for(let i=0;i<points.length;i++){
  const positions=coordinates(points[i],3),view=buffer(faces[i]),count=view.byteLength/16;
  if(!Number.isInteger(count)||!count)fail('lista de caras incompleta.');
  triangles+=count;
  checkSurfaceBudget(vertices,triangles,bytes.length);
  const indices=new Uint32Array(count*3);
  for(let j=0;j<count;j++){
   const at=16*j;
   if(view.getUint32(at,true)!==3)fail('cara no triangular.');
   const a=view.getUint32(at+4,true),b=view.getUint32(at+8,true),c=view.getUint32(at+12,true);
   if(Math.max(a,b,c)>=positions.length/3||a===b||a===c||b===c)fail('índice de cara inválido.');
   indices.set([a,b,c],3*j);
  }
  meshes.push({name:"Malla MSR "+(i+1),positions,indices,pointRecord:points[i],faceRecord:faces[i]});
 }
 function readList(group:Node,name:string,key:string){
  if(!['markers','polygon','polyline'].includes(name))fail('objeto sin verificar — '+name);
  for(const offset of array(group,name)){
   if(name==='markers'){markers.push(coordinates(offset,1));continue;}
   const closed=name==='polygon';
   curves.push({positions:coordinates(offset,closed?3:2),closed,name:'MSR_'+key,pointRecord:offset,resourceId:group.id});
  }
 }
 for(const key of fields(spatial).keys()){
  if(['shellpoints','shellfaces','*Texture_Siro_Flag'].includes(key))continue;
  if(['*Large_Surface_Point_List','*Large_Surface_Face_List'].includes(key)){
   if(child(spatial,key,2,1).offset!==0)fail('hay otra superficie sin procesar.');
   continue;
  }
  if(key==='ntext'){checkText(spatial);continue;}
  if(['markers','polygon','polyline'].includes(key)){readList(spatial,key,'3D');continue;}
  if(!/^\d+$/.test(key)&&key!=='Linker Strong Node')fail('campo espacial sin verificar — '+key);
  const group=child(spatial,key,1);
  for(const name of fields(group).keys()){
   if(name==='*HAttr'||name==='*Texture_Siro_Flag')continue;
   readList(group,name,key);
  }
 }
 return {meshes,curves,markers,origin:t.origin,records:records.length,warnings:[
  ...(annotations?[`Anotaciones de texto sin representar — ${annotations}. El archivo original conserva los textos.`]:[]),
  'MSR experimental · Mallas independientes, curvas y marcadores. Los estilos y atributos propietarios pueden variar.',
  'Unidades no declaradas. Se conservan las coordenadas originales sin escalar.'
 ]};
}
