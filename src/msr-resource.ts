/** Galaxy resource tables used by the verified MineSight curve profile.
 * Only live records referenced by the resource directory are traversed.
 */
export interface MsrRecord {offset:number;data:number;end:number;allocated:boolean}
export interface MsrCurve {positions:Float64Array;closed:boolean;name:string;pointRecord:number;resourceId:number}
export function readMsrResource(bytes:Uint8Array,records:MsrRecord[]){
 const fail=(reason:string):never=>{throw Error('Recurso MSR no compatible: '+reason);};
 const live=new Map(records.filter(r=>r.allocated).map(r=>[r.offset,bytes.subarray(r.data,r.end)]));
 const block=(offset:number)=>live.get(offset)??fail('referencia a un registro ausente o libre.');
 const reader=(b:Uint8Array,start=0)=>({b,i:start,n(){if(this.i>=b.length)fail('tabla truncada.');const width=b[this.i++]&15;if(width>4||this.i+width>b.length)fail('entero de tabla inválido.');let value=0;for(let j=0;j<width;j++)value=value*256+b[this.i++];return value;},end(){if(this.i!==b.length)fail('estructura de tabla no reconocida.');}});
 const header=reader(block(0),5);header.n();const root=reader(block(header.n()));
 if(root.n()!==1||root.n()!==0)fail('versión del directorio no verificada.');
 const stringOffset=root.n(),schemaOffset=root.n(),valueOffset=root.n();root.end();
 const strings=new Map<number,string>(),s=reader(block(stringOffset));
 if(s.n()!==1||s.n()!==0)fail('tabla de nombres no reconocida.');
 const count=s.n();s.n();s.n();if(count>100000)fail('demasiados nombres.');let previous='';
 for(let j=0;j<count;j++){
  const id=s.n(),prefix=s.b[s.i]>>4,length=s.n();
  if(prefix>previous.length||length<prefix||s.i+length-prefix>s.b.length||strings.has(id))fail('nombre comprimido inválido.');
  const suffix=s.b.subarray(s.i,s.i+length-prefix);if(suffix.some(v=>v>127))fail('codificación de nombres no verificada.');
  const value=previous.slice(0,prefix)+new TextDecoder().decode(suffix);s.i+=length-prefix;strings.set(id,value);previous=value;
 }s.end();
 interface Property {name:string;type:number}
 const schemas=new Map<number,Property[]>(),d=reader(block(schemaOffset));
 if(d.n()!==1||d.n()!==0)fail('tabla de esquemas no reconocida.');d.n();const schemaCount=d.n();if(schemaCount>100000)fail('demasiados esquemas.');
 for(let j=0;j<schemaCount;j++){
  const id=d.n(),length=d.n();d.n();if(length>100000||schemas.has(id))fail('esquema inválido.');const properties:Property[]=[];
  for(let k=0;k<length;k++){const name=strings.get(d.n());if(name===undefined||d.i>=d.b.length)fail('propiedad no definida.');properties.push({name:name!,type:d.b[d.i++]});}schemas.set(id,properties);
 }d.end();
 interface Resource {id:number;kind:number;schema:number;parent:number;offset:number}
 const resources:Resource[]=[],v=reader(block(valueOffset));
 if(v.n()!==1||v.n()!==0)fail('tabla de valores no reconocida.');const resourceCount=v.n();if(resourceCount>1000000||v.n()!==3)fail('directorio de recursos no verificado.');
 for(let j=0;j<resourceCount;j++){const key=v.n(),parent=v.n(),offset=v.n();if(parent>j)fail('jerarquía de recursos no verificada.');block(offset);resources.push({id:j+1,kind:key&255,schema:Math.floor(key/256),parent,offset});}v.end();
 const resource=(id:number)=>resources[id-1]??fail('identificador de recurso inexistente.');
 const packed=(b:Uint8Array,count?:number)=>{
  if(!b.length)fail('valores vacíos.');const code=b[0]&7;if(code>5)fail('ancho de valores no soportado.');const bits=2**code,last=b[0]>>3;
  if(last>7)fail('cabecera de valores no compatible.');const bitCount=(b.length-1)*8-(last?8-last:0),length=count??bitCount/bits;
  if(!Number.isInteger(length)||length<0||length>1000000||length*bits!==bitCount)fail('longitud de valores no válida.');
  const out:number[]=[];for(let j=0;j<length;j++){let value=0;if(bits<8){const at=j*bits;value=(b[1+(at>>3)]>>(at&7))&((1<<bits)-1);}else for(let k=0;k<bits/8;k++)value=value*256+b[1+j*bits/8+k];out.push(value);}return out;
 };
 const dict=(r:Resource)=>{
  const properties=schemas.get(r.schema);if(r.kind!==1||!properties)fail('se esperaba un diccionario conocido.');const values=packed(block(r.offset),properties!.length);
  return new Map(properties!.map((p,i)=>[p.name,{type:p.type,value:values[i]}]));
 };
 const roots=resources.filter(r=>r.kind===1&&schemas.get(r.schema)?.some(p=>p.name==='dorigin'&&p.type===10));
 if(roots.length!==1)fail('se requiere un único origen de precisión explícito.');
 const geometry=roots[0],geo=dict(geometry);const architecture=geo.get('architecture');if(architecture&&(architecture.type!==9||architecture.value!==0))fail('arquitectura de coordenadas no verificada.');const originBytes=block(geo.get('dorigin')!.value);if(originBytes.length!==24)fail('origen de precisión inválido.');
 const view=new DataView(originBytes.buffer,originBytes.byteOffset,24),origin=Array.from({length:3},(_,i)=>view.getFloat64(i*8,true));if(!origin.every(Number.isFinite))fail('origen no finito.');
 return {block,resource,packed,dict,resources,schemas,strings,geometry,geo,origin};
}
export function readMsrCurves(bytes:Uint8Array,records:MsrRecord[]):{curves:MsrCurve[];origin:number[]}{
 const fail=(reason:string):never=>{throw Error('MSR de polígonos o polilíneas no compatible: '+reason);};
 const {block,resource,packed,dict,resources,geometry,origin}=readMsrResource(bytes,records);
 type Resource=ReturnType<typeof resource>;
 const curves:MsrCurve[]=[],visited=new Set<number>(),pointRecords=new Set<number>();let total=0;
 const visit=(r:Resource,depth:number,localUp?:number)=>{
  if(depth>16||visited.has(r.id))fail('referencia cíclica o duplicada en la geometría.');visited.add(r.id);const fields=dict(r);
  const label=fields.get('*Filter_Label');let name='MSR_CURVAS';
  if(label){if(label.type!==7)fail('etiqueta no compatible.');if(label.value){const b=block(label.value);if(b[0]!==3||b.subarray(1).some(v=>v>127))fail('etiqueta no verificada.');name=new TextDecoder().decode(b.subarray(1));}}
  const options=fields.get('options');
  if(options){
   if(options.type!==7||localUp===undefined)throw Error('Opciones de plano sin verificar.');
   const payload=block(options.value);
   if(payload[0]!==3||payload.subarray(1).some(byte=>byte<32||byte>126))fail('opciones de plano no válidas.');
   const text=new TextDecoder().decode(payload.subarray(1));
   if(!text.startsWith('label=')||text.length<=6)fail('etiqueta de plano desconocida.');
   name=text.slice(6);
  }
  const plane=fields.get('*WorldPlane');let elevation:number|undefined;
  if(plane){if(plane.type!==10)fail('plano no compatible.');const b=block(plane.value);if(b.length!==32)fail('plano de trabajo inválido.');const dv=new DataView(b.buffer,b.byteOffset,b.length),p=Array.from({length:4},(_,i)=>dv.getFloat64(i*8,true));if(!p.every(Number.isFinite)||p[0]!==0||p[1]!==0||p[2]!==1)fail('orientación del plano no verificada.');elevation=-p[3];}
  for(const [key,field]of fields){
   if(key==='polygon'||key==='polyline'){
    if(field.type!==11)fail('tipo de lista de curvas no compatible.');if(!field.value)continue;
    const array=resource(field.value);if(array.kind!==2||array.schema!==10||array.parent!==r.id)fail('lista de curvas sin pertenencia verificable.');
    if(visited.has(array.id))fail('lista de curvas duplicada.');visited.add(array.id);
    for(const offset of packed(block(array.offset))){
     if(pointRecords.has(offset))fail('buffer de curva compartido no compatible.');pointRecords.add(offset);const data=block(offset),count=data.length/12;
     if(!Number.isInteger(count)||count<(key==='polygon'?3:2))fail('buffer de coordenadas incompleto.');if((total+=count)>1000000)fail('más de un millón de vértices; no se omitió geometría.');
     const dv=new DataView(data.buffer,data.byteOffset,data.length),positions=new Float64Array(count*3);
     for(let i=0;i<count;i++){const x=dv.getFloat32(i*12,true),up=dv.getFloat32(i*12+4,true),north=dv.getFloat32(i*12+8,true);if(![x,up,north].every(Number.isFinite))fail('coordenadas no finitas.');if(localUp!==undefined&&Math.abs(up-localUp)>0.000005+Math.abs(localUp)*2**-24)fail('coordenada fuera del plano local.');
     positions.set([origin[0]+x,origin[1]+north,origin[2]+up],i*3);if(elevation!==undefined&&Math.abs(origin[2]+up-elevation)>1e-5)fail('elevación de curva incompatible con su plano.');}
     curves.push({positions,closed:key==='polygon',name,pointRecord:offset,resourceId:r.id});
    }
   }else if(key.startsWith('##pln_eqn:')||key==='##3d'){
    if(field.type!==11||!field.value)fail('geometría sin referencia válida.');const child=resource(field.value);if(child.parent!==r.id)fail('objeto sin pertenencia verificable.');let height:number|undefined;
    if(bytes[7]===0x14&&key.startsWith('##pln_eqn:')){
     // The equation uses local Y-up coordinates and five decimal places.
     // Test against float32 precision, keeping the original vertex value.
     const p=key.slice(10).trim().split(/\s+/).map(Number);
     if(p.length!==4||!p.every(Number.isFinite)||p[0]!==0||p[1]!==1||p[2]!==0)fail('orientación del plano local no verificada.');
     height=-p[3];
    }
    visit(child,depth+1,height);
   }else if(!['options','architecture','dorigin','origin','*Filter_Label','*Texture_Siro_Flag','*WorldPlane'].includes(key))fail('propiedad geométrica no compatible: '+key);
  }
 };
 visit(geometry,0);
 if(!curves.length)fail('no hay curvas con referencias verificadas.');
 // A referenced profile must account for all descendant resources, not just recognizable buffers.
 for(const r of resources){let parent=r.parent,depth=0;while(parent&&parent!==geometry.id){if(++depth>32)fail('ciclo en el directorio.');parent=resource(parent).parent;}if(parent===geometry.id&&!visited.has(r.id)&&!(r.kind===2&&r.schema===4&&r.parent===geometry.id))fail('recurso geométrico no soportado.');}
 return {curves,origin};
}
