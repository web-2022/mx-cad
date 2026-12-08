import {test} from 'node:test';
import assert from 'node:assert/strict';
import {terrain} from '../src/terrain.ts';
const curves=[0,10,20].map(y=>({closed:false,points:[{x:350000,y:8400000+y,z:4500+y},{x:350010,y:8400000+y,z:4500+y}]}));
test('TIN preserves large original coordinates and writes a DXF polyface with source units',()=>{const original=JSON.stringify(curves),r=terrain(curves,0,6);assert.equal(r.vertices,6);assert.equal(r.triangles,4);assert.match(r.dxf,/\$INSUNITS\n70\n6/);assert.match(r.dxf,/350000/);assert.match(r.dxf,/8400020/);assert.match(r.dxf,/POLYLINE\n5\n[0-9A-F]+\n8\nVG_SUPERFICIE/);assert.equal(JSON.stringify(curves),original);});
test('flat or conflicting elevations are rejected',()=>{assert.throws(()=>terrain(curves.map(c=>({...c,points:c.points.map(p=>({...p,z:0}))}))),/elevaciones/);assert.throws(()=>terrain([...curves,{closed:false,points:curves[0].points.map(p=>({...p,z:4999}))}]),/posición XY|tres vértices|elevaciones/);});
test('crossed contours are rejected before triangulation',()=>{assert.throws(()=>terrain([{closed:false,points:[{x:0,y:0,z:1},{x:10,y:10,z:1}]},{closed:false,points:[{x:0,y:10,z:2},{x:10,y:0,z:2}]}]),/cruzadas/);});
test('long-edge removal is explicit and rejects an empty result',()=>{assert.throws(()=>terrain(curves,1),/No se generan/);const r=terrain(curves,15);assert.ok(r.removed>0||r.triangles===4);});
test('more than 100k vertices with vertical contours retain every vertex and split DXF meshes safely',{timeout:120000},()=>{
 const curves=Array.from({length:301},(_,j)=>({closed:false,points:Array.from({length:400},(_,i)=>({x:350000+j*2,y:8400000+i*2,z:4500+j}))}));
 const stages=[],r=terrain(curves,0,6,s=>stages.push(s));
 assert.equal(r.vertices,120400);assert.equal(r.triangles,239400);assert.equal(r.rejected,0);assert.equal(r.removed,0);assert.ok(stages.some(s=>s.includes('Triangulando')));
 assert.ok(r.dxf.split('\nPOLYLINE\n').length>2);
 const lines=r.dxf.trimEnd().split('\n');let vertices=0,faces=0,maxIndex=0,unique=new Set();
 for(let i=0;i<lines.length;){const type=lines[i+1];if(lines[i]!=='0'){i+=2;continue;}i+=2;const values=new Map();while(i<lines.length&&lines[i]!=='0'){values.set(Number(lines[i]),lines[i+1]);i+=2;}
  if(type==='POLYLINE'){if(vertices){assert.ok(vertices<=32000);assert.ok(maxIndex<=vertices);}vertices=0;maxIndex=0;}
  if(type==='VERTEX'&&values.get(70)==='192'){vertices++;unique.add([values.get(10),values.get(20),values.get(30)].join(','));}
  if(type==='VERTEX'&&values.get(70)==='128'){faces++;for(const code of [71,72,73])maxIndex=Math.max(maxIndex,Number(values.get(code)));}
 }
 assert.equal(unique.size,120400);assert.equal(faces,239400);assert.ok(maxIndex<=vertices);assert.ok(unique.has('350600,8400798,4800'));
});
