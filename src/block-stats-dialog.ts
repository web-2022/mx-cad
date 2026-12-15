import {localStatistics,type FieldResult} from './block-statistics';
import type {Blocks,Filter} from './block-data';

type Source={model:Blocks;field:string;rows:number[];file?:File;filter?:Filter;overview:boolean};
const number=new Intl.NumberFormat('es-PE',{maximumSignificantDigits:10});
function showResult(host:HTMLElement,r:FieldResult){
 host.replaceChildren();
 const grid=document.createElement('dl');
 const item=(label:string,n:number)=>{
  const dt=document.createElement('dt'),dd=document.createElement('dd');
  dt.textContent=label;dd.textContent=number.format(n);grid.append(dt,dd);
 };
 item('Bloques',r.valid+r.missing);item('Con valor',r.valid);item('Sin valor',r.missing);
 host.append(grid);
 if(!r.valid){host.append('Sin valores válidos para este campo y selección.');return;}
 if(r.numbers){
  const n=r.numbers;
  item('Mínimo',n.min);item('Máximo',n.max);item('Media',n.mean);
  item('Desviación estándar',n.deviation);item('Suma',n.sum);
  host.append('Media simple y desviación poblacional. Cada bloque tiene el mismo peso.');
 }else if(r.overflow){
  host.append('Más de 50 000 categorías. Aplica filtros para consultar frecuencias.');
 }else{
  item('Categorías',r.distinct);
  host.append(r.distinct>30?'30 más frecuentes · % de valores válidos':'Frecuencias · % de valores válidos');
  for(const [label,count] of r.categories){
   const line=document.createElement('div'),bar=document.createElement('meter'),name=document.createElement('span');
   name.textContent=label;bar.max=r.valid;bar.value=count;
   line.className='stat-frequency';
   line.append(name,bar,number.format(count)+' · '+(100*count/r.valid).toFixed(2)+' %');
   host.append(line);
  }
 }
}

export function openStatistics(source:Source){
 const dialog=document.createElement('dialog');
 dialog.className='block-statistics';
 dialog.setAttribute('aria-label','Estadísticas del modelo de bloques');
 dialog.innerHTML=`<header><h2>Estadísticas del modelo de bloques</h2><button aria-label="Cerrar estadísticas">×</button></header>
 <div class="stat-inputs"><label>Campo<select></select></label><label>Alcance<select></select></label></div>
 <section role="status"></section>`;
 const [field,scope]=dialog.querySelectorAll('select');
 for(const c of source.model.columns)field.add(new Option(c.name+(c.unit?' · '+c.unit:''),c.name));
 field.value=source.field;
 const sector=!!source.file&&!source.overview;
 scope.add(new Option(sector?'Sector con filtros de atributos':'Modelo con filtros de atributos','filtered'));
 if(sector)scope.add(new Option('Sector cargado','sector'));
 scope.add(new Option('Modelo completo','all'));
 const output=dialog.querySelector('section')!;
 let worker:Worker|undefined;
 function update(){
  worker?.terminate();
  const filtered=scope.value==='filtered';
  if(!source.file||sector&&scope.value!=='all'){
   showResult(output,localStatistics(source.model,field.value,filtered?source.rows:undefined));
   return;
  }
  output.textContent='Leyendo bloques originales…';
  const task=worker=new Worker(new URL('./block-statistics.worker.ts',import.meta.url),{type:'module'});
  task.onerror=()=>{output.textContent='No se pudieron leer las estadísticas.';task.terminate();};
  task.onmessage=({data})=>{
   if(worker!==task)return;
   if(data.percent!==undefined){output.textContent='Leyendo bloques originales… '+data.percent+' %';return;}
   task.terminate();
   if(data.error)output.textContent=data.error;
   else showResult(output,data.result);
  };
  task.postMessage({file:source.file,field:field.value,filter:filtered?source.filter:undefined});
 }
 field.onchange=scope.onchange=update;
 dialog.querySelector('button')!.onclick=()=>dialog.close();
 dialog.onclose=()=>{worker?.terminate();dialog.remove();};
 document.body.append(dialog);dialog.showModal();update();
 return dialog;
}
