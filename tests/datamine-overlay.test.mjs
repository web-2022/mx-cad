import {test} from 'node:test';
import assert from 'node:assert/strict';
import {SceneLayer} from '../src/scene-layer.ts';
import {datamineScene} from '../src/datamine-overlay.ts';

const entry=name=>({id:name,file:{name},visible:true,opacity:.55});
test('identifica la topografía y el modelo independientemente del orden',()=>{
 const blocks=entry('Modelo.DM');
 for(const name of ['Topo.zip','relieve.dmwf']){
  const terrain=entry(name);
  for(const entries of [[blocks,terrain],[terrain,blocks]])
   assert.deepEqual(datamineScene(entries),{others:[terrain],blocks});
  assert.equal(datamineScene([terrain,terrain]),undefined);
  assert.equal(datamineScene([terrain,blocks,entry('segundo.dm')]).others.length,2);
 }
 assert.equal(datamineScene([blocks,entry('mineral.dm')]),undefined);
});

test('malla indexada conserva coordenadas al cambiar de sector y admite transparencia',()=>{
 const positions=new Float64Array([341000,8766700.125,4390,341001,8766700,4391,341000,8766701,4392]);
 const indices=new Uint32Array([0,1,2]);
 const layer=new SceneLayer(entry('topo.zip'),[0,0,0],'#ffffff');
 layer.native({origin:[341000,8766700,4391],curves:[],meshes:[{positions,indices}]});
 layer.style(undefined,.55);
 assert.equal(layer.meshes[0].geometry.index.array,indices);
 for(const origin of [[343000,8768200,4600],[344000,8767000,4500]]){
  layer.align(origin);
  const local=layer.meshes[0].geometry.attributes.position.array;
  const translation=layer.group.position.toArray();
  assert.deepEqual(Array.from(local,(v,i)=>v+translation[i%3]+origin[i%3]),[...positions]);
  assert.equal(layer.bounds().min.z,4390-origin[2]);
 }
 assert.equal(layer.meshes[0].material.opacity,.55);
 layer.style('#ff0000',1);
 assert.equal(layer.meshes[0].material.transparent,false);
 assert.equal(layer.meshes[0].material.depthWrite,true);
 layer.dispose();
});
