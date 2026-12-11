// Entirely synthetic resource tables, deliberately shuffled fragments and split floats/indices.
export function fragmentedMsr({large=false,missing=false,badIndex=false,free=false,architecture=0,unknownVersion=false}={}){
 const n=v=>{let w=0;for(let t=v;t;t=Math.floor(t/256))w++;return[w,...Array.from({length:w},(_,i)=>Math.floor(v/256**(w-i-1))&255)];},scalar=(...v)=>Buffer.from(v.flatMap(n));
 let size=0;const parts=[],offset={};const add=(name,data,live=true)=>{let w=1;while(data.length+w>=256**w)w++;offset[name]=size;const record=Buffer.concat([Buffer.from([(live?16:0)+w,...Array.from({length:w},(_,i)=>Math.floor((data.length+w)/256**(w-i-1))&255)]),data]);parts.push(record);size+=record.length;return offset[name];};
 const packed=values=>Buffer.from([5,...values.flatMap(v=>[v>>>24,(v>>>16)&255,(v>>>8)&255,v&255])]);
 const header=Buffer.alloc(20);header.set([0xd0,0x0b,0xed,0,0]);add('header',header);add('architecture',Buffer.from([2,0x54,0x89,0x67]));
 const origin=Buffer.alloc(24);[500000,9000000,1500].forEach((v,i)=>origin.writeDoubleLE(v,i*8));add('origin',origin);
 const side=large?225:2,points=Buffer.alloc(side*side*12);for(let y=0;y<side;y++)for(let x=0;x<side;x++){const i=(y*side+x)*12;[large?x:x*10,large?y*.1:y*5,large?y:y*10].forEach((v,k)=>points.writeFloatLE(v,i+k*4));}
 const faceCount=(side-1)*(side-1)*2,faces=Buffer.alloc(faceCount*16);let face=0;for(let y=0;y<side-1;y++)for(let x=0;x<side-1;x++){const a=y*side+x;for(const triangle of [[a,a+1,badIndex?999999:a+side],[a+1,a+side+1,a+side]]){[3,...triangle].forEach((v,j)=>faces.writeUInt32LE(v,face*16+j*4));face++;}}
 const count=12,keys=Array.from({length:count},(_,i)=>i).sort((a,b)=>String(a).localeCompare(String(b),'en'));
 for(let j=count-1;j>=0;j--){add('p'+j,points.subarray(Math.floor(j*points.length/count),Math.floor((j+1)*points.length/count)),!(free&&j===3));add('f'+j,faces.subarray(Math.floor(j*faces.length/count),Math.floor((j+1)*faces.length/count)));}
 add('orphan',Buffer.alloc(36,123)); // An unreferenced, live buffer is never geometry.
 add('rootData',packed([2,8,22,...(unknownVersion?[25]:[])]));add('geoData',packed([3,offset.origin,architecture]));add('meshData',Buffer.from([0x22,0x54,0])); // 4,5,0: low-nibble first; 12 valid bits.
 add('pointList',Buffer.from([0x22,0xf6]));add('faceList',Buffer.from([0x22,0xa7])); // one reference each; upper nibble is padding.
 add('pointDict',packed(keys.filter(k=>!missing||k!==10).map(k=>offset['p'+k])));add('faceDict',packed(keys.map(k=>offset['f'+k])));
 add('attrs',packed([9]));const rgb=Buffer.alloc(13);rgb[0]=5;[.2,.4,.6].forEach((v,i)=>rgb.writeFloatBE(v,1+i*4));add('color',rgb);
 const names=['HComp','HAttr','Tag','##3d','dorigin','*Large_Surface_Point_List','*Large_Surface_Face_List','*Texture_Siro_Flag','facecolor',...keys.map(String),'Synthetic surface','architecture','version','9.99.99'];
 add('strings',Buffer.concat([scalar(1,0,names.length,names.length+1,32),...names.map((name,i)=>Buffer.concat([scalar(i+1,name.length),Buffer.from(name)]))]));
 const schemas=[[1,[[1,11],[2,11],[3,3],...(unknownVersion?[[24,3]]:[])]],[2,[[4,11],[5,10],[23,9]]],[3,[[6,11],[7,11],[8,4]]],[4,keys.filter(k=>!missing||k!==10).map(k=>[10+keys.indexOf(k),10])],[5,keys.map((k,i)=>[10+i,10])],[6,[[9,11]]]];
 add('schemas',Buffer.concat([scalar(1,0,7,schemas.length),...schemas.map(([id,props])=>Buffer.concat([scalar(id,props.length,1),...props.flatMap(([key,type])=>[scalar(key),Buffer.from([type])])]))]));
 add('values',scalar(1,0,9,3,...[[0x101,0,'rootData'],[0x201,1,'geoData'],[0x301,2,'meshData'],[0xb02,3,'pointList'],[0xb02,3,'faceList'],[0x401,4,'pointDict'],[0x501,5,'faceDict'],[0x601,1,'attrs'],[0x602,8,'color']].flatMap(([key,parent,name])=>[key,parent,offset[name]])));
 add('root',scalar(1,0,offset.strings,offset.schemas,offset.values));const bytes=Buffer.concat(parts);Buffer.from([0,offset.root,0].flatMap(v=>[4,v>>>24,(v>>>16)&255,(v>>>8)&255,v&255])).copy(bytes,7);return bytes;
}
