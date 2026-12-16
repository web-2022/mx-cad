import {importSurface} from './dxf-surface-import';
import {wireFile} from './datamine-overlay';
import type {MsrResult} from './msr';
import {importMsr,type MsrReport} from './msr-import';
import type {ProjectEntry} from './project-data';
import {checkSurfaceBudget} from './surface-integrity';

export interface MsrPart {
 id:string; name:string; data:MsrResult; visible:boolean;
 tint:string; color?:string; opacity:number;
}
export type NativeModel={result:MsrResult;report:MsrReport;parts?:MsrPart[]};
const palette=['#e68a37','#409bbb','#70ab65','#a477c1','#d46777'];

export const msrTint=(index:number)=>palette[index%palette.length];

export async function msrScene(entries:ProjectEntry[],signal:AbortSignal,progress:(s:string)=>void):Promise<NativeModel>{
 const parts:MsrPart[]=[];
 const min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity];
 const report:MsrReport={indexed:true,meshes:0,vertices:0,triangles:0,markers:0,curves:0,closedCurves:0,records:0,
  bounds:{min,max},origin:[],warnings:[]};
 let bytes=0;
 for(const entry of entries){
  const name=entry.label??entry.file.name;
  progress('Combinando mallas · '+(parts.length+1)+' / '+entries.length+' · '+name);
  const surface=wireFile(entry.file)?await importSurface(entry.file,signal,n=>progress(name+' · '+n+' %')):undefined;
  const {native,report:r}=surface?{native:surface.result,report:surface.report}:await importMsr(entry.file,signal,true);
  if(surface)report.datamine=true;
  if(!native)throw Error('Sin geometría nativa — '+name);
  for(const key of ['meshes','vertices','triangles','curves','closedCurves','records'] as const)report[key]+=r[key];
  report.markers=(report.markers??0)+(r.markers??0);
  bytes+=entry.file.size;
  if(!surface)checkSurfaceBudget(report.vertices,report.triangles,bytes);
  for(let i=0;i<3;i++){
   min[i]=Math.min(min[i],r.bounds.min[i]);
   max[i]=Math.max(max[i],r.bounds.max[i]);
  }
  for(const message of r.warnings)if(!message.startsWith('Vista indexada'))report.warnings.push(name+' · '+message);
  parts.push({id:entry.id,name,data:native,visible:entry.visible,tint:msrTint(parts.length),color:entry.color,opacity:entry.opacity});
 }
 // Source positions are already absolute doubles. Subtract the same center
 // from every mesh, curve and marker before converting to GPU floats.
 report.origin=min.map((v,i)=>(v+max[i])/2);
 return {parts,report,result:{meshes:[],curves:[],origin:report.origin,records:report.records,warnings:report.warnings}};
}
