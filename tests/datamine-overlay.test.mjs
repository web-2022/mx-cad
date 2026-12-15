import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatamineOverlay,dataminePair} from '../src/datamine-overlay.ts';

const entry=name=>({id:name,file:{name},visible:true,opacity:.55});
test('identifica la topografía y el modelo independientemente del orden',()=>{
 const blocks=entry('Modelo.DM');
 for(const name of ['Topo.zip','relieve.dmwf']){
  const terrain=entry(name);
  for(const entries of [[blocks,terrain],[terrain,blocks]])
   assert.deepEqual(dataminePair(entries),{terrain,blocks});
  assert.equal(dataminePair([terrain,terrain]),undefined);
  assert.equal(dataminePair([terrain,blocks,blocks]),undefined);
 }
 assert.equal(dataminePair([blocks,entry('mineral.dm')]),undefined);
});

test('malla indexada conserva coordenadas al cambiar de sector y admite transparencia',()=>{
 const positions=new Float64Array([341000,8766700.125,4390,341001,8766700,4391,341000,8766701,4392]);
 const indices=new Uint32Array([0,1,2]);
 const layer=new DatamineOverlay(entry('topo.zip'),{report:{datamine:true},result:{origin:[341000,8766700,4391],meshes:[{positions,indices}]}});
 assert.equal(layer.mesh.geometry.index.array,indices);
 for(const origin of [[343000,8768200,4600],[344000,8767000,4500]]){
  layer.align(origin);
  const local=layer.mesh.geometry.attributes.position.array;
  const translation=layer.mesh.position.toArray();
  assert.deepEqual(Array.from(local,(v,i)=>v+translation[i%3]+origin[i%3]),[...positions]);
  assert.equal(layer.bounds().min.z,4390-origin[2]);
 }
 assert.equal(layer.mesh.material.opacity,.55);
 layer.style('#ff0000',1);
 assert.equal(layer.mesh.material.transparent,false);
 assert.equal(layer.mesh.material.depthWrite,true);
 layer.dispose();
});
