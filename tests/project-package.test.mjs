import {test} from 'node:test';
import assert from 'node:assert/strict';
import {loadPackage,savePackage} from '../src/project-data.ts';

const entry=(file,id='model')=>({id,file,companions:[],resources:[],visible:true,opacity:.7,state:{view:{zoom:2}}});
const ignore=()=>{};
const save=(files,linked=false)=>savePackage(linked,ignore,files,'model',false,false,null,{measurements:{assignments:{model:'m'}}});
const load=(body,files=[])=>loadPackage(new File([body],'test.mxproject'),async()=>files,ignore);

test('portable binary round trip, shared resources, corruption and truncation',async()=>{
 const file=new File([new Uint8Array(16*1024**2),'end'],'surface.dxf');
 const e=entry(file);
 e.resources=[file];
 const body=await save([e]);
 assert.ok(body instanceof Blob&&body.size<file.size+4096);
 const {entries:[restored],ui}=await load(body);
 assert.equal(restored.file,restored.resources[0]);
 assert.equal(await restored.file.slice(-3).text(),'end');
 assert.equal(ui.measurements.assignments.model,'m');
 await assert.rejects(load(body.slice(0,-1)),/Tamaño/);
 await assert.rejects(load(new Blob([body.slice(0,-1),'x'])),/contenido/);
});
test('linked files match by name, size and content even with identical names',async()=>{
 const a=new File(['AB'],'model.dxf'),b=new File(['CD'],'model.dxf');
 const data=await save([entry(a),entry(b,'other')],true);
 await assert.rejects(load(data,[b]),/contenido/);
 const project=await load(data,[b,a]);
 assert.equal(project.linked,true);
 assert.equal(project.entries[0].file,a);
 assert.equal(project.entries[1].file,b);
 assert.equal(project.entries[1].state.view.zoom,2);
});
test('small portable files stay compatible and invalid size is rejected before reading',async()=>{
 const legacy=await save([entry(new File(['ok'],'sample.dxf'))]);
 assert.equal(JSON.parse(legacy).version,2);
 assert.equal((await load(legacy)).linked,false);
 await assert.rejects(save([entry({size:Number.MAX_SAFE_INTEGER+1})]),/Tamaño/);
});

test('proyectos con más de mil modelos conservan archivos y modelo activo',async()=>{
 const entries=Array.from({length:1001},(_,i)=>entry(new File(['hello'],'file'+i+'.dm'),i?String(i):'model'));
 entries[800].dmPrimary=true;
 const restored=await load(await save(entries));
 assert.equal(restored.entries.length,1001);
 assert.equal(restored.entries[800].dmPrimary,true);
 assert.equal(restored.entries.at(-1).file.name,'file1000.dm');
});
