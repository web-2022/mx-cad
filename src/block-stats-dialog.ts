import {localStatistics,type FieldResult} from './block-statistics';
import type {Blocks,Filter} from './block-data';

type Source={model:Blocks;rows:number[];file?:File;filter?:Filter;overview:boolean};
type Row=FieldResult&{name:string;unit?:string};
const number=new Intl.NumberFormat('es-PE',{maximumSignificantDigits:10});

function showTable(host:HTMLElement,rows:Row[]){
 const total=rows.length?rows[0].missing+rows[0].valid:0;
 const summary=document.createElement('strong');
 summary.textContent=number.format(total)+' bloques · '+rows.length+' campos';
 const scroll=document.createElement('div');
 scroll.className='stat-scroll';scroll.tabIndex=0;
 const table=document.createElement('table');
 table.setAttribute('aria-label','Estadísticas de todos los campos');
 const header=table.createTHead().insertRow();
 for(const label of ['Campo','Tipo','Con valor','Sin valor','Mínimo','Máximo','Media','Desv. estándar','Suma','Categorías']){
  const th=document.createElement('th');th.scope='col';th.textContent=label;header.append(th);
 }
 const body=table.createTBody();
 const frequencies=document.createElement('div');
 for(const r of rows){
  const tr=body.insertRow(),th=document.createElement('th');
  th.scope='row';th.textContent=r.name+(r.unit?' · '+r.unit:'');tr.append(th);
  tr.insertCell().textContent=r.numeric?'Numérico':'Categoría';
  const n=r.numbers;
  for(const value of [r.valid,r.missing,n?.min,n?.max,n?.mean,n?.deviation,n?.sum]){
   const td=tr.insertCell();
   td.textContent=value===undefined?'—':number.format(value);
   if(value!==undefined)td.title=String(value);
  }
  const categories=tr.insertCell();
  categories.textContent=r.numeric?'—':r.overflow?'> 50 000':number.format(r.distinct);
  if(!r.categories.length)continue;
  const detail=document.createElement('details'),title=document.createElement('summary');
  title.textContent=r.name+' · '+(r.distinct>30?'30 categorías más frecuentes':'Frecuencias')+' · % de valores válidos';
  detail.append(title);
  for(const [label,count] of r.categories){
   const line=document.createElement('div'),bar=document.createElement('meter'),name=document.createElement('span');
   name.textContent=label;bar.max=r.valid;bar.value=count;
   line.className='stat-frequency';
   line.append(name,bar,number.format(count)+' · '+(100*count/r.valid).toFixed(2)+' %');
   detail.append(line);
  }
  frequencies.append(detail);
 }
 const note=document.createElement('small');
 note.textContent='Media simple y desviación poblacional sobre valores válidos. Cada bloque tiene el mismo peso. El guion indica que el cálculo no aplica o no hay valores.';
 scroll.append(table);
 host.replaceChildren(summary,scroll,note,frequencies);
}

// A modal dialog stays centered, so both opposite edges move by the same distance.
function enableResize(dialog:HTMLDialogElement){
 for(const edge of ['n','s','e','w','ne','nw','se','sw']){
  const handle=document.createElement('span');
  handle.className='stat-resize';
  handle.dataset.edge=edge;
  handle.style.cursor=edge+'-resize';
  const horizontal=edge.includes('e')?1:edge.includes('w')?-1:0;
  const vertical=edge.includes('s')?1:edge.includes('n')?-1:0;
  handle.title=horizontal&&vertical?'Ajustar ancho y alto':horizontal?'Ajustar ancho':'Ajustar alto';
  handle.onpointerdown=event=>{
   if(!event.isPrimary||event.button!==0)return;
   event.preventDefault();
   handle.setPointerCapture(event.pointerId);
   const {width,height}=dialog.getBoundingClientRect();
   handle.onpointermove=move=>{
    if(move.pointerId!==event.pointerId||!handle.hasPointerCapture(move.pointerId))return;
    if(horizontal)dialog.style.width=Math.max(0,width+2*horizontal*(move.clientX-event.clientX))+'px';
    if(vertical)dialog.style.height=Math.max(0,height+2*vertical*(move.clientY-event.clientY))+'px';
   };
   handle.onlostpointercapture=()=>{handle.onpointermove=null;};
  };
  dialog.append(handle);
 }
}

export function openStatistics(source:Source){
 const dialog=document.createElement('dialog');
 dialog.className='block-statistics';
 dialog.setAttribute('aria-label','Estadísticas del modelo de bloques');
 dialog.innerHTML=`<header><h2>Estadísticas del modelo de bloques</h2><button aria-label="Cerrar estadísticas">×</button></header>
 <label class="stat-scope">Alcance <select></select></label>
 <section role="status"></section>`;
 const scope=dialog.querySelector('select')!;
 const sector=!!source.file&&!source.overview;
 scope.add(new Option(sector?'Sector con filtros de atributos':'Modelo con filtros de atributos','filtered'));
 if(sector)scope.add(new Option('Sector cargado','sector'));
 scope.add(new Option('Modelo completo','all'));
 const output=dialog.querySelector('section')!;
 let worker:Worker|undefined;
 function update(){
  worker?.terminate();worker=undefined;
  const filtered=scope.value==='filtered';
  if(!source.file||sector&&scope.value!=='all'){
   showTable(output,source.model.columns.map(c=>({name:c.name,unit:c.unit,
    ...localStatistics(source.model,c.name,filtered?source.rows:undefined)})));
   return;
  }
  output.textContent='Leyendo todos los campos…';
  const task=worker=new Worker(new URL('./block-statistics.worker.ts',import.meta.url),{type:'module'});
  task.onerror=()=>{if(worker===task)output.textContent='No se pudieron leer las estadísticas.';task.terminate();};
  task.onmessage=({data})=>{
   if(worker!==task)return;
   if(data.percent!==undefined){output.textContent='Leyendo todos los campos… '+data.percent+' %';return;}
   task.terminate();
   if(data.error)output.textContent=data.error;
   else showTable(output,data.result);
  };
  task.postMessage({file:source.file,filter:filtered?source.filter:undefined});
 }
 scope.onchange=update;
 dialog.querySelector('button')!.onclick=()=>dialog.close();
 dialog.onclose=()=>{worker?.terminate();dialog.remove();};
 enableResize(dialog);
 document.body.append(dialog);dialog.showModal();update();
 return dialog;
}
