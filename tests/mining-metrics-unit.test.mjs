import {test} from 'node:test';
import assert from 'node:assert/strict';
import {azimuth,gradient,segmentInfo,polylineSummary,vertexInfo,surfaceSummary,pairInfo,planArea,formatLength,formatCoordinate,formatSlope} from '../src/mining-metrics.ts';
const close=(a,b,e=1e-9)=>assert.ok(Math.abs(a-b)<e,`${a} ≠ ${b}`);
test('rampa: segmento (0,0,0)→(100,0,-12)',()=>{
  const s=segmentInfo([{x:0,y:0,z:0},{x:100,y:0,z:-12}],0,false);
  close(s.horizontal,100);close(s.length3d,Math.hypot(100,12));close(s.rise,-12);
  close(s.slope.percent,-12);close(s.azimuth,90);
  assert.equal(formatLength(s.horizontal),'100.000');assert.equal(formatSlope(s.slope),'-12.00 % · -6.84°');
});
test('azimut desde el norte en sentido horario',()=>{
  const o={x:0,y:0};
  close(azimuth(o,{x:0,y:1}),0);close(azimuth(o,{x:1,y:0}),90);close(azimuth(o,{x:0,y:-1}),180);close(azimuth(o,{x:-1,y:0}),270);close(azimuth(o,{x:1,y:1}),45);
  assert.equal(azimuth(o,{x:0,y:0,z:5}),undefined);assert.equal(gradient(o,{x:0,y:0,z:5}),undefined);
});
test('cuadrado 10×10 en coordenadas UTM',()=>{
  const p=[{x:500000,y:9000000,z:3500},{x:500010,y:9000000,z:3500},{x:500010,y:9000010,z:3500},{x:500000,y:9000010,z:3500}];
  const s=polylineSummary(p,true);assert.equal(formatLength(s.area),'100.000');close(s.perimeter,40);close(planArea(p),100);
  assert.equal(formatCoordinate(9000010),'9000010.000');
});
test('polilínea abierta: longitudes, cotas y pendiente promedio',()=>{
  const p=[{x:0,y:0,z:100},{x:30,y:40,z:95},{x:30,y:40+50,z:90}];
  const s=polylineSummary(p,false);close(s.length2d,100);close(s.zMin,90);close(s.zMax,100);close(s.rise,-10);close(s.averageSlope.percent,-10);
  const v=vertexInfo(p,1,false);close(v.chainage2d,50);close(v.previous.slope.percent,-10);close(v.next.slope.percent,-10);close(v.next.azimuth,0);
  assert.equal(vertexInfo(p,0,false).previous,undefined);assert.equal(vertexInfo(p,2,false).next,undefined);
  assert.equal(vertexInfo(p,0,true).previous.index,2);
});
test('superficie: área en planta, área 3D y extensión',()=>{
  const points=[{x:0,y:0,z:0},{x:10,y:0,z:0},{x:10,y:10,z:10},{x:0,y:10,z:10}];
  const s=surfaceSummary(points,[0,1,2,0,2,3]);
  assert.equal(s.triangles,2);assert.equal(s.vertices,4);close(s.planArea,100);close(s.area3d,10*Math.hypot(10,10));close(s.max.z,10);
});
test('dos puntos',()=>{const r=pairInfo({x:0,y:0,z:0},{x:3,y:4,z:12});close(r.horizontal,5);close(r.length3d,13);close(r.slope.percent,240);});
