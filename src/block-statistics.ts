import {column,value,type Blocks} from './block-data.ts';

export class FieldStatistics {
 private valid=0;
 private missing=0;
 private min=Infinity;
 private max=-Infinity;
 private mean=0;
 private sum=0;
 private m2=0;
 private counts=new Map<string,number>();
 private overflow=false;
 private numeric:boolean;
 constructor(numeric:boolean){this.numeric=numeric;}
 add(v:number|string|null){
  if(v===null||typeof v==='number'&&!Number.isFinite(v)||typeof v==='string'&&!v.trim()){
   this.missing++;return;
  }
  this.valid++;
  if(this.numeric){
   const n=Number(v);
   this.min=Math.min(this.min,n);this.max=Math.max(this.max,n);this.sum+=n;
   const delta=n-this.mean;
   this.mean+=delta/this.valid;
   this.m2+=delta*(n-this.mean);
  }else if(!this.overflow){
   const name=String(v);
   this.counts.set(name,(this.counts.get(name)??0)+1);
   // Identifier columns can have millions of distinct values.
   if(this.counts.size>50000){this.overflow=true;this.counts.clear();}
  }
 }
 result(){
  const {valid,missing,min,max,mean,sum,numeric,overflow}=this;
  return {valid,missing,numeric,overflow,
   numbers:numeric&&valid?{min,max,mean,sum,deviation:Math.sqrt(Math.max(0,this.m2/valid))}:undefined,
   distinct:this.counts.size,
   categories:[...this.counts].sort((a,b)=>b[1]-a[1]).slice(0,30)};
 }
}
export type FieldResult=ReturnType<FieldStatistics['result']>;
export function localStatistics(model:Blocks,field:string,rows?:number[]){
 const c=column(model,field),stats=new FieldStatistics(c.numeric);
 for(let i=0;i<(rows?.length??model.count);i++)stats.add(value(c,rows?rows[i]:i));
 return stats.result();
}
