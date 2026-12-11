import {readMsrResource,type MsrRecord} from './msr-resource.ts';
export interface NativeMsrMesh {positions:Float64Array;indices:Uint32Array;pointRecord:number;faceRecord:number;color?:string;name?:string;pointFragments?:number;faceFragments?:number}
/** Resolve the directory and concatenate opaque byte fragments in numeric key order.
 * Fragment boundaries need not align to vertices (a 1 MiB fragment splits XYZ triples). */
export function readMsrSurfaces(bytes:Uint8Array,records:MsrRecord[]){
 const t=readMsrResource(bytes,records),fail=(why:string):never=>{throw Error('Superficie MSR no compatible: '+why);};
 for(const key of t.geo.keys())if(!['##3d','architecture','dorigin','origin'].includes(key))fail('geometría adicional no verificada: '+key);
 const ref=t.geo.get('##3d');if(ref?.type!==11)fail('no se encontró la referencia espacial.');const node=t.resource(ref!.value);if(node.parent!==t.geometry.id)fail('pertenencia espacial inválida.');const fields=t.dict(node);for(const key of fields.keys())if(!['*Large_Surface_Color_Face_List','*Large_Surface_Color_List','*Large_Surface_Color_Point_List','*Large_Surface_Face_List','*Large_Surface_Info_List','*Large_Surface_Point_List','*Large_Surface_Texture_List','*Texture_Siro_Flag'].includes(key))fail('propiedad de superficie no verificada: '+key);
 const fragmented=(name:string)=>{
  const field=fields.get(name);if(field?.type!==11||!field.value)fail('falta '+name);const list=t.resource(field!.value);if(list.kind!==2||list.schema!==11||list.parent!==node.id)fail('lista de fragmentos no reconocida.');
  const ids=t.packed(t.block(list.offset)),fragments:{key:number;bytes:Uint8Array;offset:number}[]=[];
  for(const id of ids){const dictionary=t.resource(id);if(dictionary.kind!==1||dictionary.parent!==list.id)fail('directorio de fragmentos inválido.');for(const [key,value]of t.dict(dictionary)){if(!/^(0|[1-9]\d*)$/.test(key)||value.type!==10)fail('clave de fragmento no compatible.');fragments.push({key:Number(key),bytes:t.block(value.value),offset:value.value});}}
  fragments.sort((a,b)=>a.key-b.key);let total=0;fragments.forEach((f,i)=>{if(f.key!==i)fail('fragmentos duplicados o ausentes.');total+=f.bytes.length;});if(!total||total>128*1024*1024)fail('tamaño de lista inválido.');const data=new Uint8Array(total);let at=0;for(const f of fragments){data.set(f.bytes,at);at+=f.bytes.length;}return {data,first:fragments[0].offset,count:fragments.length};
 };
 const points=fragmented('*Large_Surface_Point_List'),faces=fragmented('*Large_Surface_Face_List');if(points.data.length%12||faces.data.length%16)fail('lista de coordenadas o caras incompleta.');
 const count=points.data.length/12,faceCount=faces.data.length/16;if(count>1000000||faceCount>2000000)fail('se excedió el límite explícito de geometría; no se omitieron fragmentos.');
 const p=new DataView(points.data.buffer),f=new DataView(faces.data.buffer),positions=new Float64Array(count*3),indices=new Uint32Array(faceCount*3);
 for(let i=0;i<count;i++){const x=p.getFloat32(i*12,true),up=p.getFloat32(i*12+4,true),north=p.getFloat32(i*12+8,true);if(![x,up,north].every(Number.isFinite))fail('coordenadas no finitas.');positions[i*3]=t.origin[0]+x;positions[i*3+1]=t.origin[1]+north;positions[i*3+2]=t.origin[2]+up;}
 for(let i=0;i<faceCount;i++){if(f.getUint32(i*16,true)!==3)fail('cara no triangular.');for(let j=0;j<3;j++){const v=f.getUint32(i*16+4+j*4,true);if(v>=count)fail('índice fuera de la lista completa de vértices.');indices[i*3+j]=v;}if(indices[i*3]===indices[i*3+1]||indices[i*3]===indices[i*3+2]||indices[i*3+1]===indices[i*3+2])fail('cara con índices repetidos.');}
 let color:string|undefined;
 const root=t.resources.find(r=>r.parent===0&&r.kind===1),rootFields=root?t.dict(root):undefined,attrs=rootFields?.get('HAttr');const version=rootFields?.get('version');if(version&&(version.type!==3||!t.strings.get(version.value)?.startsWith('2.02.00')))fail('versión del perfil de superficies no verificada.');
 if(attrs?.type===11&&attrs.value){const attr=t.resource(attrs.value),face=t.dict(attr).get('facecolor');if(face?.type===11&&face.value){const c=t.resource(face.value),b=t.block(c.offset);if(c.kind===2&&c.schema===6&&c.parent===attr.id&&b.length===13&&b[0]===5){const view=new DataView(b.buffer,b.byteOffset,b.byteLength),rgb=[1,5,9].map(i=>view.getFloat32(i,false));if(rgb.every(v=>Number.isFinite(v)&&v>=0&&v<=1))color='#'+rgb.map(v=>Math.round(v*255).toString(16).padStart(2,'0')).join('');}}}
 return {origin:t.origin,mesh:{positions,indices,pointRecord:points.first,faceRecord:faces.first,color,pointFragments:points.count,faceFragments:faces.count,name:t.strings.get(rootFields?.get('Tag')?.value??0)} satisfies NativeMsrMesh};
}
