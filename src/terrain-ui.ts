import {packContours} from './terrain-input';
import {shapesFromDocument} from './geometry';
import type {CadDocument,CadEntity} from './vendor/cad/index';
type Source={doc:CadDocument;name:string;visible:(e:CadEntity)=>boolean};
export function installTerrain(sources:()=>Source[],add:(files:File[])=>Promise<unknown>,available:()=>boolean){
 const button=document.createElement('button');button.id='terrain-open';button.textContent='Curvas → superficie';document.querySelector('.header-tools')!.append(button);
 const dialog=document.createElement('dialog');dialog.id='terrain-dialog';dialog.innerHTML=`<h2>Curvas de nivel → superficie</h2><p>Superficie TIN 2.5D del espacio Model. Usa elevaciones reales, no alturas escritas en textos. El original se conserva. Hasta 500 000 vértices únicos, sin reducir el detalle.</p><label>Archivo <select id="terrain-source"></select></label><fieldset><legend>Capas de curvas visibles</legend><div id="terrain-layers"></div></fieldset><fieldset><legend>Zona de trabajo opcional</legend><label><input id="terrain-crop" type="checkbox"> Limitar la superficie a estos límites XY</label><p>Útil para archivos de millones de puntos: permite trabajar por zonas sin simplificar. Las curvas se cortan en el borde indicado; el archivo original se conserva.</p><button id="terrain-central">Zona central: 10% del ancho y alto</button><label>Este mínimo <input id="terrain-minx" type="number" step="any"></label><label>Este máximo <input id="terrain-maxx" type="number" step="any"></label><label>Norte mínimo <input id="terrain-miny" type="number" step="any"></label><label>Norte máximo <input id="terrain-maxy" type="number" step="any"></label></fieldset><label>Tolerancia de simplificación XY para la nueva superficie (unidades originales; 0 = conservar todo) <input id="terrain-tolerance" type="number" min="0" step="any" value="0"></label><p>Una tolerancia mayor que cero aproxima las curvas únicamente para crear el TIN. Se conservan los extremos y las elevaciones; las curvas originales no se modifican. La topología se valida después.</p><label>Arista máxima en XY (unidades originales; 0 = sin límite) <input id="terrain-edge" type="number" min="0" step="any" value="0"></label><p>La superficie cubre la envolvente convexa: no deduce límites, huecos ni fallas. Los arcos se aproximan por segmentos. No genera un sólido cerrado.</p><p id="terrain-status" role="status"></p><button id="terrain-create">Crear superficie</button> <button id="terrain-cancel">Cerrar</button>`;document.body.append(dialog);
 const select=dialog.querySelector<HTMLSelectElement>('#terrain-source')!,layers=dialog.querySelector<HTMLDivElement>('#terrain-layers')!,status=dialog.querySelector<HTMLParagraphElement>('#terrain-status')!,create=dialog.querySelector<HTMLButtonElement>('#terrain-create')!;
 let files:Source[]=[],worker:Worker|undefined,cached:ReturnType<typeof shapesFromDocument>=[];
 const stop=()=>{worker?.terminate();worker=undefined;create.disabled=false;};
 const populate=()=>{layers.replaceChildren();const file=files[select.selectedIndex];if(!file)return;
  cached=shapesFromDocument(file.doc,{world3D:true}).filter(s=>s.entity&&file.visible(s.entity));
  const names=new Set(cached.map(s=>s.layer));
  for(const name of [...names].sort()){const label=document.createElement('label'),input=document.createElement('input');input.type='checkbox';input.value=name;input.checked=/curv|contour|majr|minr/i.test(name);label.append(input,document.createTextNode(name));layers.append(label);}
 };
 dialog.querySelector<HTMLButtonElement>('#terrain-central')!.onclick=()=>{
  const selected=new Set([...layers.querySelectorAll<HTMLInputElement>('input:checked')].map(i=>i.value));let minX=Infinity,maxX=-Infinity,minY=Infinity,maxY=-Infinity;
  for(const s of cached)if(selected.has(s.layer))for(const p of s.points){minX=Math.min(minX,p.x);maxX=Math.max(maxX,p.x);minY=Math.min(minY,p.y);maxY=Math.max(maxY,p.y);}
  if(![minX,maxX,minY,maxY].every(Number.isFinite)||minX===maxX||minY===maxY){status.textContent='Selecciona capas con extensión en XY.';return;}
  const x=(minX+maxX)/2,y=(minY+maxY)/2,dx=(maxX-minX)*.05,dy=(maxY-minY)*.05;
  for(const [id,value]of [['minx',x-dx],['maxx',x+dx],['miny',y-dy],['maxy',y+dy]] as const)dialog.querySelector<HTMLInputElement>('#terrain-'+id)!.value=String(value);
  dialog.querySelector<HTMLInputElement>('#terrain-crop')!.checked=true;status.textContent='Zona central activada: 10% por eje (1% del rectángulo de límites). Puedes editar los límites para trabajar en otra zona.';
 };
 select.onchange=()=>{populate();dialog.querySelector<HTMLInputElement>('#terrain-crop')!.checked=false;};
 button.onclick=()=>{if(!available())return;files=sources();if(!files.length){alert('Carga primero un DWG o DXF con curvas de nivel.');return;}select.replaceChildren(...files.map(f=>new Option(f.name)));populate();status.textContent='Selecciona únicamente las capas de curvas de nivel.';dialog.showModal();};
 dialog.querySelector<HTMLButtonElement>('#terrain-cancel')!.onclick=()=>{stop();cached=[];dialog.close();};dialog.addEventListener('cancel',()=>{stop();cached=[];});
 create.onclick=()=>{
  const file=files[select.selectedIndex],selected=new Set([...layers.querySelectorAll<HTMLInputElement>('input:checked')].map(i=>i.value)),maxEdge=Number(dialog.querySelector<HTMLInputElement>('#terrain-edge')!.value);
  if(!selected.size||!Number.isFinite(maxEdge)||maxEdge<0){status.textContent='Selecciona al menos una capa y una arista máxima válida.';return;}
  const shapes=cached.filter(s=>selected.has(s.layer)&&s.entity&&file.visible(s.entity));
  const usable=shapes.filter(s=>/^(LINE|LWPOLYLINE|POLYLINE|POLYLINE_2D|POLYLINE_3D|ARC|CIRCLE)$/.test(s.type)&&!s.surface&&!s.entity?.meshFaces&&!((Number(s.entity?.flag)||0)&80));
  create.disabled=true;status.textContent='Validando y triangulando localmente… Puedes cancelar.';
  const tolerance=Number(dialog.querySelector<HTMLInputElement>('#terrain-tolerance')!.value);
  if(!Number.isFinite(tolerance)||tolerance<0){create.disabled=false;status.textContent='Introduce una tolerancia válida.';return;}
  let bounds:import('./terrain-input').TerrainBounds|undefined;
  if(dialog.querySelector<HTMLInputElement>('#terrain-crop')!.checked){const value=(id:string)=>{const input=dialog.querySelector<HTMLInputElement>(id)!;return input.value.trim()===''?NaN:Number(input.value);};bounds={minX:value('#terrain-minx'),maxX:value('#terrain-maxx'),minY:value('#terrain-miny'),maxY:value('#terrain-maxy')};if(!Object.values(bounds).every(Number.isFinite)||bounds.minX>=bounds.maxX||bounds.minY>=bounds.maxY){create.disabled=false;status.textContent='Introduce límites XY válidos para la zona.';return;}}
  let packed:ReturnType<typeof packContours>;try{packed=packContours(usable);}catch(error){create.disabled=false;status.textContent=String(error);return;}
  const start=performance.now();worker=new Worker(new URL('./terrain.worker.ts',import.meta.url),{type:'module'});
  worker.onerror=()=>{stop();status.textContent='No se pudo ejecutar la triangulación.';};
  worker.onmessage=async e=>{if(e.data.progress){status.textContent=e.data.progress;return;}stop();if(e.data.error){status.textContent=e.data.error;return;}
   create.disabled=true;const r=e.data.result;status.textContent=`${r.bounds?'Zona XY limitada. ':''}${r.sourceVertices} puntos de entrada → ${r.keptVertices} puntos de curvas; tolerancia XY ${r.tolerance} en unidades originales. ${r.vertices} vértices, ${r.triangles} caras; ${(performance.now()-start).toFixed(0)} ms. Excluidas ${shapes.length-usable.length+r.rejected} entidades incompatibles; ${r.removed} caras superan la arista máxima.`;
   try{await add([new File([r.dxf],`superficie-${file.name.replace(/\.[^.]+$/,'')}.dxf`,{type:'application/dxf'})]);}catch(error){status.textContent+=' Error al incorporar: '+String(error);}finally{create.disabled=false;}
  };
  worker.postMessage({packed,tolerance,bounds,maxEdge,unit:Number(file.doc.header?.$INSUNITS??0)},[packed.coordinates.buffer,packed.counts.buffer,packed.closed.buffer]);
 };
}
