// Synthetic resource framing and mesh; contains no user mining data.
export function msrFixture({polygon=false,badIndex=false,freeTail=false,flat=false,zeroPadding=false}={}){
 const record=(data,allocated=true)=>{const width=data.length+1<256?1:2,size=data.length+width;return Buffer.concat([Buffer.from([(allocated?16:0)+width,...(width===1?[size]:[size>>8,size&255])]),data]);};
 const header=Buffer.alloc(20);header.set([0xd0,0x0b,0xed,0,0,4]);
 const origin=Buffer.alloc(24);[500000,9000000,1500].forEach((v,i)=>origin.writeDoubleLE(v,i*8));
 const points=Buffer.alloc(48);[0,0,0,10,0,0,0,5,10,10,5,10].forEach((v,i)=>points.writeFloatLE(flat&&i%3===1?0:v,i*4));
 const faces=Buffer.alloc(32);[3,0,1,2,3,1,3,badIndex?999:2].forEach((v,i)=>faces.writeUInt32LE(v,i*4));
 const bytes=Buffer.concat([record(header),record(Buffer.from([0x02,0x54,0x89,0x67])),record(Buffer.from(polygon?'polygon polyline':'Point_List Face_List dorigin')),record(origin),...(zeroPadding?[Buffer.from([0,0,0])]:[]),record(points),record(Buffer.alloc(16,123),false),record(faces)]);
 if(!freeTail)return bytes;
 const size=Math.ceil((bytes.length+4)/1024)*1024-bytes.length-1;return Buffer.concat([bytes,Buffer.from([2,size>>8,size&255])]);
}
