import type {LayerOperation} from './cad-layers';
/** Edit the source ASCII record stream; retain coordinates, unknown records and encoding bytes. */
export function patchDxfLayerOperations(bytes:Uint8Array,operations:LayerOperation[]):Uint8Array{
 if(!operations.length)return bytes;
 let text='';for(let i=0;i<bytes.length;i+=8192)text+=String.fromCharCode(...bytes.subarray(i,i+8192));if(text.startsWith('AutoCAD Binary DXF'))throw Error('Los cambios de capas requieren DXF ASCII.');
 const lines=text.replace(/\r\n?/g,'\n').split('\n'),records:{code:number;value:string}[]=[];for(let i=0;i+1<lines.length;i+=2){if(!/^\s*\d+\s*$/.test(lines[i]))throw Error('DXF ASCII no válido.');records.push({code:Number(lines[i]),value:lines[i+1]});}
 const utf=(s:string)=>Array.from(new TextEncoder().encode(s),c=>String.fromCharCode(c)).join('');
 let blocks:{code:number;value:string}[][]=[];for(let i=0;i<records.length;){const at=i++;while(i<records.length&&records[i].code!==0)i++;blocks.push(records.slice(at,i));}
 for(const op of operations){let section='',skipSequence=false;const removedHandles=new Set<string>(),out:typeof blocks=[];
 for(let block of blocks){const type=block[0]?.value.trim();if(type==='SECTION')section=block.find(r=>r.code===2)?.value.trim()??'';if(type==='ENDSEC'){section='';skipSequence=false;}
 if(skipSequence){if(type==='SEQEND')skipSequence=false;continue;}
 const layerRecord=section==='TABLES'&&type==='LAYER',entity=['ENTITIES','BLOCKS'].includes(section)&&!['BLOCK','ENDBLK'].includes(type),nameRecord=block.find(r=>r.code===(layerRecord?2:8)),name=nameRecord?.value.trim(),matches=(n:string)=>name===n||name===utf(n);
 if(layerRecord||entity){
 if(op.type==='rename'&&matches(op.from))block=block.map(r=>r===nameRecord?{...r,value:utf(op.to)}:r);
 if(op.type==='delete'&&op.names.some(matches)){if(layerRecord){const h=block.find(r=>r.code===5)?.value.trim();if(h)removedHandles.add(h);}else if(!op.target){if(type==='POLYLINE'||type==='INSERT'&&block.some(r=>r.code===66&&Number(r.value)===1))skipSequence=true;}if(layerRecord||!op.target)continue;block=block.map(r=>r===nameRecord?{...r,value:utf(op.target!)}:r);}
 if(layerRecord&&op.type==='visible'){const entry=Object.entries(op.values).find(([n])=>matches(n));if(entry){const visible=entry[1];block=block.map(r=>r.code===62?{...r,value:String((visible?1:-1)*Math.abs(Number(r.value)||7))}:r.code===70?{...r,value:String(Number(r.value)&~1)}:r);}}
 }
 out.push(block);
 }
 blocks=out.map(b=>b.filter(r=>r.code!==331||!removedHandles.has(r.value.trim())));
 }
 // LAYER table counts are advisory, but keep them consistent after deletions.
 for(let i=0;i<blocks.length;i++)if(blocks[i][0]?.value.trim()==='TABLE'&&blocks[i].some(r=>r.code===2&&r.value.trim()==='LAYER')){let count=0;for(let j=i+1;j<blocks.length&&blocks[j][0]?.value.trim()!=='ENDTAB';j++)if(blocks[j][0]?.value.trim()==='LAYER')count++;blocks[i]=blocks[i].map(r=>r.code===70?{...r,value:String(count)}:r);}
 return Uint8Array.from(blocks.flat().flatMap(r=>[String(r.code),r.value]).join('\n')+'\n',c=>c.charCodeAt(0));
}
