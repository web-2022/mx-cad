import {test} from 'node:test';
import assert from 'node:assert/strict';
import {terrain} from '../src/terrain.ts';
const curves=[0,10,20].map(y=>({closed:false,points:[{x:350000,y:8400000+y,z:4500+y},{x:350010,y:8400000+y,z:4500+y}]}));
test('TIN preserves large original coordinates and writes a DXF polyface with source units',()=>{const original=JSON.stringify(curves),r=terrain(curves,0,6);assert.equal(r.vertices,6);assert.equal(r.triangles,4);assert.match(r.dxf,/\$INSUNITS\n70\n6/);assert.match(r.dxf,/350000/);assert.match(r.dxf,/8400020/);assert.match(r.dxf,/POLYLINE\n8\nVG_SUPERFICIE/);assert.equal(JSON.stringify(curves),original);});
test('flat or conflicting elevations are rejected',()=>{assert.throws(()=>terrain(curves.map(c=>({...c,points:c.points.map(p=>({...p,z:0}))}))),/elevaciones/);assert.throws(()=>terrain([...curves,{closed:false,points:curves[0].points.map(p=>({...p,z:4999}))}]),/posición XY|tres vértices|elevaciones/);});
test('crossed contours are rejected before triangulation',()=>{assert.throws(()=>terrain([{closed:false,points:[{x:0,y:0,z:1},{x:10,y:10,z:1}]},{closed:false,points:[{x:0,y:10,z:2},{x:10,y:0,z:2}]}]),/cruzadas/);});
test('long-edge removal is explicit and rejects an empty result',()=>{assert.throws(()=>terrain(curves,1),/No se generan/);const r=terrain(curves,15);assert.ok(r.removed>0||r.triangles===4);});
