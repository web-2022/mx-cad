import {readShells} from './msr-shells.ts';
import {checkSurfaceBudget} from './surface-integrity.ts';
import {readMsrSurfaces} from './msr-surfaces.ts';
import {readMsrCurves,type MsrCurve} from './msr-resource.ts';
/** Experimental native MineSight resource profile. Geometry is never inferred from lines.
 * The record framing, little-endian mesh buffers and Y-up coordinate layout were
 * checked against independent binary samples. Original resources remain in projects.
 */
export interface MsrMesh {positions:Float64Array;indices:Uint32Array;pointRecord:number;faceRecord:number;color?:string;name?:string;pointFragments?:number;faceFragments?:number}
export interface MsrResult {markers?:Float64Array[];meshes:MsrMesh[];curves:MsrCurve[];origin:number[];records:number;warnings:string[]}
interface RecordBlock {offset:number;type:number;data:number;end:number;allocated:boolean}
export function readMsr(bytes:Uint8Array):MsrResult{
 const signature=[0x11,0x15,0xd0,0x0b,0xed,0,0];
 if(bytes.length<22||![4,0x14,0x64].includes(bytes[7])||!signature.every((v,i)=>bytes[i]===v))throw Error('No es un recurso MSR del perfil binario compatible.');
 if(bytes.length>128*1024*1024)throw Error('El lector MSR admite hasta 128 MiB por archivo.');
 const records:RecordBlock[]=[],view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
 for(let at=0;at<bytes.length;){
  const offset=at,type=bytes[at++],width=type&15,kind=type>>4;
  // An empty free slot is encoded as a single zero byte. Group consecutive
  // slots without interpreting stale/free bytes as geometry or allocating a node per byte.
  if(type===0){while(at<bytes.length&&bytes[at]===0)at++;records.push({offset,type,data:offset,end:at,allocated:false});if(records.length>1000000)throw Error('Demasiados registros MSR.');continue;}
  if(width<1||width>4||kind>1||at+width>bytes.length)throw Error(`Registro MSR no compatible en la posición ${offset}.`);
  let size=0;for(let j=0;j<width;j++)size=size*256+bytes[at++];
  const end=offset+1+size;
  if(size<width)throw Error('Longitud de registro MSR inválida.');
  // Resources omit the zero-filled tail of the last free allocation page.
  if(end>bytes.length){if(kind===0&&end%1024===0&&end-bytes.length<1024)break;throw Error('El recurso MSR está truncado.');}
  records.push({offset,type,data:at,end,allocated:kind===1});
  if(records.length>1000000)throw Error('Demasiados registros MSR.');at=end;
 }
 const active=records.filter(r=>r.allocated),header=records.find(r=>r.offset===0)!,directory=(bytes[header.data+10]&15)!==0;
 const hasWord=(word:string)=>{const pattern=new TextEncoder().encode(word);return active.some(r=>{outer:for(let i=r.data;i+pattern.length<=r.end;i++){for(let j=0;j<pattern.length;j++)if(bytes[i+j]!==pattern[j])continue outer;return true;}return false;});};
 if(!directory&&!active.some(r=>r.end-r.data===4&&[0x02,0x54,0x89,0x67].every((v,i)=>bytes[r.data+i]===v)))throw Error('La arquitectura binaria de este MSR no está verificada por el lector experimental.');
 // 0x04 can also contain shell arrays. Their point key may be prefix-compressed.
 if(directory&&(bytes[7]===0x64||(bytes[7]===4&&hasWord('shellfaces'))))return readShells(bytes,records);
 if(bytes[7]!==4&&!(directory&&bytes[7]===0x14&&(hasWord('polyline')||hasWord('polygon'))))throw Error('Directorio MSR no compatible.');
 if(hasWord('polygon')||hasWord('polyline')){let parsed:ReturnType<typeof readMsrCurves>;try{parsed=readMsrCurves(bytes,records);}catch(error){throw Error('MSR de polígonos o polilíneas no compatible: '+(error instanceof Error?error.message:String(error)));}return {...parsed,meshes:[],records:records.length,warnings:['MSR experimental: curvas abiertas y polígonos con directorio de recursos verificado. No implica compatibilidad general con MinePlan/MineSight.','Unidades MSR no declaradas: las coordenadas se conservan sin escalar. Asigna las unidades en General → Unidades y medición.','Se conservan puntos, cierres y etiquetas de plano. Colores, materiales, atributos propietarios y estilos no se recuperan. El original se conserva en el proyecto.','Guardar como DXF exporta la geometría compatible y sus ediciones; no escribe MSR ni preserva sus datos propietarios.']};}
 if(!hasWord('dorigin'))throw Error('El recurso no declara el origen de precisión compatible.');
 if(!hasWord('Point_List')||!hasWord('Face_List'))throw Error('MSR válido, pero sin una declaración de malla triangular compatible. Los puntos, líneas y otros objetos aún no se leen.');
 if(directory){const parsed=readMsrSurfaces(bytes,records);return {meshes:[parsed.mesh],curves:[],origin:parsed.origin,records:records.length,warnings:['MSR experimental: superficie triangular con listas y fragmentos referenciados por el directorio nativo.','Unidades no declaradas: se conservan las coordenadas originales sin escalar.','Se recupera el color uniforme de cara cuando está declarado en el perfil verificado. Materiales, texturas, colores por cara y otros atributos propietarios pueden no recuperarse.','El original MSR se conserva en el proyecto. La exportación DXF contiene únicamente geometría y propiedades compatibles.']};}
 const origins=active.filter(r=>r.end-r.data===24);
 if(origins.length!==1)throw Error('El perfil MSR actual requiere un único origen explícito; este archivo es ambiguo o no compatible.');
 const origin=Array.from({length:3},(_,i)=>view.getFloat64(origins[0].data+i*8,true));
 if(!origin.every(Number.isFinite))throw Error('Origen MSR inválido.');
 const meshes:MsrMesh[]=[];let totalPoints=0,totalFaces=0;
 for(let i=0;i<active.length-1;i++){
  const vertices=active[i],faces=active[i+1],length=vertices.end-vertices.data,faceBytes=faces.end-faces.data;
  if(vertices===origins[0]||length<36||length%12||faceBytes<16)continue;
  const corners=view.getUint32(faces.data,true);if(corners<3||corners>64)continue;
  if(corners!==3)throw Error('El MSR contiene caras no triangulares; este perfil no está soportado.');
  if(faceBytes%16)throw Error('Lista de caras MSR no compatible o incompleta.');
  const count=length/12,faceCount=faceBytes/16;
  totalPoints+=count;totalFaces+=faceCount;checkSurfaceBudget(totalPoints,totalFaces,bytes.byteLength);
  const indices=new Uint32Array(faceCount*3);
  for(let f=0;f<faceCount;f++){
   const at=faces.data+f*16;if(view.getUint32(at,true)!==3)throw Error('El MSR contiene caras no triangulares; no se triangulan arbitrariamente.');
   for(let j=0;j<3;j++){const index=view.getUint32(at+4+j*4,true);if(index>=count)throw Error('Índice de cara MSR fuera del rango de vértices.');indices[f*3+j]=index;}
   if(indices[f*3]===indices[f*3+1]||indices[f*3]===indices[f*3+2]||indices[f*3+1]===indices[f*3+2])throw Error('Cara MSR con índices repetidos.');
  }
  const positions=new Float64Array(count*3);
  for(let p=0;p<count;p++){
   const x=view.getFloat32(vertices.data+p*12,true),up=view.getFloat32(vertices.data+p*12+4,true),north=view.getFloat32(vertices.data+p*12+8,true);
   if(![x,up,north].every(Number.isFinite))throw Error('La malla MSR contiene coordenadas no finitas.');
   positions[p*3]=origin[0]+x;positions[p*3+1]=origin[1]+north;positions[p*3+2]=origin[2]+up;
  }
  meshes.push({positions,indices,pointRecord:vertices.offset,faceRecord:faces.offset});i++;
 }
 if(!meshes.length)throw Error('No se encontró una pareja de vértices y caras triangulares compatible en este MSR.');
 return {meshes,curves:[],origin,records:records.length,warnings:['MSR experimental: solo el perfil de superficies triangulares con origen único. No implica compatibilidad general con MinePlan/MineSight.','Unidades MSR no declaradas: las coordenadas se conservan sin escalar. Asigna las unidades en General → Unidades y medición.','Se importan coordenadas y conectividad. Materiales, atributos propietarios, nombres internos de objetos y estilos no se recuperan; el MSR original se conserva al guardar el proyecto.','Guardar como DXF exporta únicamente las mallas compatibles y sus ediciones; no escribe MSR ni conserva allí los objetos propietarios.']};
}
/** A render/export derivative, explicitly separate from the native source. */
export function msrDxf(result:MsrResult){
 const chunks:string[]=[],lines:string[]=[];let handle=256;
 const pair=(code:number,value:string|number)=>{lines.push(String(code),String(value));if(lines.length>=16384){chunks.push(lines.join('\n')+'\n');lines.length=0;}};
 const entity=(type:string)=>{pair(0,type);pair(5,(handle++).toString(16).toUpperCase());pair(8,'MSR_SUPERFICIES');};
 pair(0,'SECTION');pair(2,'HEADER');pair(9,'$ACADVER');pair(1,'AC1021');pair(9,'$INSUNITS');pair(70,0);pair(0,'ENDSEC');pair(0,'SECTION');pair(2,'ENTITIES');
 for(const mesh of result.meshes){let map=new Map<number,number>(),faces:number[][]=[];
  const flush=()=>{if(!faces.length)return;entity('POLYLINE');if(mesh.color)pair(420,parseInt(mesh.color.slice(1),16));pair(66,1);pair(70,64);pair(10,0);pair(20,0);pair(30,0);pair(71,map.size);pair(72,faces.length);
   for(const id of map.keys()){entity('VERTEX');pair(70,192);pair(10,mesh.positions[id*3]);pair(20,mesh.positions[id*3+1]);pair(30,mesh.positions[id*3+2]);}
   for(const face of faces){entity('VERTEX');pair(70,128);pair(10,0);pair(20,0);pair(30,0);face.forEach((v,i)=>pair(71+i,v));}entity('SEQEND');map=new Map();faces=[];
  };
  for(let at=0;at<mesh.indices.length;at+=3){if(map.size+3>32000||faces.length>=30000)flush();const face=[];for(let j=0;j<3;j++){const id=mesh.indices[at+j];if(!map.has(id))map.set(id,map.size+1);face.push(map.get(id)!);}faces.push(face);}flush();
 }
 for(const group of result.markers??[])for(let i=0;i<group.length;i+=3){
  pair(0,'POINT');pair(5,(handle++).toString(16).toUpperCase());pair(8,'MSR_MARCADORES');
  pair(10,group[i]);pair(20,group[i+1]);pair(30,group[i+2]);
 }
 for(const curve of result.curves){
  const layer=curve.name.replace(/[<>/\\":;?*|=\u0000-\u001f]/g,'_').slice(0,255)||'MSR_CURVAS';
  pair(0,'POLYLINE');pair(5,(handle++).toString(16).toUpperCase());pair(8,layer);pair(66,1);pair(70,8|(curve.closed?1:0));pair(10,0);pair(20,0);pair(30,0);
  for(let i=0;i<curve.positions.length;i+=3){pair(0,'VERTEX');pair(5,(handle++).toString(16).toUpperCase());pair(8,layer);pair(70,32);pair(10,curve.positions[i]);pair(20,curve.positions[i+1]);pair(30,curve.positions[i+2]);}pair(0,'SEQEND');pair(5,(handle++).toString(16).toUpperCase());pair(8,layer);
 }
 pair(0,'ENDSEC');pair(0,'EOF');chunks.push(lines.join('\n')+'\n');return chunks.join('');
}
