import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readMsr,msrDxf} from '../src/msr.ts';

// Synthetic Galaxy resource with two independent local index spaces.
function fixture({missing=false,badIndex=false}={}){
 const parts=[];
 let size=0;
 function record(data){
  const at=size;
  assert.ok(data.length<255);
  parts.push(Buffer.from([17,data.length+1]),data);
  size+=data.length+2;
  return at;
 }
 const n=v=>v>255?[2,v>>>8,v&255]:[1,v];
 const scalar=(...v)=>Buffer.from(v.flatMap(n));
 const packed=(...v)=>record(Buffer.from([5,...v.flatMap(x=>[0,0,x>>>8,x&255])]));
 const header=Buffer.alloc(20);header.set([208,11,237,0,0]);record(header);
 const origin=Buffer.alloc(24);
 [1000,2000,3000].forEach((v,i)=>origin.writeDoubleLE(v,i*8));
 const base=record(origin);
 const points=()=>{const b=Buffer.alloc(36);[1,2,3,4,5,6,7,8,10].forEach((v,i)=>b.writeFloatLE(v,4*i));return record(b);};
 const faces=()=>{const b=Buffer.alloc(16);[3,0,1,badIndex?3:2].forEach((v,i)=>b.writeUInt32LE(v,4*i));return record(b);};
 const p=packed(points(),points()),f=missing?packed(faces()):packed(faces(),faces());
 const strings=['version','2.02.00','dorigin','##3d','shellpoints','shellfaces','123','markers','polygon','polyline'];
 const names=record(Buffer.concat([scalar(1,0,strings.length,12,32),...strings.flatMap((s,i)=>[scalar(i+1,s.length),Buffer.from(s)])]));
 const schema=[[[1,3]],[[3,10],[4,11]],[[5,11],[6,11],[7,11]],[[8,11],[9,11],[10,11]]];
 const schemas=record(Buffer.concat([scalar(1,0,5,4),...schema.map((props,i)=>Buffer.concat([scalar(i+1,props.length,1),...props.flatMap(([key,type])=>[scalar(key),Buffer.from([type])])]))]));
 const resources=[[257,0,packed(2)],[513,1,packed(base,3)],[769,2,packed(4,5,6)],[2562,3,p],[2562,3,f],[1025,3,packed(7,8,9)],[2562,6,packed(points())],[2562,6,packed(points())],[2562,6,packed(points())]];
 const values=record(scalar(1,0,resources.length,3,...resources.flat()));
 const root=record(scalar(1,0,names,schemas,values));
 header[5]=0x64;header[10]=4;header.writeUInt32BE(root,11);
 return Buffer.concat(parts);
}
test('mixed MSR preserves local topology, coordinates, curves and separate markers',()=>{
 const model=readMsr(fixture());
 assert.equal(model.meshes.length,2);
 assert.deepEqual([...model.meshes[1].indices],[0,1,2]);
 assert.deepEqual([...model.meshes[0].positions.slice(0,3)],[1001,2003,3002]);
 assert.deepEqual(model.curves.map(c=>c.closed),[true,false]);
 assert.equal(msrDxf(model).match(/\nPOINT\n/g).length,3);
});
test('mismatched shells and invalid local indices cannot produce a partial model',()=>{
 assert.throws(()=>readMsr(fixture({missing:true})),/listas de mallas/);
 assert.throws(()=>readMsr(fixture({badIndex:true})),/índice/);
});
