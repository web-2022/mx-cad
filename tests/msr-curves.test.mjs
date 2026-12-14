import {test}from 'node:test';import assert from 'node:assert/strict';import {readMsr,msrDxf}from '../src/msr.ts';import {msrCurvesFixture}from './msr-curves-fixture.mjs';
test('referenced native curves retain coordinates, order, labels and explicit closure',()=>{const bytes=msrCurvesFixture(),before=Buffer.from(bytes),r=readMsr(bytes);assert.equal(r.meshes.length,0);assert.equal(r.curves.length,2);assert.deepEqual(r.curves.map(c=>c.closed),[true,false]);assert.deepEqual([...r.curves[0].positions],[500001,9000002,1500,500003,9000004,1500,500005,9000006,1500]);assert.equal(r.curves[0].name,'Bench');assert.deepEqual(bytes,before);const dxf=msrDxf(r);assert.match(dxf,/70\n9\n/);assert.match(dxf,/70\n8\n/);assert.match(dxf,/Bench/);assert.match(dxf,/9000006/);});
test('curves reject missing/free buffers, false ownership, cycles and unverified plane transforms',()=>{for(const option of ['badPointer','freePoints','wrongParent','cycle','rotated'])assert.throws(()=>readMsr(msrCurvesFixture({[option]:true})),/no compatible/);});

test('curve dictionaries decode byte, word and double-word references consistently',()=>{for(const fieldBytes of [1,2,4]){const r=readMsr(msrCurvesFixture({fieldBytes}));assert.equal(r.curves.length,2);assert.equal(r.curves[0].closed,true);assert.equal(r.curves[1].closed,false);assert.equal(r.curves[0].positions[8],1500);}});

test('0x14 uses local Y-up plane heights and retains the original float32 vertices',()=>{
 const fixture=msrCurvesFixture({localPlane:true,fieldBytes:2});
 const r=readMsr(fixture);
 assert.equal(r.curves.length,2);
 assert.equal(r.curves[1].name,'Plan 1623.61');
 assert.equal(r.curves[1].closed,false);
 assert.deepEqual([...r.curves[1].positions.slice(0,3)],[500001,9000002,1500+Math.fround(123.61)]);
 assert.throws(()=>readMsr(msrCurvesFixture({localPlane:true,offPlane:true})),/fuera del plano/);
 fixture[7]=0x34;
 assert.throws(()=>readMsr(fixture),/perfil binario/);
});
