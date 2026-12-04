import type {CadDocument,CadEntity,CadLayer} from './vendor/cad/core/types';
export type LayerOperation={type:'create';name:string;color:string}|{type:'rename';from:string;to:string}|{type:'delete';names:string[];target?:string}|{type:'visible';values:Record<string,boolean>};
export const validLayerName=(name:string)=>!!name.trim()&&!['__proto__','prototype','constructor'].includes(name.toLowerCase())&&name.length<=255&&!/[<>/\\":;?*|=\u0000-\u001f]/.test(name);
export const protectedLayer=(name:string)=>['0','defpoints'].includes(name.toLowerCase())||name.includes('|');
function arrays(doc:CadDocument){const out:{owner:any;key:string}[]=[{owner:doc,key:'entities'},...Object.values(doc.blocks).map(owner=>({owner,key:'entities'})),...((doc.metadata.mxSheets??[]) as {entities:CadEntity[]}[]).map(owner=>({owner,key:'entities'}))];const seen=new Set<CadEntity>();for(let i=0;i<out.length;i++)for(const e of out[i].owner[out[i].key]??[]){if(seen.has(e))continue;seen.add(e);if(e.attribs)out.push({owner:e,key:'attribs'});}return out;}
export function layerEntities(doc:CadDocument){return [...new Set(arrays(doc).flatMap(a=>a.owner[a.key] as CadEntity[]))];}
export function layerOperations(doc:CadDocument):LayerOperation[]{return (doc.metadata.vgLayerOperations??[]) as LayerOperation[];}
export function applyLayerOperation(doc:CadDocument,op:LayerOperation){
 const entries=Object.entries(doc.layers),find=(name:string)=>entries.find(([k,l])=>k===name||l.name===name),exists=(name:string)=>entries.some(([k,l])=>k.toLowerCase()===name.toLowerCase()||l.name.toLowerCase()===name.toLowerCase());
 if(op.type==='create'){if(!validLayerName(op.name)||exists(op.name)||!/^#[0-9a-f]{6}$/i.test(op.color))throw Error('Ya existe una capa con ese nombre o el nombre/color no es válido.');doc.layers[op.name]={name:op.name,color:op.color,isVisible:true};}
 else if(op.type==='rename'){const found=find(op.from);if(!found||protectedLayer(op.from)||!validLayerName(op.to)||exists(op.to))throw Error('No se puede renombrar esta capa.');delete doc.layers[found[0]];doc.layers[op.to]={...found[1],name:op.to};for(const e of layerEntities(doc))if(e.layer===op.from||e.layer===found[0])e.layer=op.to;}
 else if(op.type==='delete'){if(!op.names.length||op.names.some(protectedLayer)||op.names.some(n=>!find(n))||op.target&&(!exists(op.target)||op.names.includes(op.target)))throw Error('Capas protegidas, ausentes o destino no válido.');const names=new Set(op.names);for(const n of op.names){const f=find(n)!;names.add(f[0]);delete doc.layers[f[0]];}if(op.target){for(const e of layerEntities(doc))if(names.has(e.layer??'0'))e.layer=op.target;}else for(const a of arrays(doc))a.owner[a.key]=(a.owner[a.key] as CadEntity[]).filter(e=>!names.has(e.layer??'0'));}
 else if(op.type==='visible'){for(const[name,visible]of Object.entries(op.values)){const f=find(name);if(f){f[1].isVisible=!!visible;f[1].isFrozen=false;}}}
 else throw Error('Operación de capas no válida.');
}
export function replayLayerOperations(doc:CadDocument,value:unknown){if(!Array.isArray(value)||value.length>2000)throw Error('Historial de capas no válido.');for(const op of value)applyLayerOperation(doc,op);doc.metadata.vgLayerOperations=structuredClone(value);}
export class LayerHistory{
 private baseline:{layers:Record<string,CadLayer>;arrays:{owner:any;key:string;value:CadEntity[]}[];entityLayers:Map<CadEntity,string|undefined>};
 private operations:LayerOperation[]=[];private redoList:LayerOperation[]=[];
 private doc:CadDocument;
 constructor(doc:CadDocument){this.doc=doc;this.baseline={layers:structuredClone(doc.layers),arrays:arrays(doc).map(a=>({...a,value:[...a.owner[a.key]]})),entityLayers:new Map(layerEntities(doc).map(e=>[e,e.layer]))};this.operations=[...layerOperations(doc)];}
 apply(op:LayerOperation){applyLayerOperation(this.doc,op);this.operations.push(structuredClone(op));this.redoList=[];this.sync();}
 get canUndo(){return this.operations.length>layerOperationsBaseline(this.doc);}get canRedo(){return!!this.redoList.length;}
 undo(){const base=layerOperationsBaseline(this.doc);if(this.operations.length<=base)return;this.redoList.push(this.operations.pop()!);this.rebuild(base);}
 redo(){const op=this.redoList.pop();if(!op)return;applyLayerOperation(this.doc,op);this.operations.push(op);this.sync();}
 private rebuild(base:number){this.doc.layers=structuredClone(this.baseline.layers);for(const a of this.baseline.arrays)a.owner[a.key]=[...a.value];for(const[e,layer]of this.baseline.entityLayers)e.layer=layer;for(const op of this.operations.slice(base))applyLayerOperation(this.doc,op);this.sync();}
 private sync(){this.doc.metadata.vgLayerOperations=structuredClone(this.operations);}
}
const baselines=new WeakMap<CadDocument,number>();
function layerOperationsBaseline(doc:CadDocument){return baselines.get(doc)??0;}
export function historyFor(doc:CadDocument){baselines.set(doc,layerOperations(doc).length);return new LayerHistory(doc);}
