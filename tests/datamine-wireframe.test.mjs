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

for(const w of [4,8])for(const endian of ['LE','BE']){
 test(`DM ${w*8} ${endian}: varias páginas, campos reordenados y nombres mixtos`,async()=>{
  function pages(name,fields,rows){
   const capacity=Math.floor(508/fields.length),pages=Math.ceil(rows.length/capacity)+1;
   const data=Buffer.alloc(512*w*pages);
   const put=(i,n)=>data['write'+(w===8?'Double':'Float')+endian](n,i*w);
   [w===8?456789:987654,fields.length,pages,(rows.length-1)%capacity+1].forEach((v,i)=>put(24+i,v));
   fields.forEach((field,i)=>{
    const start=28+i*7;
    data.write(field.slice(0,4),start*w);
    data.write(field.slice(4),(start+1)*w);
    data.write('N',(start+2)*w);
    put(start+3,i+1);put(start+4,1);
   });
   rows.forEach((row,i)=>row.forEach((n,j)=>put((1+Math.floor(i/capacity))*512+i%capacity*fields.length+j,n)));
   return new File([data],name);
  }
  const pt=pages('Zona Norte.PT',['ZP','PID','YP','XP'],Array.from({length:260},(_,i)=>[i%5,1000-i,i*i,-i-10]));
  const tr=pages('zona norte.tr',['PID3','COLOUR','PID2','TRIANGLE','PID1'],Array.from({length:258},(_,i)=>[998-i,29,999-i,i+1,1000-i]));
  const [file]=await importWireframes([tr,pt]);
  const surface=await readSurface(file,()=>{});
  assert.equal(surface.report.triangles,258);
  assert.deepEqual(surface.report.bounds.max,[-10,259**2,4]);
  const [packed]=await importWireframes([new File([tr],'Zona_TR.dm'),new File([pt],'zona_pt.DM')]);
  const indexed=await indexedSurface(packed,()=>{});
  assert.deepEqual(indexed.report.bounds,surface.report.bounds);
  assert.deepEqual([...indexed.result.meshes[0].indices.slice(-3)],[257,258,259]);
 });
}

test('separa pares, conserva otros archivos y rechaza ambigüedades',async()=>{
 const pt=name=>new File(['PID;XP;YP;ZP\n1;0;0;0\n2;1;0;0\n3;0;1;0'],name);
 const tr=name=>new File(['PID1\tPID2\tPID3\n1\t2\t3'],name);
 const other=new File([],'base.dwg');
 const files=await importWireframes([tr('a.tr'),pt('b.pt'),other,tr('B.TR'),pt('A.PT')]);
 assert.deepEqual(files.map(f=>f.name),['base.dwg','a.tr.dxf','B.TR.dxf']);
 await assert.rejects(importWireframes([pt('a.pt'),pt('A.PT'),tr('a.tr')]),/duplicado/);
 await assert.rejects(importWireframes([pt('a.pt'),tr('b.tr')]),/Selecciona juntos/);
});

test('un DM de malla suelto indica el acompañante sin confundir modelos de bloques',async()=>{
 const pt=dm('minapt.dm',['PID','XP','YP','ZP'],[[1,2,3,4]],8);
 const tr=dm('minaTR.DM',['PID1','PID2','PID3'],[[1,2,3]],4);
 await assert.rejects(importWireframes([pt]),/Selecciona juntos minapt.dm y minatr.dm/);
 await assert.rejects(importWireframes([tr]),/Selecciona juntos minaTR.DM y minapt.dm/);
 const block=dm('concept.dm',['XC','YC','ZC'],[[1,2,3]],8);
 assert.equal((await importWireframes([block]))[0],block);
});
