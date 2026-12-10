export const defaultDrawingColor = '#007FFF';

export type DraftPoint={x:number;y:number;z:number};
export const draftLabels = {POINT:'Punto',LINE:'Línea',POLYGON:'Polígono',RECTANGLE:'Rectángulo',SQUARE:'Cuadrado',CIRCLE:'Circunferencia',SPHERE:'Esfera',CUBE:'Cubo',CYLINDER:'Cilindro',CONE:'Cono'};
export type DraftType = keyof typeof draftLabels;
export type SolidType = 'SPHERE' | 'CUBE' | 'CYLINDER' | 'CONE';
export function isRoundSolid(type: DraftType): type is 'CYLINDER' | 'CONE' {
 return type==='CYLINDER'||type==='CONE';
}
export function isDraftSolid(type: DraftType): type is SolidType {
 return type==='SPHERE'||type==='CUBE'||isRoundSolid(type);
}
export type DraftEntity={id:string;type:DraftType;points:DraftPoint[];color?:string;lineweight?:number;markerSize?:number};
export type DraftFile={id:string;name:string;visible:boolean;entities:DraftEntity[];units?:number};
export function validateDraftGeometry(type: DraftType, points: DraftPoint[]) {
 const count = points.length;
 if (type === 'POLYGON' ? count < 3 || count > 1000 : count !== (type === 'POINT' ? 1 : 2))
  throw Error(type === 'POLYGON' ? 'Ingresa entre 3 y 1000 vértices.' : 'Cantidad de coordenadas incorrecta.');
 if (points.some(p => !p || ![p.x,p.y,p.z].every(Number.isFinite))) throw Error('Hay coordenadas inválidas.');
 if (type === 'POINT') return;
 const [a,b] = points;
 if (type === 'LINE') {
  if (a.x===b.x && a.y===b.y && a.z===b.z) throw Error('Los extremos deben ser distintos.');
 } else if (type === 'POLYGON') {
  if (new Set(points.map(p=>`${p.x},${p.y}`)).size !== count) throw Error('Cada vértice debe tener una posición XY distinta.');
  const area = draftPolygonArea(points);
  if (!Number.isFinite(area) || area===0) throw Error('El polígono debe encerrar un área en XY.');
 } else if (type === 'RECTANGLE') {
  if (a.x===b.x || a.y===b.y) throw Error('El rectángulo necesita ancho y alto mayores que cero.');
 } else if (draftSize(type,points)<=0 || !Number.isFinite(draftSize(type,points))) {
  throw Error('La dimensión debe ser un número mayor que cero.');
 }
 if (isRoundSolid(type) && !(Number.isFinite(b.z-a.z)&&b.z>a.z)) throw Error('La altura debe ser un número mayor que cero.');
}

export function draftPolygonArea(points: DraftPoint[]) {
 const origin = points[0];
 if (!origin) return 0;
 return Math.abs(points.reduce((sum, point, index) => {
  const next = points[(index + 1) % points.length];
  return sum + (point.x - origin.x) * (next.y - origin.y) - (point.y - origin.y) * (next.x - origin.x);
 }, 0)) / 2;
}

export function draftSize(type: DraftType, [a,b]: DraftPoint[]) {
 return type==='SQUARE'||type==='CUBE' ? Math.max(Math.abs(b.x-a.x),Math.abs(b.y-a.y))
  : type==='SPHERE' ? Math.hypot(b.x-a.x,b.y-a.y,b.z-a.z)*2
  : Math.hypot(b.x-a.x,b.y-a.y);
}

export function draftPaths(type: DraftType, points: DraftPoint[]): DraftPoint[][] {
 if (type==='POLYGON') return [[...points,points[0]]];
 if (type==='POINT' || type==='LINE') return [points];
 const [a,b]=points;
 if (type==='RECTANGLE' || type==='SQUARE' || type==='CUBE') {
  const side = type!=='RECTANGLE' ? draftSize(type,points) : 0;
  const x = side ? a.x + (Math.sign(b.x-a.x)||1)*side : b.x;
  const y = side ? a.y + (Math.sign(b.y-a.y)||1)*side : b.y;
  const base=[a,{x,y:a.y,z:a.z},{x,y,z:a.z},{x:a.x,y,z:a.z},a];
  if(type!=='CUBE')return [base];
  const top=base.map(point=>({...point,z:point.z+side}));
  return [base,top,...base.slice(0,4).map((point,i)=>[point,top[i]])];
 }
 const radius = draftSize(type,points)/(type==='SPHERE'?2:1);
 const ring = (axes: 'XY' | 'XZ' | 'YZ') => {
  const vertices=Array.from({length:64},(_,i)=>{
   const angle=i*Math.PI/32,u=radius*Math.cos(angle),v=radius*Math.sin(angle);
   return {x:a.x+(axes==='YZ'?0:u),y:a.y+(axes==='XY'?v:axes==='YZ'?u:0),z:a.z+(axes==='XY'?0:v)};
  });
  return [...vertices,vertices[0]];
 };
 if(isRoundSolid(type)){
  const base=ring('XY');
  const top=base.map(p=>type==='CYLINDER'?{...p,z:b.z}:{x:a.x,y:a.y,z:b.z});
  const edges=[0,16,32,48].map(i=>[base[i],top[i]]);
  return type==='CYLINDER'?[base,top,...edges]:[base,...edges];
 }
 return type==='SPHERE' ? [ring('XY'),ring('XZ'),ring('YZ')] : [ring('XY')];
}

export function validateDrafts(input:unknown):DraftFile[]{
 if(!Array.isArray(input)||input.length>100)throw Error('Archivos de dibujo no válidos.');
 const ids=new Set<string>();
 return input.map((f:any)=>{if(!f||typeof f.id!=='string'||ids.has(f.id)||typeof f.name!=='string'||!f.name.trim()||f.name.length>255||typeof f.visible!=='boolean'||!Array.isArray(f.entities)||f.entities.length>100000)throw Error('Archivo de dibujo no válido.');ids.add(f.id);
 const entities=f.entities.map((e:any)=>{if(!e||typeof e.id!=='string'||!Object.hasOwn(draftLabels,e.type)||!Array.isArray(e.points))throw Error('Entidad de dibujo no válida.');validateDraftGeometry(e.type,e.points);const style: Pick<DraftEntity,'color'|'lineweight'|'markerSize'> = {};
 if (typeof e.color === 'string' && /^#[a-f0-9]{6}$/i.test(e.color)) style.color = e.color;
 if (Number.isInteger(e.lineweight) && e.lineweight >= 0 && e.lineweight <= 211) style.lineweight = e.lineweight;
 if (Number.isFinite(e.markerSize) && e.markerSize >= 1 && e.markerSize <= 64) style.markerSize = e.markerSize;
 return{id:e.id,type:e.type,points:e.points.map((p:any)=>({x:p.x,y:p.y,z:p.z})),...style};});if(f.units!==undefined&&![0,1,2,4,5,6,7].includes(f.units))throw Error('Unidades de dibujo no válidas.');return{id:f.id,name:f.name,visible:f.visible,entities,...f.units!==undefined?{units:f.units}:{}};});
}
export const draftStore = { files: [] as DraftFile[], activeId: undefined as string | undefined };
export type DraftSolid = {
 id:string; type:SolidType; center:DraftPoint; dimensions:DraftPoint; color:string;
};
export function visibleDraftSolids(): DraftSolid[] {
 return draftStore.files.flatMap(file=>file.visible?file.entities.flatMap((entity):DraftSolid[]=>{
  if(!isDraftSolid(entity.type))return [];
  const [a,b]=entity.points, size=draftSize(entity.type,entity.points);
  let center=a, dimensions={x:size,y:size,z:size};
  if(entity.type==='SPHERE') dimensions={x:size/2,y:size/2,z:size/2};
  else if(entity.type==='CUBE') center={x:a.x+(Math.sign(b.x-a.x)||1)*size/2,y:a.y+(Math.sign(b.y-a.y)||1)*size/2,z:a.z+size/2};
  else {
   center={...a,z:a.z+(b.z-a.z)/2};
   dimensions={x:size,y:size,z:b.z-a.z};
  }
  return [{id:entity.id,type:entity.type,center,dimensions,color:entity.color??defaultDrawingColor}];
 }):[]);
}
export type DraftBounds = {min:DraftPoint; max:DraftPoint};
export function visibleDraftBounds(solids: DraftSolid[]): DraftBounds | undefined {
 const min={x:Infinity,y:Infinity,z:Infinity},max={x:-Infinity,y:-Infinity,z:-Infinity};
 const include=(point:DraftPoint)=>{
  for(const axis of ['x','y','z'] as const){
   min[axis]=Math.min(min[axis],point[axis]);
   max[axis]=Math.max(max[axis],point[axis]);
  }
 };
 for(const file of draftStore.files)if(file.visible){
  for(const entity of file.entities)if(!isDraftSolid(entity.type)){
   for(const path of draftPaths(entity.type,entity.points))for(const point of path)include(point);
  }
 }
 for(const {type,center,dimensions} of solids){
  const x=dimensions.x/(type==='CUBE'?2:1);
  const y=dimensions.y/(type==='CUBE'?2:1);
  const z=dimensions.z/(type==='SPHERE'?1:2);
  include({x:center.x-x,y:center.y-y,z:center.z-z});
  include({x:center.x+x,y:center.y+y,z:center.z+z});
 }
 return Number.isFinite(min.x)?{min,max}:undefined;
}
export const lineweights = [0,5,9,13,15,18,20,25,30,35,40,50,53,60,70,80,90,100,106,120,140,158,200,211];

export type DxfEntity = {
 type:'POINT'|'LINE'|'3DFACE'|'INSERT'|'CIRCLE'|'LWPOLYLINE'|'POLYLINE'; radius?:number; points:DraftPoint[]; layer:string; color?:number; aci?:number;
 lineweight?:number; layerColor?:number; layerAci?:number; layerWeight?:number;
 block?:string; rotation?:number; scale?:{x:number;y:number;z?:number};
 thickness?:number; extrusion?:{x:number;y:number;z?:number};
};
export type DxfBlock = {base:DraftPoint;entities:DxfEntity[]};
export type DxfSource = {id:string;name:string;units:number;entities:DxfEntity[];blocks?:Map<string,DxfBlock>};

export function draftSource(file:DraftFile): DxfSource {
 const entities = file.entities.flatMap((entity): DxfEntity[] => {
  const style = {layer:'MX_DIBUJO',color:parseInt((entity.color??'#ffbf35').slice(1),16),lineweight:entity.type==='POINT'?undefined:entity.lineweight??25};
  if (entity.type==='POINT') return [{type:'POINT',points:entity.points,...style}];
  if (entity.type==='CIRCLE') return [{type:'CIRCLE',points:[entity.points[0]],radius:draftSize(entity.type,entity.points),...style}];
  if (entity.type==='POLYGON') {
   const flat = entity.points.every(point=>point.z===entity.points[0].z);
   return [{type:flat?'LWPOLYLINE':'POLYLINE',points:entity.points,...style}];
  }
  return draftPaths(entity.type,entity.points).flatMap(path=>path.slice(1).map((end,i)=>({type:'LINE',points:[path[i],end],...style})));
 });
 return {id:file.id,name:file.name,units:file.units??0,entities};
}
export function draftDxf(file:DraftFile) { return writeScopeDxf([draftSource(file)]); }
export function writeScopeDxf(sources:DxfSource[]) {
 const differentUnits=new Set(sources.map(s=>s.units));
 const units=differentUnits.size===1?sources[0].units:0;
 const used=new Set<string>(),usedBlocks=new Set<string>();
 const layers=new Map<DxfSource,Map<string,{name:string;style:DxfEntity}>>();
 const blockNames=new Map<DxfSource,Map<string,string>>();
 function nameFor(original:string,unique:Set<string>){
  const base=original.replace(/[<>\/\\":;?*|=\x00-\x1f]/g,'_').slice(0,220)||'0';
  let name=base,i=2;while(unique.has(name.toUpperCase()))name=base+'_'+i++;
  unique.add(name.toUpperCase());return name;
 }
 for(const source of sources){
  const names=new Map<string,{name:string;style:DxfEntity}>();layers.set(source,names);
  const blocks = new Map<string,string>();blockNames.set(source,blocks);
  for(const key of source.blocks?.keys()??[])blocks.set(key,nameFor(key,usedBlocks));
  const blockEntities=[...(source.blocks?.values()??[])].flatMap(block=>block.entities);
  for(const style of [...source.entities,...blockEntities]){
   if(names.has(style.layer))continue;
   const name=nameFor(style.layer,used);
   names.set(style.layer,{name,style});
  }
 }
 const out:(string|number)[]=[0,'SECTION',2,'HEADER',9,'$ACADVER',1,'AC1021',9,'$INSUNITS',70,units,0,'ENDSEC',
  0,'SECTION',2,'TABLES',0,'TABLE',2,'LAYER',70,used.size];
 const emittedLayers=new Set<string>();
 for(const names of layers.values())for(const {name,style} of names.values()){
  if(emittedLayers.has(name))continue;
  emittedLayers.add(name);
  out.push(0,'LAYER',100,'AcDbSymbolTableRecord',100,'AcDbLayerTableRecord',2,name,70,0,62,style.layerAci??7,6,'CONTINUOUS');
  if(style.layerColor!==undefined)out.push(420,style.layerColor);
  if(style.layerWeight!==undefined)out.push(370,style.layerWeight);
 }
 out.push(0,'ENDTAB',0,'ENDSEC');
 function writeEntity(source:DxfSource,entity:DxfEntity,inBlock=false){
  const name=inBlock&&entity.layer==='0'?'0':layers.get(source)!.get(entity.layer)!.name;
  out.push(0,entity.type,100,'AcDbEntity');
  if(entity.aci!==undefined)out.push(62,entity.aci);
  if(entity.color!==undefined)out.push(420,entity.color);
  if(entity.lineweight!==undefined)out.push(370,entity.lineweight);
  if (entity.type==='LWPOLYLINE') {
   out.push(8,name,100,'AcDbPolyline',90,entity.points.length,70,1,38,entity.points[0].z);
   for (const point of entity.points) out.push(10,point.x,20,point.y);
   return;
  }
  if (entity.type==='POLYLINE') {
   out.push(8,name,100,'AcDb3dPolyline',66,1,10,0,20,0,30,0,70,9);
   for (const point of entity.points) {
    out.push(0,'VERTEX',100,'AcDbEntity',8,name,100,'AcDbVertex',100,'AcDb3dPolylineVertex',
     10,point.x,20,point.y,30,point.z,70,32);
   }
   out.push(0,'SEQEND',100,'AcDbEntity',8,name);
   return;
  }
  out.push(8,name,100,entity.type==='POINT'?'AcDbPoint':entity.type==='LINE'?'AcDbLine':entity.type==='INSERT'?'AcDbBlockReference':entity.type==='CIRCLE'?'AcDbCircle':'AcDbFace');
  if(entity.block)out.push(2,blockNames.get(source)!.get(entity.block)!);
  const points=entity.type==='3DFACE'&&entity.points.length===3?[...entity.points,entity.points[2]]:entity.points;
  points.forEach((p,i)=>out.push(10+i,p.x,20+i,p.y,30+i,p.z));
  if(entity.radius!==undefined)out.push(40,entity.radius);
  if(entity.scale)out.push(41,entity.scale.x,42,entity.scale.y,43,entity.scale.z??1);
  if(entity.rotation!==undefined)out.push(50,entity.rotation);
  if(entity.thickness!==undefined)out.push(39,entity.thickness);
  if(entity.extrusion)out.push(210,entity.extrusion.x,220,entity.extrusion.y,230,entity.extrusion.z??0);
 }
 if(usedBlocks.size){
  out.push(0,'SECTION',2,'BLOCKS');
  for(const source of sources)for(const [key,block] of source.blocks??[]){
   const name=blockNames.get(source)!.get(key)!;
   out.push(0,'BLOCK',100,'AcDbEntity',8,'0',100,'AcDbBlockBegin',2,name,70,0,10,block.base.x,20,block.base.y,30,block.base.z,3,name,1,'');
   for(const entity of block.entities)writeEntity(source,entity,true);
   out.push(0,'ENDBLK',100,'AcDbEntity',8,'0',100,'AcDbBlockEnd');
  }
  out.push(0,'ENDSEC');
 }
 out.push(0,'SECTION',2,'ENTITIES');
 for(const source of sources)for(const entity of source.entities)writeEntity(source,entity);
 return [...out,0,'ENDSEC',0,'EOF'].join('\n')+'\n';
}
