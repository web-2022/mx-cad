import {shapesFromDocument} from './geometry';
import type {CadDocument,CadEntity} from './vendor/cad/index';
type Source={doc:CadDocument;name:string;visible:(e:CadEntity)=>boolean};
export function installTerrain(sources:()=>Source[],add:(files:File[])=>Promise<unknown>,available:()=>boolean){
 const button=document.createElement('button');button.id='terrain-open';button.textContent='Curvas → superficie';document.querySelector('.header-tools')!.append(button);
 const dialog=document.createElement('dialog');dialog.id='terrain-dialog';dialog.innerHTML=`<h2>Curvas de nivel → superficie</h2><p>Superficie TIN 2.5D del espacio Model. Usa elevaciones reales, no alturas escritas en textos. El original se conserva.</p><label>Archivo <select id="terrain-source"></select></label><fieldset><legend>Capas de curvas visibles</legend><div id="terrain-layers"></div></fieldset><label>Arista máxima en XY (unidades originales; 0 = sin límite) <input id="terrain-edge" type="number" min="0" step="any" value="0"></label><p>La superficie cubre la envolvente convexa: no deduce límites, huecos ni fallas. Los arcos se aproximan por segmentos. No genera un sólido cerrado.</p><p id="terrain-status" role="status"></p><button id="terrain-create">Crear superficie</button> <button id="terrain-cancel">Cerrar</button>`;document.body.append(dialog);
 const select=dialog.querySelector<HTMLSelectElement>('#terrain-source')!,layers=dialog.querySelector<HTMLDivElement>('#terrain-layers')!,status=dialog.querySelector<HTMLParagraphElement>('#terrain-status')!,create=dialog.querySelector<HTMLButtonElement>('#terrain-create')!;
 let files:Source[]=[],worker:Worker|undefined;
 const stop=()=>{worker?.terminate();worker=undefined;create.disabled=false;};
 const populate=()=>{layers.replaceChildren();const file=files[select.selectedIndex];if(!file)return;
  const names=new Set(shapesFromDocument(file.doc,{world3D:true}).filter(s=>s.entity&&file.visible(s.entity)).map(s=>s.layer));
  for(const name of [...names].sort()){const label=document.createElement('label'),input=document.createElement('input');input.type='checkbox';input.value=name;input.checked=/curv|contour|majr|minr/i.test(name);label.append(input,document.createTextNode(name));layers.append(label);}
 };
 select.onchange=populate;
 button.onclick=()=>{if(!available())return;files=sources();if(!files.length){alert('Carga primero un DWG o DXF con curvas de nivel.');return;}select.replaceChildren(...files.map(f=>new Option(f.name)));populate();status.textContent='Selecciona únicamente las capas de curvas de nivel.';dialog.showModal();};
 dialog.querySelector<HTMLButtonElement>('#terrain-cancel')!.onclick=()=>{stop();dialog.close();};dialog.addEventListener('cancel',stop);
 create.onclick=()=>{
  const file=files[select.selectedIndex],selected=new Set([...layers.querySelectorAll<HTMLInputElement>('input:checked')].map(i=>i.value)),maxEdge=Number(dialog.querySelector<HTMLInputElement>('#terrain-edge')!.value);
  if(!selected.size||!Number.isFinite(maxEdge)||maxEdge<0){status.textContent='Selecciona al menos una capa y una arista máxima válida.';return;}
  const shapes=shapesFromDocument(file.doc,{world3D:true}).filter(s=>selected.has(s.layer)&&s.entity&&file.visible(s.entity));
  const usable=shapes.filter(s=>/^(LINE|LWPOLYLINE|POLYLINE|POLYLINE_2D|POLYLINE_3D|ARC|CIRCLE)$/.test(s.type)&&!s.surface&&!s.entity?.meshFaces&&!((Number(s.entity?.flag)||0)&80));
  create.disabled=true;status.textContent='Validando y triangulando localmente… Puedes cancelar.';
  const start=performance.now();worker=new Worker(new URL('./terrain.worker.ts',import.meta.url),{type:'module'});
  worker.onerror=()=>{stop();status.textContent='No se pudo ejecutar la triangulación.';};
  worker.onmessage=async e=>{stop();if(e.data.error){status.textContent=e.data.error;return;}
   create.disabled=true;const r=e.data.result;status.textContent=`${r.vertices} vértices, ${r.triangles} caras; ${(performance.now()-start).toFixed(0)} ms. Excluidas ${shapes.length-usable.length+r.rejected} entidades incompatibles; ${r.removed} caras superan la arista máxima.`;
   try{await add([new File([r.dxf],`superficie-${file.name.replace(/\.[^.]+$/,'')}.dxf`,{type:'application/dxf'})]);}catch(error){status.textContent+=' Error al incorporar: '+String(error);}finally{create.disabled=false;}
  };
  worker.postMessage({curves:usable.map(s=>({points:s.points,closed:s.closed})),maxEdge,unit:Number(file.doc.header?.$INSUNITS??0)});
 };
}
