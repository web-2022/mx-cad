import {test} from 'node:test';
import assert from 'node:assert/strict';
import {makeDm} from '../scripts/block-fixture.mjs';
import {readDmSector} from '../src/datamine-sectors.ts';

test('reads the beginning and end of a logical 4 GiB Datamine file by bounded slices',async()=>{
 const page=4096,pages=1048576,perPage=56;
 const bytes=makeDm({rows:perPage});
 bytes.writeDoubleLE(pages,26*8);
 bytes.writeDoubleLE(1,27*8);
 const source={size:page*pages,slice(start,end){
  assert.ok(end-start<4*1024*1024,'reads at most a bounded sector');
  const data=Buffer.alloc(end-start);
  for(let offset=start;offset<end;offset+=page){
   const template=offset===0?bytes.subarray(0,page):bytes.subarray(page);
   template.copy(data,offset-start,0,Math.min(template.length,end-offset));
  }
  return new Blob([data]);
 }};
 const first=await readDmSector(source,{start:0});
 assert.equal(first.total,(pages-2)*perPage+1);
 assert.equal(first.model.count,25000);
 assert.equal(first.next,25000);
 const last=await readDmSector(source,{start:first.total-1});
 assert.equal(last.model.count,1);
 assert.equal(last.next,null);
 assert.deepEqual([...last.model.positions],[500000,9000000,4800]);
});

test('spatial sector filters world coordinates and retains original attributes across DM pages',async()=>{
 const file=new Blob([makeDm({rows:112})]);
 const result=await readDmSector(file,{start:0,bounds:[500550,500570,9000000,9000000,4800,4800]});
 assert.equal(result.total,112);
 assert.equal(result.model.count,3);
 assert.deepEqual([...result.model.columns.find(c=>c.name==='IJK').data],[56,57,58]);
 assert.deepEqual([...result.model.positions].filter((_,i)=>i%3===0),[500550,500560,500570]);
 const empty=await readDmSector(file,{start:0,bounds:[0,1,0,1,0,1]});
 assert.equal(empty.model,undefined);
});

test('applies the authored Datamine rotation before filtering XYZ',async()=>{
 const file=new Blob([makeDm({rotated:true,extra:70})]);
 const result=await readDmSector(file,{start:0,bounds:[500013,500015,9000001,9000003,4800,4800]});
 assert.equal(result.model.count,1);
 assert.equal(result.model.columns.find(c=>c.name==='IJK').data[0],2);
 assert.equal(result.model.columns.find(c=>c.name==='ATTR69').implicit,69);
});

test('overview counts every record, keeps distant extents and resolves detail after coarsening',async()=>{
 const {readDmOverview}=await import('../src/datamine-sectors.ts');
 const total=28001,source=new Blob([makeDm({rows:total})]);
 const overview=await readDmOverview(source);
 assert.equal(overview.total,total);
 assert.ok(overview.cells.length<=12000);
 assert.equal(overview.cells.reduce((n,c)=>n+c.count,0),total);
 assert.equal(Math.min(...overview.cells.map(c=>c.box[0])),499995);
 assert.equal(Math.max(...overview.cells.map(c=>c.box[1])),780005);
 const cell=overview.cells.find(c=>c.end===total);
 const detail=await readDmSector(source,{start:cell.first,end:cell.end,bounds:cell.center});
 assert.equal(detail.model.count,cell.count);
 assert.equal(detail.next,null);
 assert.equal(detail.model.columns.find(c=>c.name==='IJK').data.at(-1),total);
});

test('overview filters source blocks before summarizing and drill-down keeps the predicate',async()=>{
 const {readDmOverview}=await import('../src/datamine-sectors.ts');
 const file=new Blob([makeDm({rows:28001})]);
 const filter={join:'AND',children:[{field:'AU',op:'>=',value:10000},{field:'ZONE',op:'=',value:'2'}]};
 const overview=await readDmOverview(file,()=>{},{field:'AU',filter});
 assert.equal(overview.matched,9001);
 assert.deepEqual(overview.range,{min:10000,max:28000});
 assert.equal(overview.total,28001);
 assert.equal(overview.cells.reduce((n,c)=>n+c.count,0),overview.matched);
 const cell=overview.cells[0];
 const detail=await readDmSector(file,{start:cell.first,end:cell.end,bounds:cell.center,filter});
 const values=[...detail.model.columns.find(c=>c.name==='AU').data];
 assert.equal(detail.model.count,cell.count);
 assert.ok(values.every(v=>v>=10000&&v%2===0));
 assert.ok(Math.abs(cell.mean-values.reduce((n,v)=>n+v,0)/values.length)<1e-9);
 const categories=await readDmOverview(file,()=>{},{field:'ZONE'});
 assert.equal(categories.numeric,false);
 assert.ok(categories.cells.some(c=>c.mixed));
});

test('overview legend generates editable intervals and validates boundaries before coloring',async()=>{
 const {overviewDefaultLegend,overviewLegendModel,checkOverviewLegend,equalOverviewIntervals}=await import('../src/dm-overview-legend.ts');
 const {colorizer}=await import('../src/block-data.ts');
 const data={field:'NSR',numeric:true,units:'USD/t',cells:[{mean:50},{mean:100},{mean:150},{mean:200},{}]};
 const legend=overviewDefaultLegend(data);
 legend.min=50;legend.max=150;legend.mode='intervals';
 legend.entries=equalOverviewIntervals(legend,2);
 checkOverviewLegend(data,legend);
 const color=colorizer(overviewLegendModel(data),legend);
 assert.equal(color(0),legend.entries[0].color);
 assert.equal(color(1),legend.entries[1].color);
 assert.equal(color(2),legend.entries[1].color);
 assert.equal(color(3),legend.outside);
 assert.equal(color(4),legend.nullColor);
 legend.entries[0].inclusive=true;
 assert.throws(()=>checkOverviewLegend(data,legend),/superpuestos/);
 assert.throws(()=>equalOverviewIntervals(legend,65));
});

for(const word of [4,8])test(`DM ${word*8} agrupa texto en seis palabras sin desplazar el siguiente atributo`,async()=>{
 const bytes=makeDm({word,rows:1,extra:5});
 const number=(i,v)=>word===8?bytes.writeDoubleLE(v,i*word):bytes.writeFloatLE(v,i*word);
 for(let i=0;i<6;i++){
  const offset=28+(7+i)*7;
  bytes.write('LITH',offset*word);bytes.write('O   ',(offset+1)*word);
  bytes.write('A   ',(offset+2)*word);
  number(offset+3,8+i);number(offset+4,i+1);
  bytes.write(['ABCD','EFGH','IJKL','MNOP','QRST','UV  '][i],(512+7+i)*word);
 }
 number(28+13*7+3,14);number(512+13,123);
 const {model}=await readDmSector(new Blob([bytes]),{start:0});
 assert.equal(model.columns.find(c=>c.name==='LITHO').data[0],'ABCDEFGHIJKLMNOPQRSTUV');
 assert.equal(model.columns.at(-1).data[0],123);
 number(28+8*7+4,3);
 await assert.rejects(readDmSector(new Blob([bytes]),{start:0}),/continuación/);
});

test('límites originales antes de agrupar y generar intervalos para la leyenda',async()=>{
 const {readDmOverview}=await import('../src/datamine-sectors.ts');
 const {overviewDefaultLegend,equalOverviewIntervals}=await import('../src/dm-overview-legend.ts');
 const file=new Blob([makeDm({rows:30000})]);
 const data=await readDmOverview(file,()=>{},{field:'AU'});
 assert.deepEqual(data.range,{min:1,max:30000});
 assert.ok(Math.min(...data.cells.map(c=>c.mean))>1);
 const legend=overviewDefaultLegend(data);
 assert.equal(legend.min,1);assert.equal(legend.max,30000);
 const intervals=equalOverviewIntervals(legend,64);
 assert.equal(new Set(intervals.map(e=>e.color)).size,64);
 assert.equal(intervals.at(-1).max,30000);
 assert.equal(intervals.at(-1).inclusive,true);
 const empty=await readDmOverview(file,()=>{},{field:'AU',filter:{join:'AND',children:[{field:'AU',op:'>',value:30000}]}});
 assert.equal(empty.range,undefined);
});

test('la geometría secundaria conserva bloques, rotación y medidas al cruzar lotes',async()=>{
 const {readDmGeometry}=await import('../src/datamine-sectors.ts');
 const {readDatamine}=await import('../src/datamine-reader.ts');
 const bytes=makeDm({rows:60001,rotated:true});
 const direct=readDatamine(await new Blob([bytes]).arrayBuffer());
 const geometry=await readDmGeometry(new Blob([bytes]));
 assert.equal(geometry.count,60001);
 assert.deepEqual(geometry.positions,direct.positions);
 assert.deepEqual(geometry.sizes,direct.sizes);
 assert.deepEqual(geometry.basis,Array.from(direct.basis));
});

test('la escena conserva filtro y colores del modelo secundario entre lotes',async()=>{
 const {readDmGeometry}=await import('../src/datamine-sectors.ts');
 const {readDatamine}=await import('../src/datamine-reader.ts');
 const {config,defaultLegend}=await import('../src/block-data.ts');
 const file=new Blob([makeDm({rows:60001})]);
 const original=readDatamine(await file.arrayBuffer());
 const legend={...defaultLegend(original,'AU'),mode:'uniform',color:'#ff8800'};
 const filter={join:'AND',children:[{field:'AU',op:'>=',value:50001}]};
 const geometry=await readDmGeometry(file,{config:config([legend],filter,original),active:0});
 assert.equal(geometry.total,60001);
 assert.equal(geometry.count,10001);
 assert.equal(geometry.positions[0],original.positions[150000]);
 assert.equal(geometry.colors[10000],0xff8800);
});
