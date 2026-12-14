// Synthetic, referenced resource directory. No mining data is included.
export function msrCurvesFixture({badPointer=false,wrongParent=false,freePoints=false,cycle=false,rotated=false,fieldBytes=4,localPlane=false,offPlane=false}={}){
 const n=v=>{let w=0;for(let t=v;t;t=Math.floor(t/256))w++;return [w,...Array.from({length:w},(_,i)=>Math.floor(v/256**(w-1-i))&255)];};
 const scalar=(...values)=>Buffer.from(values.flatMap(n));let size=0;const parts=[],offsets={};
 const add=(name,data,allocated=true)=>{offsets[name]=size;const width=data.length+1<256?1:2;const r=Buffer.concat([Buffer.from([(allocated?16:0)+width,...(width===1?[data.length+width]:[(data.length+width)>>8,(data.length+width)&255])]),data]);parts.push(r);size+=r.length;return offsets[name];};
 const packed=values=>Buffer.from([3+Math.log2(fieldBytes),...values.flatMap(v=>Array.from({length:fieldBytes},(_,i)=>Math.floor(v/256**(fieldBytes-1-i))&255))]);
 const header=Buffer.alloc(20);header.set([0xd0,0x0b,0xed,0,0]);add('header',header);add('architecture',Buffer.from([2,0x54,0x89,0x67]));
 const origin=Buffer.alloc(24);[500000,9000000,1500].forEach((v,i)=>origin.writeDoubleLE(v,i*8));add('origin',origin);
 const points=Buffer.alloc(36);[1,0,2,3,0,4,5,0,6].forEach((v,i)=>points.writeFloatLE(localPlane&&i%3===1?(offPlane?124:123.61):v,i*4));add('closed',points,!freePoints);add('unused',Buffer.alloc(48,123));add('open',points);
 add('label',Buffer.from([3,...Buffer.from(localPlane?'label=Plan 1623.61':'Bench')]));const plane=Buffer.alloc(32);plane.writeDoubleLE(rotated?1:0,0);plane.writeDoubleLE(1,16);plane.writeDoubleLE(-1500,24);add('plane',plane);
 // Resources: 1=geometry root, 2=curve dict, 3=closed list, 4=open list.
 add('geometry',packed([offsets.origin,cycle?1:2]));add('curves',packed(localPlane?[offsets.label,3,4]:[offsets.label,offsets.plane,3,4]));
 add('closedList',packed([badPointer?123456:offsets.closed]));add('openList',packed([offsets.open]));
 const names=['dorigin','##pln_eqn: synthetic','*Filter_Label','*WorldPlane','polygon','polyline'];
 if(localPlane){names[1]='##pln_eqn: 0.00000 1.00000 0.00000 -123.61000';names[2]='options';}
 add('strings',Buffer.concat([scalar(1,0,names.length,names.length+1,30),...names.map((name,i)=>Buffer.concat([scalar(i+1,name.length),Buffer.from(name)]))]));
 add('schemas',Buffer.concat([scalar(1,0,3,2),scalar(1,2,1),scalar(1),Buffer.from([10]),scalar(2),Buffer.from([11]),scalar(2,localPlane?3:4,1),...[[3,7],[4,10],[5,11],[6,11]].filter(([id])=>!localPlane||id!==4).flatMap(([id,type])=>[scalar(id),Buffer.from([type])])]));
 add('values',scalar(1,0,4,3,0x101,0,offsets.geometry,0x201,1,offsets.curves,0xa02,wrongParent?1:2,offsets.closedList,0xa02,2,offsets.openList));
 add('root',scalar(1,0,offsets.strings,offsets.schemas,offsets.values));const result=Buffer.concat(parts);const pointers=Buffer.from([0,offsets.root,0].flatMap(v=>[4,v>>>24,(v>>>16)&255,(v>>>8)&255,v&255]));pointers.copy(result,2+5);if(localPlane)result[7]=0x14;return result;
}
