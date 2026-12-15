import {test} from 'node:test';
import assert from 'node:assert/strict';
import {importWireframes} from '../src/datamine-wireframe.ts';
import {readSurface} from '../src/dxf-surface.ts';

function dm(name,fields,rows,w){
 const b=Buffer.alloc(1024*w);
 const num=(i,n)=>w===8?b.writeDoubleLE(n,i*w):b.writeFloatLE(n,i*w);
 [w===8?456789:987654,fields.length,2,rows.length].forEach((n,i)=>num(24+i,n));
 fields.forEach((f,i)=>{
  const offset=28+i*7;
  b.write(f,offset*w);b.write('N',(offset+2)*w);
  num(offset+3,i+1);num(offset+4,1);
 });
 rows.flat().forEach((v,i)=>num(512+i,v));
 return new File([b],name);
}
for(const w of [4,8])test('Datamine '+w*8+' bits, tetraedro cerrado con PID no consecutivos',async()=>{
 const pt=dm('Mina.PT',['PID','XP','YP','ZP'],[[9,1,0,0],[2,0,0,0],[7,0,1,0],[3,0,0,2]],w);
 const tr=dm('mina.tr',['PID1','PID2','PID3'],[[2,7,9],[2,9,3],[2,3,7],[9,7,3]],w);
 const [file]=await importWireframes([tr,pt]);
 const {report,result}=await readSurface(file,()=>{});
 assert.equal(report.triangles,4);
 assert.deepEqual(report.bounds.max,[1,1,2]);
 assert.deepEqual([...result.meshes[0].positions.slice(0,9)],[0,0,0,0,1,0,1,0,0]);
});
test('superficie abierta de texto y errores de referencia',async()=>{
 const pt=new File(['PID,XP,YP,ZP\n1,10,0,0\n2,0,2,0\n3,0,0,3'],'a.pt');
 const tr=n=>new File(['PID1 PID2 PID3\n1 2 '+n],'a.tr');
 const [file]=await importWireframes([pt,tr(3)]);
 assert.equal((await readSurface(file,()=>{})).report.triangles,1);
 await assert.rejects(importWireframes([tr(3)]),/Selecciona juntos/);
 await assert.rejects(importWireframes([pt,tr(4)]),/PID 4 ausente/);
});

import {indexedSurface} from '../src/datamine-indexed.ts';
import {zipSync} from 'fflate';
test('par pt.dm/tr.dm suelto o comprimido conserva índices y coordenadas',async()=>{
 const pt=dm('terrainpt.dm',['PID','XP','YP','ZP'],[[7,1,0,0],[1,0,0,0],[3,0,1,0]],8);
 const tr=dm('terraintr.dm',['TRIANGLE','PID1','PID2','PID3','COLOUR'],[[1,1,3,7,29]],8);
 const [packed]=await importWireframes([pt,tr]);
 const zip=new File([zipSync({[pt.name]:new Uint8Array(await pt.arrayBuffer()),[tr.name]:new Uint8Array(await tr.arrayBuffer())})],'terrain.zip');
 for(const file of [packed,zip]){
  const {result,report}=await indexedSurface(file,()=>{});
  assert.deepEqual([...result.meshes[0].indices],[1,2,0]);
  assert.deepEqual(report.bounds.max,[1,1,0]);
 }
});
