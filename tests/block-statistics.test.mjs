import {test} from 'node:test';
import assert from 'node:assert/strict';
import {FieldStatistics,localStatistics} from '../src/block-statistics.ts';
import {dmStatistics} from '../src/datamine-sectors.ts';
import {readDatamine} from '../src/datamine-reader.ts';
import {makeDm} from '../scripts/block-fixture.mjs';

test('estadística poblacional estable y valores ausentes',()=>{
 const s=new FieldStatistics(true);
 for(const v of [1e10+1,1e10+3,NaN,null,Infinity])s.add(v);
 assert.deepEqual(s.result().numbers,{min:1e10+1,max:1e10+3,sum:2e10+4,mean:1e10+2,deviation:1});
 assert.equal(s.result().missing,3);
});
test('frecuencias sin blancos y sin valores nulos',()=>{
 const s=new FieldStatistics(false);
 for(const v of ['A','B','B','   ',null])s.add(v);
 assert.deepEqual(s.result().categories,[['B',2],['A',1]]);
 assert.equal(s.result().missing,2);
});
test('recorrido DM por lotes coincide con los registros originales y el filtro',async()=>{
 const bytes=makeDm({rows:85000});
 const file=new Blob([bytes]);
 const model=readDatamine(await file.arrayBuffer());
 const all=await dmStatistics(file,'AU');
 assert.deepEqual(all,localStatistics(model,'AU'));
 assert.equal(all.valid,84999);
 assert.equal(all.missing,1);
 const filtered=await dmStatistics(file,'AU',{join:'AND',children:[{field:'ZONE',op:'=',value:'2'}]});
 assert.equal(filtered.valid,42500);
 assert.equal(filtered.numbers.mean,42501);
 assert.deepEqual((await dmStatistics(file,'ZONE')).categories,[['1',42500],['2',42500]]);
 assert.equal(localStatistics(model,'AU',[]).numbers,undefined);
});

test('la tabla conserva todos los campos, con filtros y sin coincidencias',async()=>{
 const {dmStatisticsTable}=await import('../src/datamine-sectors.ts');
 const file=new Blob([makeDm({rows:85000,rotated:true})]);
 const model=readDatamine(await file.arrayBuffer());
 const filter={join:'AND',children:[{field:'ZONE',op:'=',value:'2'}]};
 const rows=await dmStatisticsTable(file,filter);
 assert.deepEqual(rows.map(r=>r.name),model.columns.map(c=>c.name));
 const selected=Array.from({length:42500},(_,i)=>2*i+1);
 for(const {name,unit,...stats} of rows)assert.deepEqual(stats,localStatistics(model,name,selected));
 filter.children[0].value='x';
 const empty=await dmStatisticsTable(file,filter);
 assert.equal(empty.length,rows.length);
 assert.ok(empty.every(r=>!r.valid&&!r.missing&&!r.numbers));
});
