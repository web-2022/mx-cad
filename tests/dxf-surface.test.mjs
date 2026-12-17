import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readSurface} from '../src/dxf-surface.ts';

const file=(body,end=true)=>new Blob([[0,'SECTION',2,'HEADER',9,'$INSUNITS',70,6,0,'ENDSEC',
    0,'SECTION',2,'ENTITIES',...body,...(end?[0,'ENDSEC',0,'EOF']:[])].join('\r\n')]);
const face=[0,'3DFACE',8,'pit',10,345000.123456,20,5800000,30,-12,11,345001,21,5800000,12,345001,22,5800001];
test('stream across split DXF pairs, retain doubles and triangulate only real quads',async()=>{
    const {report,result}=await readSurface(file([...face,13,345000.123456,23,5800000,33,-12,
        ...face,13,345000,23,5800001,0,'VIEWPORT']),()=>{},7);
    assert.equal(report.records,2);
    assert.equal(report.triangles,3);
    assert.equal(report.units,6);
    assert.equal(result.meshes[0].positions[0],345000.123456);
    assert.deepEqual(report.bounds.min,[345000,5800000,-12]);
    assert.equal(result.meshes[0].indices.length,9);
});
test('leave mixed drawings to CAD and reject truncated geometry',async()=>{
    assert.equal(await readSurface(file([...face,0,'LINE']),()=>{}),undefined);
    await assert.rejects(readSurface(file(face,false),()=>{}),/incompleto/);
    await assert.rejects(readSurface(file([0,'3DFACE',10,1]),()=>{}),/incompletas/);
});
test('keeps more than 2048 separate DXF face groups',async()=>{
    const groups=Array.from({length:2050},(_,i)=>face.map(v=>v==='pit'?'pit'+i:v));
    const surface=await readSurface(file(groups.flat()),()=>{});
    assert.equal(surface.report.triangles,groups.length);
    assert.equal(surface.result.meshes.at(-1).name,'pit2049');
});
