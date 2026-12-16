import {SceneLayer} from './scene-layer';
import {wireFile} from './datamine-overlay';
import {datamineHeader} from './datamine-reader';
import {msrScene,msrTint,type NativeModel} from './msr-scene';
import {expandArchives} from './project-rar';
import {importSurface} from './dxf-surface-import';
import {rebaseOrbitPivot} from './orbit-camera';
import {importMsr,type MsrReport} from './msr-import';
import {installTerrain} from './terrain-ui';
import {patchDxfLayerOperations} from './dxf-layer-edits';
import {LayerPanel} from './layer-panel';
import {layerOperations,replayLayerOperations} from './cad-layers';
import {defaultDrawingColor, draftStore, visibleDraftBounds, visibleDraftSolids} from './drafting-data';
import {installMeasurementUI,setMeasurementSource,measurementNumber,measurementValue,displayUnit} from './measurement-units';
import {cadDxfSources} from './cad-dxf-scope';
import {installDrafting} from './drafting';
import type {MixedInput} from './mixed-types';
import {validateProjectView} from './project-view';
import {ProjectManager} from './project-manager';
import {entityPaths} from './project-cad-state';
import {diagnostics,diagnosticSummary,type Diagnostic} from './import-diagnostics';
import type {BlockViewer} from './block-viewer';
import {drawingPoint} from './coordinate-space';
import {drawAxes,topAxes} from './view-indicator';
import {patchDxf} from './dxf-save';
import {heightSummary} from './world-geometry';
import {Navigation,type NavigationAdapter} from './navigation';
import type {BimViewer} from './bim-viewer';
import { PaperView } from './paper-view';
import { sheetsOf, type DrawingSheet } from './drawing-spaces';
import { fidelityWarnings, prepareReferences, loadLocalReference } from './references';
import { CadViewer, resolveCadColor, type CadDocument } from './vendor/cad/index';
import '@flyfish-dev/cad-viewer/style.css';
import './style.css';
import { CadGpuView as View3D } from './cad-gpu-view';
import { LayerAwareDxfLoader } from './dxf-loader';

import { layout } from './layout';
import { CadTools } from './cad-tools';
import { drawingRegions, preferredRegion, type DrawingRegion } from './drawing-view';
import { shapesFromDocument } from './geometry';

document.querySelector<HTMLDivElement>('#app')!.innerHTML = layout;

const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
let project:ProjectManager|undefined;let projectBusy=false;
let active = false;
let navigation:Navigation|undefined;
let fileRevision=0;
import {meshLook} from './mesh-look';
const lastLook=new WeakMap<object,string>();
let bim:BimViewer|BlockViewer|undefined;
let bimHost:HTMLElement|undefined;
let is3D = false;let modelSpatialFaces=false;let sourceStyleDirty=false;
let view3D: View3D | undefined;
let paperView: PaperView | undefined;
let selectedSheet: DrawingSheet | undefined;
let controller: AbortController | undefined;
let documentModel: CadDocument | undefined;
let currentName = '';
let originalFile:File|undefined;
const coordinateFormatter=new Intl.NumberFormat('es-PE',{minimumFractionDigits:3,maximumFractionDigits:3});
let pointerActive=false;let activePointer=0;let cursorFrame=0;let cursorEvent:PointerEvent|undefined;
let workElevation:number|undefined;
let tools: CadTools | undefined;
let layerPanel:LayerPanel|undefined;
const sessionLayers = new Map<string, { name: string; color: string; isVisible: boolean }>();
let activeLayer = 'MX_TRAZOS';
let regions: DrawingRegion[] = [];
let regionIndex = 0;
let zoomReferenceScale: number | undefined;
function fitDrawing() {
  if(bim){bim.fit();return;}
  if(selectedSheet){paperView?.fit();return;}
  if(is3D){view3D?.fit();return;}
  const region = regions[regionIndex];
  if (!region) { zoomReferenceScale=undefined;viewer.fit('extents');zoomReferenceScale=viewer.renderer.getViewState().scale;el('zoom-label').textContent='100%';el('coordinates').textContent='ZOOM 100%  •  LOCAL';return; }
  const width = Math.max(region.maxX-region.minX, 1e-6), height = Math.max(region.maxY-region.minY, 1e-6);
  const span = Math.max(width,height,1);
  const scale = Math.min(viewer.canvas.clientWidth / Math.max(width,span*.02), viewer.canvas.clientHeight / Math.max(height,span*.02)) * .82;
  zoomReferenceScale=scale;
  viewer.renderer.setViewState({ centerX: (region.minX+region.maxX)/2, centerY: (region.minY+region.maxY)/2, scale });
}
function prepareRegions() {
  zoomReferenceScale=undefined;
  const doc = viewer.getDocument(); regions = doc?.format === 'dwg' ? drawingRegions(shapesFromDocument(doc)) : []; regionIndex = doc ? preferredRegion(doc,regions) : 0;
  const select = el<HTMLSelectElement>('drawing-region');select.replaceChildren();
  regions.forEach((region,i)=>{const option=document.createElement('option');option.value=String(i);option.textContent=`Zona ${i+1} · ${region.count.toLocaleString('es-PE')} objetos`;select.append(option);});
  const all=document.createElement('option');all.value='-1';all.textContent='Todas las zonas';select.append(all);
  select.value=String(regions.length?regionIndex:-1);select.hidden=regions.length<2;
  if(regions.length)fitDrawing();
}
function layersForView() {
  const layers = new Map(Object.values(documentModel?.layers ?? {}).map(layer => [layer.name, layer]));
  for (const [name, layer] of sessionLayers) layers.set(name, layer);
  return [...layers.values()];
}
const viewer = new CadViewer({
  container: el('viewer'),
  wasmPath: new URL('wasm/', document.baseURI).href,
  workerFactory: () => new Worker(new URL('./vendor/cad/loaders/dwg/DwgWorker.ts', import.meta.url), {type:'module'}),
  keepRaw: true,
  workerTimeoutMs: 120000,
  renderer: 'canvas2d',
  loaders: [new LayerAwareDxfLoader()],
  canvasOptions: { background: '#f4f5f7', foreground: '#192844', contrastMode: 'adaptive', showUnsupportedMarkers: true },
  onLoadProgress(progress) { el('progress-text').textContent = `Abriendo plano… ${progress.percent ?? ''}${progress.percent != null ? '%' : ''}`; },
  onViewChange(event) { if(bim||selectedSheet||is3D)return; const zoom = Math.round(zoomReferenceScale ? event.view.scale / zoomReferenceScale * 100 : event.zoomPercent); el('coordinates').textContent = `ZOOM ${zoom}%  •  LOCAL`; el('zoom-label').textContent = `${zoom}%`; tools?.redraw(); }
});

function currentCad3D():View3D|undefined{return view3D;}
function worldShapes(doc:CadDocument){return shapesFromDocument(doc,{world3D:true}).map(s=>({...s,color:s.entity?resolveCadColor({...s.entity,layer:s.layer},doc):undefined}));}
function updateWireInfo(){
 const z=view3D?.heightSummary,fmt=(n:number)=>n.toLocaleString('es-PE',{maximumFractionDigits:3});
 el('wire-info').textContent=z
  ? `Alturas Z: ${fmt(z.min)} a ${fmt(z.max)} · ${z.atZero} trazos en Z=0 · unidades del archivo · GPU`
  : 'Vista 3D de los dibujos del proyecto';
}
function setView3D(enabled: boolean,refresh=true) {
  const solids=enabled?visibleDraftSolids():[];
  const bounds=enabled?visibleDraftBounds(solids):undefined;
  if(enabled && !documentModel && !bounds)return;
  if(selectedSheet){if(enabled)selectSpace('model');else return;}
  if(enabled && !view3D){try{view3D=new View3D(el('viewer-3d'));view3D.background(document.querySelector('.shell')!.classList.contains('light-view'));}catch(error){notice('No se pudo iniciar WebGL2. La vista Model 2D sigue disponible. '+String(error),true);return;}}
  is3D=enabled;view3D?.setVisible(enabled);el('wire-info').hidden=!enabled;
  el('viewport').dataset.view3d=String(enabled);
  document.querySelectorAll<HTMLElement>('.cad-overlay,.cad-command').forEach(n=>n.hidden=enabled);
  el('viewer').hidden=enabled;
  el('viewer-3d').hidden=!enabled;
  

  el('mode-badge').textContent=enabled?'TÉCNICO · VISTA 3D':'TÉCNICO · VISTA 2D';
  el('prop-view').textContent=enabled?'3D / GPU':'Superior / 2D';
  el('view-label').textContent=enabled?'3D · COORDENADAS ORIGINALES':'SUPERIOR | 2D';
  el('view-hint').textContent=enabled?'Arrastrar: girar · Mayús + arrastrar: desplazar · Rueda: zoom':'Rueda: zoom · Arrastrar: desplazar';
  const dock=document.querySelector<HTMLElement>('.cad-dock');
  if(dock){dock.hidden=false;dock.inert=!!controller;}
  el('drawing-region').hidden=enabled||regions.length<2;
  if(enabled){
    const count=documentModel?view3D!.setDocument(documentModel,false):0;
    project?.refreshVisual();
    view3D!.setDraftGeometry(solids,bounds,true);
    view3D!.preset('iso');
    updateWireInfo();
    if(documentModel)notice(count||bounds?'Vista 3D por GPU. Las caras compatibles se sombrean; consulta Representación 3D y sus avisos. ACIS y objetos sin teselación pueden faltar.':'Este archivo no contiene geometría compatible con la vista 3D.',!count&&!bounds);
    else el('notice').hidden=true;
  }else {if(sourceStyleDirty&&documentModel){const state=viewer.renderer.getViewState();viewer.renderer.setDocument(documentModel);viewer.renderer.setViewState(state);sourceStyleDirty=false;}viewer.resize();if(refresh)tools?.refresh();const m=documentModel?.savedView?.sceneTransform;drawAxes(el<SVGSVGElement & HTMLElement>('axis-indicator'),m&&documentModel?.savedView?.sceneTransformApplied!==false?{x:{x:m.a,y:m.b},y:{x:m.c,y:m.d},z:{x:0,y:0}}:topAxes);}
  navigation?.refresh();
}

function renderSpaces(){
  const host=el('layout-tabs');host.replaceChildren();
  for(const entry of [{id:'model',name:'Model'},...sheetsOf(documentModel)]){
    const button=document.createElement('button');button.textContent=entry.name;button.dataset.space=entry.id;button.setAttribute('role','tab');button.setAttribute('aria-selected',String(entry.id===(selectedSheet?.id??'model')));button.disabled=!!controller;
    button.onclick=()=>selectSpace(entry.id);host.append(button);
  }
}
function selectSpace(id:string){
  if(!documentModel)return;
  selectedSheet=undefined;if(is3D)setView3D(false);
  selectedSheet=sheetsOf(documentModel).find(s=>s.id===id);
  const paper=!!selectedSheet;
  el('viewer-paper').hidden=!paper;el('viewer').hidden=paper;
  el('viewport').dataset.view3d=String(paper);
  document.querySelectorAll<HTMLElement>('.cad-overlay,.cad-command').forEach(n=>n.hidden=paper);
  const dock=document.querySelector<HTMLElement>('.cad-dock');if(dock){dock.hidden=false;dock.inert=!!controller;}
  el('new-layer-form').inert=paper;
  el('drawing-region').hidden=paper||regions.length<2;
  el('paper-info').hidden=!paper;
  if(selectedSheet){
    if(!paperView){paperView=new PaperView(el('viewer-paper'),viewer.getShxGlyphResolver());paperView.onView=percent=>{el('zoom-label').textContent=`${percent}%`;el('coordinates').textContent=`HOJA · ZOOM ${percent}% · LOCAL`;};}
    drawAxes(el<SVGSVGElement & HTMLElement>('axis-indicator'),topAxes);paperView.setSheet(documentModel,selectedSheet);
    el('mode-badge').textContent='PRESENTACIÓN · 2D';el('prop-view').textContent=selectedSheet.name;el('view-label').textContent=`LAYOUT · ${selectedSheet.name}`;
    el('paper-info').textContent=selectedSheet.width&&selectedSheet.height?`${selectedSheet.width.toFixed(2)} × ${selectedSheet.height.toFixed(2)} ${selectedSheet.units} · ${selectedSheet.viewports.length} viewport(s)`:'Formato de papel no disponible · encuadre por contenido';
    el('view-hint').textContent='Rueda: zoom · Arrastrar: desplazar la hoja';
  }else setView3D(modelSpatialFaces);
  showDrawingWarnings(viewer.getLoadResult()?.warnings??[]);renderSpaces();controls();
}


function measurementContext(){const scene=project?.measurementSceneContext();if(scene)return scene;return{file:project?.measurementFile,id:project?.activeFileId??('drawing:'+draftStore.activeId),unit:documentModel?.header?.$INSUNITS??documentModel?.header?.INSUNITS??documentModel?.units??(bim&&'describe'in bim?bim.describe().msr?.units:undefined)??(bim&&'modelData'in bim?bim.modelData()?.units:undefined)??draftStore.files.find(f=>f.id===draftStore.activeId)?.units,name:currentName||draftStore.files.find(f=>f.id===draftStore.activeId)?.name||'Dibujo activo'};}
function controls() {
  const unitContext=measurementContext();setMeasurementSource(unitContext.id,unitContext.unit);
  const locked=!!controller||projectBusy;el('viewport').dataset.projectLocked=String(locked);el('draw-menu').inert=locked;el('block-menu').inert=locked;for(const id of ['model-tools','cad-edit-tools'])el(id).inert=locked;document.querySelector<HTMLElement>('.properties')!.inert=locked;
  if(bimHost)bimHost.inert=locked;
  (document.querySelector('.cad-dock') as HTMLElement | null)?.toggleAttribute('inert', locked);
  document.querySelector<HTMLElement>('.sidebar')!.inert = locked;
  document.querySelectorAll<HTMLButtonElement>('[data-drawing]').forEach(b => b.disabled = (!active && !bim) || locked||el('viewport').classList.contains('file-view-hidden'));
  el<HTMLButtonElement>('export').disabled=(!active&&!bim)||locked||el('viewport').classList.contains('file-view-hidden');
  el<HTMLButtonElement>('save-as').disabled=!active||locked||!!documentModel?.metadata.mxProjectComposite;
  el('layout-tabs').inert=locked;
  el('new-layer-form').inert=!!documentModel?.metadata.mxProjectComposite||!!bim;
  el<HTMLButtonElement>('project-trigger').disabled = locked;
  el<HTMLButtonElement>('clear').disabled = locked;
  el<HTMLButtonElement>('open-project-top').disabled = locked;
  el<HTMLButtonElement>('save-project-top').disabled = locked || !project?.hasContent;
  el<HTMLButtonElement>('open').disabled = locked;
  navigation?.refresh();
}
function updateProperties(file?: File) {
  const count = documentModel?.entities.length ?? 0;
  const format = file ? file.name.split('.').pop()!.toUpperCase() : '—';
  const layers = layersForView().length;
  for (const [id, value] of Object.entries({ 'file-count': active ? '1 archivo' : '0 archivos', 'stat-files': active ? '1' : '0', 'stat-layers': String(layers), 'stat-entities': count.toLocaleString('es-PE'), 'stat-format': format, 'prop-format': format, 'prop-size': file ? `${(file.size / 1024).toLocaleString('es-PE', { maximumFractionDigits: 1 })} KB` : '—', 'context-name': currentName || 'Sin plano abierto', 'file-type': active ? format : 'CAD' })) el(id).textContent = value;
  const units: Record<number, string> = { 0: 'Sin unidad', 1: 'Pulgadas', 2: 'Pies', 4: 'Milímetros', 5: 'Centímetros', 6: 'Metros', 7: 'Kilómetros' };
  el('prop-units').textContent = units[Number(documentModel?.header?.$INSUNITS ?? documentModel?.header?.INSUNITS)] ?? documentModel?.units ?? '—';
  const host = el('entity-types'); host.replaceChildren();
  const counts = new Map<string, number>();
  for (const entity of documentModel?.entities ?? []) { const type = entity.type || 'OTROS'; counts.set(type, (counts.get(type) ?? 0) + 1); }
  for (const [type, total] of [...counts].sort((a,b) => b[1] - a[1])) {
    const row = document.createElement('div'); row.className = 'entity-row';
    const label = document.createElement('span'); label.textContent = type;
    const value = document.createElement('strong'); value.textContent = total.toLocaleString('es-PE');
    row.append(label, value); host.append(row);
  }
  if (!counts.size) { const p = document.createElement('p'); p.className = 'small-note'; p.textContent = 'Carga un plano para consultar su contenido.'; host.append(p); }
}
function notice(message: string, error = false) { const n = el('notice'); n.textContent = message; n.classList.toggle('error', error); n.hidden = false; }
let drawingDiagnostics:Diagnostic[]=[];
function renderDiagnostics(){
  const host=el('drawing-warning-list'),filter=el<HTMLSelectElement>('diagnostic-filter').value;host.replaceChildren();
  for(const item of drawingDiagnostics.filter(i=>filter==='all'||i.group===filter)){const p=document.createElement('p');p.textContent=item.message;const advice=document.createElement('small');advice.style.display='block';advice.textContent=item.action;p.append(advice);host.append(p);}
  const counts=diagnosticSummary(drawingDiagnostics);el('diagnostic-summary').textContent=`${counts.resources} recursos pendientes · ${counts.approximate} aproximaciones · ${counts.unsupported} limitaciones · ${counts.reader} avisos del lector`;
  el('drawing-warnings').hidden=!drawingDiagnostics.length;el('warning-count').textContent=String(drawingDiagnostics.length);
}
function showDrawingWarnings(warnings:string[]){
  const missing=viewer.getMissingReferences();
  drawingDiagnostics=diagnostics([...warnings,...(documentModel?fidelityWarnings(documentModel):[]),...(selectedSheet?.warnings??[]),...missing.map(r=>'Falta símbolo SHX: '+r.fileName)]);renderDiagnostics();
}
el('diagnostic-open').onclick=()=>{if(!documentModel||bim)return;document.querySelector('.shell')!.classList.add('has-selection');el<HTMLDetailsElement>('drawing-warnings').open=true;document.querySelector('.properties .panel-content')?.scrollTo({top:0});};
el('diagnostic-filter').onchange=renderDiagnostics;
el('diagnostic-export').onclick=()=>{
  const result=viewer.getLoadResult(),report={version:1,filename:currentName,scope:selectedSheet?.name??'Model',summary:diagnosticSummary(drawingDiagnostics),diagnostics:drawingDiagnostics,loadMs:result?.elapsedMs,render3D:currentCad3D()?.metrics,layouts:sheetsOf(documentModel).map(s=>({name:s.name,width:s.width,height:s.height,units:s.units,viewports:s.viewports.length})),note:'Diagnóstico del visor; no certifica equivalencia visual con AutoCAD. No incluye geometría ni archivos de referencia.'};
  const url=URL.createObjectURL(new Blob([JSON.stringify(report,null,2)],{type:'application/json'})),a=document.createElement('a');a.href=url;a.download='mx-cad-diagnostico.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
};
el('notice').onclick = () => { el('notice').hidden = true; };
function renderLayers(){layerPanel?.render();}

function closeBim(){
  bim?.destroy();bim=undefined;bimHost?.remove();bimHost=undefined;
  el('viewer-bim').hidden=true;document.querySelector('.shell')!.classList.remove('bim-mode');el('layout-tabs').hidden=false;document.querySelector('.viewer-title span')!.textContent='Proyección superior · Geometría y capas';
}
async function openBim(file:File,companions:File[],state?:any,native?:NativeModel){
  if(!file.size){notice('El archivo está vacío.',true);return;}
  controller=new AbortController();const signal=controller.signal;controls();el('busy').hidden=false;el('notice').hidden=true;el('progress-text').textContent='Abriendo modelo 3D…';
  const host=document.createElement('div');host.className='bim-surface';host.style.visibility='hidden';el('viewer-bim').append(host);
  let candidate:BimViewer|BlockViewer|undefined;
  try{
    const blockFile=/\.(dm|dmx|csv|txt|tsv)$/i.test(file.name);
    if(blockFile){const {BlockViewer}=await import('./block-viewer');candidate=new BlockViewer(host);}else{const {BimViewer}=await import('./bim-viewer');candidate=new BimViewer(host,!!native);}
    if(signal.aborted)throw new DOMException('Cancelado','AbortError');const result=native?await (candidate as BimViewer).loadNativeMsr(file,native.result,native.report,signal,native.parts):await (candidate as any).load(file,companions,signal,(message:string)=>el('progress-text').textContent=message,state?.block?.tableSpec,state?.block?.dmSector,state?.block?.overview);
    closeBim();document.querySelector('.shell')!.classList.remove('project-composite');view3D?.destroy();view3D=undefined;is3D=false;bim=candidate;bimHost=host;if('mountTools'in candidate)candidate.mountTools(el('model-tools'));viewer.clear();documentModel=undefined;originalFile=undefined;active=false;sourceStyleDirty=false;tools?.reset(true);host.style.visibility='';el('viewer-bim').hidden=false;document.querySelector('.shell')!.classList.add('bim-mode');
    el('wire-info').hidden=true;el('viewer').hidden=true;el('viewer-paper').hidden=true;el('viewer-3d').hidden=true;el('empty').hidden=true;el('paper-info').hidden=true;el('drawing-region').hidden=true;el('layout-tabs').hidden=true;
    document.querySelectorAll<HTMLElement>('.cad-overlay,.cad-command').forEach(n=>n.hidden=true);el('viewport').dataset.view3d='true';
    document.querySelector('.viewer-title span')!.textContent='Modelo 3D · Elementos y propiedades';el('tab').textContent=file.name;el('mode-badge').textContent='MODELO BIM · 3D';el('view-label').textContent=result.format+' · 3D';el('view-hint').textContent='Arrastrar: girar · Botón derecho: desplazar · Rueda: zoom';el('zoom-label').textContent='3D';el('coordinates').textContent='MODELO BIM · LOCAL';
    currentName=file.name;fileRevision++;el('context-name').textContent=file.name;el('status').textContent=`${result.format} · ${result.count} elementos · Procesamiento local`;
    candidate.background(document.querySelector('.shell')!.classList.contains('light-view'));if(native?.parts)candidate.fit();else requestAnimationFrame(()=>{if(bim===candidate)bim?.fit()});
    if(native?.parts){
      const r=native.report;
      el('mode-badge').textContent='MSR · ESCENA CONJUNTA';
      el('coordinates').textContent='MSR · COORDENADAS ORIGINALES';
      el('status').textContent= native.parts.length+' archivos · '+r.meshes+' mallas · '+r.triangles+' triángulos · '+r.curves+' curvas';
      notice('MSR en coordenadas originales. Activa u oculta cada archivo en el árbol. '+r.warnings.filter(w=>w.includes('Anotaciones de texto')).join(' '));
    }else if(native?.report.datamine){
      el('mode-badge').textContent='DATAMINE · 3D';
      el('view-label').textContent='DATAMINE · MALLA COMPLETA';
      el('coordinates').textContent='DATAMINE · COORDENADAS ORIGINALES';
      el('status').textContent=native.report.vertices.toLocaleString()+' puntos · '+native.report.triangles.toLocaleString()+' triángulos';
      notice('Topografía o malla Datamine completa. Activa Alámbrico para ver las aristas.');
    }else if(native?.report.dxf){
      el('mode-badge').textContent='DXF · 3D';
      el('view-label').textContent='DXF · MALLA COMPLETA';
      el('coordinates').textContent='DXF · COORDENADAS ORIGINALES';
      el('status').textContent='DXF · '+native.report.records+' caras · '+native.report.triangles+' triángulos';
      notice('Superficie DXF completa · '+native.report.records.toLocaleString()+' caras. Vista individual con color del visor.');
    }else if(native){el('mode-badge').textContent='MSR NATIVO · 3D';el('view-label').textContent='MSR · MALLA COMPLETA';el('coordinates').textContent='MSR · COORDENADAS ORIGINALES';const note=native.report.warnings.find(w=>w.includes('Anotaciones de texto'));
      notice('MSR · '+native.report.triangles.toLocaleString()+' triángulos · '+native.report.curves.toLocaleString()+' curvas. '+(note??'Consulta Propiedades para ver las opciones y limitaciones.'));}else if(blockFile){el('mode-badge').textContent='MODELO DE BLOQUES · LOCAL';document.querySelector('.viewer-title span')!.textContent='Bloques · Filtros, leyendas y propiedades';}else notice('Modelo local. Selecciona elementos para ver sus propiedades básicas. NWD/NWC/NWF requieren conversión previa a IFC o glTF/GLB.');
  }catch(error){candidate?.destroy();host.remove();notice(signal.aborted?'Apertura cancelada.':`No se pudo abrir el modelo. ${error instanceof Error?error.message:String(error)}`,!signal.aborted);}
  finally{controller=undefined;el('busy').hidden=true;controls();}
}
async function open(file: File,companions:File[]=[],state?:any) {
  if (controller) return;
  if(/\.(nwd|nwc|nwf)$/i.test(file.name)){notice('NWD/NWC/NWF no se abren directamente. Convierte el modelo previamente a IFC o GLB/glTF.',true);return;}
  if(/\.(ifc|glb|gltf|dm|dmx|csv|txt|tsv)$/i.test(file.name)){await openBim(file,companions,state);return;}
  if (!/\.(dwg|dxf|zip|dmwf|msr%?)$/i.test(file.name)) { notice('Selecciona un archivo DWG, DXF, IFC, GLB o glTF.', true); return; }
  if (!file.size) { notice('El archivo está vacío. Selecciona otro plano.', true); return; }
  controller = new AbortController(); const signal=controller.signal; controls(); el('busy').hidden = false; el('notice').hidden = true;
  el('progress-text').textContent = 'Abriendo plano…';
  try {
    if(/\.(zip|dmwf)$/i.test(file.name)){
      const surface=await importSurface(file,signal,n=>el('progress-text').textContent='Leyendo Datamine… '+n+' %');
      if(!surface)throw Error('Malla Datamine vacía.');
      controller=undefined;
      await openBim(file,companions,state,surface);
      return;
    }
    if(/\.dxf$/i.test(file.name)&&file.size>=64*1024*1024){
      const surface=await importSurface(file,signal,n=>el('progress-text').textContent='Leyendo superficie DXF… '+n+' %');
      if(surface){
        controller=undefined;
        await openBim(file,companions,state,surface);
        return;
      }
      if(file.size>=512*1024*1024)throw Error('Para DXF de 512 MiB o más, separa las caras 3DFACE de las demás entidades.');
    }
    let source=file,msrReport:MsrReport|undefined;
    if(/\.msr%?$/i.test(file.name)){el('progress-text').textContent='Leyendo superficie nativa MineSight/MinePlan…';const imported=await importMsr(file,signal);if(imported.native){controller=undefined;await openBim(file,companions,state,{result:imported.native,report:imported.report});return;}source=imported.file!;msrReport=imported.report;}
    const result = await viewer.loadFile(source, { signal });
    closeBim();view3D?.destroy();view3D=undefined;
    sessionLayers.clear(); activeLayer = 'MX_TRAZOS'; el('layer-error').hidden = true;
    document.querySelector('.shell')!.classList.remove('project-composite');documentModel = viewer.renderer.getSourceDocument();sourceStyleDirty=false; active = true; currentName = file.name;originalFile=source;fileRevision++;
    selectedSheet=undefined;el('viewer-paper').hidden=true;el('paper-info').hidden=true;
    if(documentModel&&msrReport){documentModel.metadata.mxMsrSource=msrReport;documentModel.warnings.push(...msrReport.warnings);result.warnings.push(...msrReport.warnings);}
    if(documentModel)prepareReferences(documentModel);
    viewer.renderer.setDocument(documentModel!);renderSpaces();
    setView3D(false,false);
    let faceMin=Infinity,faceMax=-Infinity;for(const e of documentModel?.entities??[])if(e.type==='3DFACE'||e.meshFaces){for(const p of (e.meshVertices??e.vertices??e.points??[]) as {z?:number}[]){faceMin=Math.min(faceMin,p.z??0);faceMax=Math.max(faceMax,p.z??0);}}const spatialFaces=faceMax-faceMin>1e-7;modelSpatialFaces=spatialFaces;
    tools?.reset(spatialFaces);
    prepareRegions();
    if(spatialFaces||msrReport){setView3D(true);if(msrReport&&!spatialFaces)currentCad3D()?.preset('top');}
    const heights=is3D?currentCad3D()?.heightSummary:heightSummary(worldShapes(documentModel!));workElevation=heights&&Math.abs(heights.max-heights.min)<1e-7?heights.min:undefined;
    el('empty').hidden = true;
    el('filename').textContent = file.name; el('tab').textContent = file.name;
    el('filemeta').textContent = `${msrReport?'MSR (superficie experimental)':result.format.toUpperCase()} · ${(file.size / 1024).toLocaleString('es-PE', { maximumFractionDigits: 1 })} KB`;
    el<HTMLInputElement>('search').value = ''; renderLayers(); updateProperties(file);
    el('status').textContent = `${documentModel?.entities.length.toLocaleString('es-PE') ?? 0} entidades · ${el('layer-count').textContent} capas · ${(result.elapsedMs / 1000).toFixed(2)} s`;
    showDrawingWarnings(result.warnings);
    if (!documentModel?.entities.length) notice('El archivo se abrió, pero no contiene geometría 2D visible compatible.');
  } catch (error) {
    const cancelled = signal.aborted;
    notice(cancelled ? 'Apertura cancelada.' : /\.msr%?$/i.test(file.name)?`No se pudo importar el MSR. ${error instanceof Error?error.message:String(error)}`:`No se pudo leer el plano. Puede estar dañado o utilizar una versión no compatible. ${error instanceof Error ? error.message : ''}`, !cancelled);
  } finally { controller = undefined; el('busy').hidden = true; renderSpaces();controls(); }
}
const input = el<HTMLInputElement>('file-input');
const selectFile = () => { if (!controller) input.click(); };
el('open').onclick = selectFile;
async function openFiles(files:File[]){
 if(controller||projectBusy)return;
 if(files.some(f=>/\.(rar|zip)$/i.test(f.name))){
  const operation=new AbortController();
  controller=operation;
  el('busy').hidden=false;el('progress-text').textContent='Leyendo archivo comprimido en el equipo…';controls();
  try{
   files=await expandArchives(files,operation);
  }catch(error){
   notice(operation.signal.aborted?'Apertura cancelada.':`No se pudo abrir el ${files.every(f=>/\.rar$/i.test(f.name))?'RAR':'archivo comprimido'}. ${error instanceof Error?error.message:''}`,!operation.signal.aborted);
   return;
  }finally{controller=undefined;el('busy').hidden=true;controls();}
 }
 if(files.some(f=>/\.(nwd|nwc|nwf)$/i.test(f.name))){
  notice('NWD/NWC/NWF no se abren directamente. Convierte el modelo previamente a IFC o GLB/glTF.',true);return;
 }
 if(files.some(f=>/\.(pt|tr)$|(?:pt|tr)\.dm$/i.test(f.name))){
  const operation=new AbortController();
  controller=operation;
  el('busy').hidden=false;el('progress-text').textContent='Leyendo malla Datamine (.pt + .tr)…';controls();
  try{
   const {importWireframes}=await import('./datamine-wireframe');
   files=await importWireframes(files);
   if(operation.signal.aborted)return;
  }catch(error){
   notice(error instanceof Error?error.message:'No se pudo leer la malla Datamine.',true);
   return;
  }finally{controller=undefined;el('busy').hidden=true;controls();}
 }
 await project?.add(files);
}

input.onchange = () => { const files=Array.from(input.files??[]);input.value='';if(files.length)openFiles(files); };
el('cancel').onclick = () => controller?.abort();
el('plus').onclick=()=>navigation?.change(()=>navigationAdapter().zoom(1.25));el('minus').onclick=()=>navigation?.change(()=>navigationAdapter().zoom(.8));el('fit').onclick=()=>navigation?.change(()=>fitDrawing());
el('drawing-region').onchange = () => { regionIndex=Number(el<HTMLSelectElement>('drawing-region').value);fitDrawing(); };
el('search').oninput = renderLayers;
el('active-layer').onchange = () => { activeLayer = el<HTMLSelectElement>('active-layer').value; renderLayers(); };
el('new-layer-form').onsubmit = e => {
  e.preventDefault();const input=el<HTMLInputElement>('new-layer-name'),name=input.value.trim(),color=el<HTMLInputElement>('new-layer-color').value;
  if(documentModel)layerPanel?.create(name,color);else{if(!name||/[<>/\\":;?*|=]/.test(name)||sessionLayers.has(name))return;sessionLayers.set(name,{name,color,isVisible:true});activeLayer=name;renderLayers();}
  if(el('layer-error').hidden)input.value='';
};
function clearWorkspace() {
  el('viewport').classList.remove('file-view-hidden');
  if (controller) return;
  closeBim();view3D?.destroy();view3D=undefined;sourceStyleDirty=false;viewer.clear();fileRevision++;
  selectedSheet=undefined;el('viewer-paper').hidden=true;el('paper-info').hidden=true;
  setView3D(false);
  zoomReferenceScale=undefined;viewer.clear(); active = false;modelSpatialFaces=false; documentModel = undefined; currentName = '';originalFile=undefined;workElevation=undefined;
  sessionLayers.clear(); activeLayer = 'MX_TRAZOS'; el('layer-error').hidden = true;
  tools?.reset();
  regions=[];regionIndex=0;el('drawing-region').hidden=true;
  el('drawing-warnings').hidden=true;
  el('empty').hidden = true; el('notice').hidden = true;
  el('filename').textContent = 'Ningún archivo abierto'; el('filemeta').textContent = 'Formatos DWG y DXF'; el('tab').textContent = 'Visor de planos';
  el('status').textContent = 'Listo para abrir un plano'; el('coordinates').textContent = 'MX CAD · LOCAL';
  el<HTMLInputElement>('search').value = ''; renderLayers(); renderSpaces();updateProperties(); controls();
};
function closeGeneral(){
  document.querySelector<HTMLDetailsElement>('.general')!.open=false;
  showExtraTools(false);
}
el('panel-toggle').onclick = () => {
  closeGeneral();
  if(compactLayout.matches){
    const opened=workspaceShell.matches('.compact-files,.compact-properties');
    compactPanel(opened?undefined:'files');
    return;
  }
  const hidden = document.querySelector('.shell')!.classList.toggle('panels-hidden');
  el('panel-toggle').setAttribute('aria-pressed', String(hidden));
  requestAnimationFrame(() => viewer.resize());
};
const compactLayout=matchMedia('(max-width: 1050px)');
const condensedToolbar=matchMedia('(max-width: 780px)');
const workspaceShell=document.querySelector<HTMLElement>('.shell')!;
function compactPanel(panel?: 'files' | 'properties') {
  for (const name of ['files','properties'] as const) {
    workspaceShell.classList.toggle('compact-'+name,name===panel);
    el('compact-'+name).setAttribute('aria-expanded',String(name===panel));
  }
}
for (const [name,collapse] of [['files','collapse-left'],['properties','collapse-right']] as const) {
  const button=el('compact-'+name);
  button.onclick=()=>{
    workspaceShell.classList.remove('workspace-maximized');
    el('maximize').setAttribute('aria-pressed','false');
    compactPanel(button.getAttribute('aria-expanded')==='true'?undefined:name);
  };
  el(collapse).addEventListener('click',event=>{
    if(!compactLayout.matches)return;
    event.stopImmediatePropagation();
    compactPanel();
    button.focus();
  },true);
}
compactLayout.addEventListener('change',()=>compactPanel());
const moreTools=el('more-tools'),extraTools=el('extra-tools');
function showExtraTools(open:boolean) {
  moreTools.setAttribute('aria-expanded',String(open));
  extraTools.classList.toggle('extra-tools-open',open);
}
moreTools.onclick=()=>showExtraTools(moreTools.getAttribute('aria-expanded')!=='true');
condensedToolbar.addEventListener('change',()=>showExtraTools(false));
document.addEventListener('pointerdown',event=>{
  if(condensedToolbar.matches && event.target instanceof Node &&
     !extraTools.contains(event.target) && !moreTools.contains(event.target))showExtraTools(false);
});
window.addEventListener('keydown',event=>{
  if(event.key!=='Escape'||document.querySelector('dialog[open]'))return;
  if(compactLayout.matches){
    const openPanel=workspaceShell.classList.contains('compact-files')?'files':workspaceShell.classList.contains('compact-properties')?'properties':undefined;
    if(openPanel){compactPanel();el('compact-'+openPanel).focus();}
  }
  if(condensedToolbar.matches&&moreTools.getAttribute('aria-expanded')==='true'){showExtraTools(false);moreTools.focus();}
});
function setBackground(light: boolean) {
  bim?.background(light);
  view3D?.background(light);
  viewer.setCanvasOptions({ background: light ? '#f4f5f7' : '#111d31', foreground: light ? '#192844' : '#e4ebf3' });
  document.querySelector('.shell')!.classList.toggle('light-view', light);
  el('background-dark').setAttribute('aria-pressed', String(!light)); el('background-light').setAttribute('aria-pressed', String(light));
  document.querySelector<HTMLDetailsElement>('.general')!.open = false;
}
el('background-dark').onclick = () => setBackground(false);
el('background-light').onclick = () => setBackground(true);
el('load-shx').onclick=()=>el<HTMLInputElement>('shx-input').click();
el<HTMLInputElement>('shx-input').onchange=async e=>{
  const input=e.target as HTMLInputElement;
  try{for(const file of input.files??[]){await viewer.addReferenceFile(file);project?.resource(file);}showDrawingWarnings(viewer.getLoadResult()?.warnings??[]);tools?.refresh();}
  catch(error){notice(`No se pudo cargar la referencia SHX: ${error instanceof Error?error.message:String(error)}`,true);}
  finally{input.value='';}
};
el('load-references').onclick=()=>el<HTMLInputElement>('reference-input').click();
el<HTMLInputElement>('reference-input').onchange=async e=>{
  const input=e.target as HTMLInputElement;if(!documentModel||controller)return;
  try{
    for(const file of input.files??[]){await loadLocalReference(documentModel,file,viewer);project?.resource(file);}
    const state=viewer.renderer.getViewState();viewer.renderer.setDocument(documentModel);viewer.renderer.setViewState(state);
    if(selectedSheet)paperView?.setSheet(documentModel,selectedSheet,false);
    showDrawingWarnings(viewer.getLoadResult()?.warnings??[]);renderLayers();tools?.refresh();
    notice('Referencias locales procesadas. Revisa los avisos de fidelidad y archivos pendientes.');
  }catch(error){notice(String(error),true);}finally{input.value='';}
};
el('export').onclick = async () => {
  closeGeneral();
  try {
    if(bim&&'png'in bim){bim.png(true);return;}
    if(selectedSheet)paperView?.draw();else if(is3D)view3D?.draw();bim?.render();
    const canvas = bim ? bim.canvas : selectedSheet ? paperView!.canvas : is3D ? view3D!.canvas : await tools!.composite(await viewer.captureCanvas());
    const link = document.createElement('a'); link.href = canvas.toDataURL('image/png'); link.download = currentName.replace(/\.(dwg|dxf|msr%?|ifc|glb|gltf)$/i, '') + (selectedSheet?'_'+selectedSheet.name.replace(/[^a-z0-9_-]/gi,'_'):'') + '.png'; document.body.append(link); link.click(); link.remove();
  } catch (error) { notice(`No se pudo exportar la vista: ${String(error)}`, true); }
};
const viewport = el('viewport');
window.addEventListener('dragover', e => e.preventDefault());
window.addEventListener('drop', e => e.preventDefault());
viewport.addEventListener('dragover', e => { e.preventDefault(); viewport.classList.add('dragging'); });
viewport.addEventListener('dragleave', e => { if (!viewport.contains(e.relatedTarget as Node)) viewport.classList.remove('dragging'); });
viewport.addEventListener('drop', e => { e.preventDefault(); viewport.classList.remove('dragging'); const files=Array.from(e.dataTransfer?.files??[]);if(files.length)openFiles(files); });
window.addEventListener('keydown', e => {
  if(e.key==='Escape'){const canvas=navigationAdapter().canvas;if(pointerActive)canvas.dispatchEvent(new PointerEvent('pointercancel',{pointerId:activePointer,bubbles:true}));pointerActive=false;if(canvas.hasPointerCapture(activePointer))canvas.releasePointerCapture(activePointer);if(el('viewport').hasPointerCapture(activePointer))el('viewport').releasePointerCapture(activePointer);tools?.escape();view3D?.escape();paperView?.escape();bim?.escape();const n=el('notice');if(!n.classList.contains('error'))n.hidden=true;}
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
    e.preventDefault();
    if (!document.querySelector('dialog[open]')) el('save-project-top').click();
  } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'o') { e.preventDefault(); selectFile(); }
  else if (!(e.target instanceof HTMLInputElement) && (active||!!bim) && !controller && e.key.toLowerCase() === 'f') navigation?.change(()=>fitDrawing());
});
tools = new CadTools(viewer, {
  activeLayer: () => activeLayer,
  visible: name => { const layer = layersForView().find(layer => layer.name === name); return layer?.isVisible !== false && !layer?.isFrozen; },
  color: name => { const color = layersForView().find(layer => layer.name === name)?.color; return typeof color === 'string' ? color : defaultDrawingColor; },
  layers: () => [...sessionLayers.values()],
  created: name => { if (!layersForView().some(layer => layer.name === name)) sessionLayers.set(name, { name, color: defaultDrawingColor, isVisible: true }); renderLayers(); }
});
function navigationAdapter():NavigationAdapter {
  const context=bim?'bim':selectedSheet?'paper':is3D?'wire':'model';
  const enabled=!!(active||bim||is3D||draftStore.files.some(file=>file.visible&&file.entities.length>0))&&!controller&&!projectBusy&&!el('viewport').classList.contains('file-view-hidden');
  if(bim)return {key:fileRevision+':bim',revision:fileRevision,context,enabled,canvas:bim.canvas,orbit:bim.orbitNavigation,state:()=>bim!.getState(),restore:s=>bim!.setState(s),zoom:f=>bim!.zoom(f),fit:()=>bim!.fit(),window:b=>bim!.zoomWindow(b),setMode:m=>bim!.setInteractionMode(m),preset:v=>bim!.preset(v)};
  if(selectedSheet&&paperView)return {key:fileRevision+':paper:'+selectedSheet.id,revision:fileRevision,context,enabled,canvas:paperView.canvas,state:()=>paperView!.getState(),restore:s=>paperView!.setState(s),zoom:f=>paperView!.zoom(f),fit:()=>paperView!.fit(),window:b=>paperView!.zoomWindow(b),setMode:m=>paperView!.setInteractionMode(m)};
  if(is3D&&view3D)return {key:fileRevision+':wire',revision:fileRevision,context,enabled,canvas:view3D.canvas,orbit:view3D.orbitNavigation,state:()=>view3D!.getState(),restore:s=>view3D!.setState(s),zoom:f=>view3D!.zoom(f),fit:()=>view3D!.fit(),window:b=>view3D!.zoomWindow(b),setMode:m=>view3D!.setInteractionMode(m),preset:v=>{if(v==='top'&&!view3D!.metrics.triangles)setView3D(false);else view3D!.preset(v);}};
  return {key:fileRevision+':model',revision:fileRevision,context:'model',enabled,canvas:viewer.canvas,state:()=>viewer.renderer.getViewState(),restore:s=>viewer.renderer.setViewState(s),zoom:f=>viewer.renderer.zoom(f),fit:()=>fitDrawing(),window:b=>{const state=viewer.renderer.getViewState(),center=viewer.renderer.screenToWorld({x:b.x+b.width/2,y:b.y+b.height/2});viewer.renderer.setViewState({centerX:center.x,centerY:center.y,scale:state.scale*Math.min(viewer.canvas.clientWidth/b.width,viewer.canvas.clientHeight/b.height)});},mode:()=>tools?.getNavigationMode()??'select',setMode:m=>{if(m==='orbit'){setView3D(true);return;}tools?.setNavigationMode(m==='pan'?'pan':'select');},preset:v=>{if(v==='top')fitDrawing();else{setView3D(true);view3D?.preset(v);}}};
}
navigation=new Navigation(navigationAdapter);

if(location.hostname==='127.0.0.1'&&new URLSearchParams(location.search).get('benchmark')==='1'){
  (window as any).mxCadBenchmark={
    zoom:(f:number)=>selectedSheet?paperView!.zoom(f):viewer.renderer.zoom(f),
    pan:(dx:number,dy:number)=>{if(selectedSheet){const v=(paperView as any).view;v.centerX-=dx/v.scale;v.centerY+=dy/v.scale;paperView!.draw();}else viewer.renderer.panByScreenDelta(dx,dy);},
    sheet:(i:number)=>selectSpace(sheetsOf(documentModel)[i].id),
    paper:()=>paperView,cad3D:()=>view3D,model:()=>bim,blocks:()=>bim&&'metrics'in bim?bim:undefined,document:()=>documentModel,
    canvas:()=>selectedSheet?paperView!.canvas:viewer.canvas
  };
}

window.addEventListener('beforeunload', () => {bim?.destroy();view3D?.destroy();paperView?.destroy();viewer.destroy();}); controls();




const saveDialog=document.createElement('dialog');saveDialog.className='save-dialog';saveDialog.innerHTML='<h2>Guardar como DXF</h2><p id="save-details"></p><p>DWG editado no disponible con el motor actual. Las referencias externas y fuentes se mantienen vinculadas; no se incrustan.</p><label>Nombre <input id="save-name" value="plano.dxf"></label><div><button id="save-cancel">Cancelar</button><button id="save-confirm">Guardar DXF</button></div>';document.body.append(saveDialog);
el('save-cancel').onclick=()=>saveDialog.close();
el('save-as').onclick=()=>{if(!originalFile||bim)return;el<HTMLInputElement>('save-name').value=currentName.replace(/\.(dwg|dxf|msr%?)$/i,'')+'-editado.dxf';el('save-details').textContent=/\.dwg$/i.test(currentName)?'Conversión local DWG → DXF mediante LibreDWG. Objetos propietarios, proxies y funciones no compatibles pueden perderse. Comprueba el resultado en AutoCAD.':'Se conserva el contenido del DXF ASCII original, incluidos registros no dibujados, bloques y Layouts. Se aplican cambios de color y se añaden trazos confirmados. Las mediciones temporales se excluyen.';if(documentModel?.metadata.mxMsrSource)el('save-details').textContent='Exportación DXF de la geometría MSR compatible y sus cambios. No es escritura MSR ni conserva en el DXF los atributos, materiales u objetos nativos no recuperados. El archivo MSR original se mantiene dentro del proyecto.';if(documentModel?.metadata.mxRecoveredTables)el('save-details').textContent+=' Las tablas recuperadas mediante su gráfico original no conservan una estructura de celdas editable en esta conversión; comprueba las tablas y los OLE en la copia DXF.';saveDialog.showModal();};
el('save-confirm').onclick=async()=>{
 if(!originalFile||!tools)return;const source=originalFile,edits=tools.edits.changes;saveDialog.close();controller=new AbortController();const signal=controller.signal;el('busy').hidden=false;el('progress-text').textContent='Preparando DXF local…';controls();
 try{let bytes=new Uint8Array(await source.arrayBuffer());if(/\.dwg$/i.test(source.name))bytes=await new Promise<Uint8Array<ArrayBuffer>>((resolve,reject)=>{const worker=new Worker(new URL('./dwg-export-worker.ts',import.meta.url),{type:'module'});const finish=(error?:Error,result?:Uint8Array<ArrayBuffer>)=>{clearTimeout(timer);worker.terminate();signal.removeEventListener('abort',abort);error?reject(error):resolve(result!);};const abort=()=>finish(new DOMException('Cancelado','AbortError'));signal.addEventListener('abort',abort,{once:true});const timer=setTimeout(()=>finish(Error('La conversión excedió 120 segundos')),120000);worker.onerror=()=>finish(Error('No se pudo ejecutar la conversión local'));worker.onmessage=e=>{if(e.data.error)finish(Error(e.data.error));else finish(undefined,new Uint8Array(e.data.bytes));};worker.postMessage({bytes:bytes.buffer,wasmPath:new URL('wasm/',document.baseURI).href},[bytes.buffer]);});
 const changes=new Map<string,import('./entity-edits').ColorEdit>();for(const [entity,value]of edits){if(!entity.handle)throw Error('Una entidad modificada no tiene identificador DXF; no se exportó para evitar perder cambios.');changes.set(entity.handle.toUpperCase(),value);}
 if(signal.aborted)throw new DOMException('Cancelado','AbortError');const filtered=patchDxfLayerOperations(bytes,documentModel?layerOperations(documentModel):[]);const liveHandles=new Set(documentModel?[...entityPaths(documentModel).values()].map(e=>e.handle?.toUpperCase()):[]);for(const key of changes.keys())if(!liveHandles.has(key))changes.delete(key);const output=patchDxf(filtered,changes,tools.sessionDrawings(),[...sessionLayers.values()]);const url=URL.createObjectURL(new Blob([output as BlobPart],{type:'application/dxf'})),a=document.createElement('a');a.href=url;a.download=el<HTMLInputElement>('save-name').value.replace(/\.(dwg|dxf)$/i,'')+'.dxf';a.click();setTimeout(()=>URL.revokeObjectURL(url),10000);notice('Copia DXF descargada. Reábrela para comprobar el contenido.');
 }catch(error){notice(signal.aborted?'Guardado cancelado.':String(error),!signal.aborted);}finally{controller=undefined;el('busy').hidden=true;controls();}
};
el('maximize').onclick=()=>{const shell=document.querySelector('.shell')!,max=shell.classList.toggle('workspace-maximized');el('maximize').setAttribute('aria-pressed',String(max));requestAnimationFrame(()=>{viewer.resize();if(selectedSheet)paperView?.fit();});};
viewport.addEventListener('mx:axes',e=>drawAxes(el<SVGSVGElement & HTMLElement>('axis-indicator'),(e as CustomEvent).detail));
viewport.addEventListener('mx:frame-selection',()=>navigation?.change(()=>view3D?.fitSelection()));
viewport.addEventListener('mx:objectselect',e=>{const detail=(e as CustomEvent).detail,origin=bim&&'getWorldOrigin'in bim?bim.getWorldOrigin():undefined;if(detail?.point&&origin)detail.worldPoint={x:detail.point.x+origin[0],y:detail.point.y+origin[1],z:(detail.point.z??0)+origin[2]};project?.entitySelection(detail);document.querySelector('.shell')!.classList.add('has-selection');});
viewport.addEventListener('mx:selectshape',e=>{project?.entitySelection();tools?.selectExternal((e as CustomEvent).detail);});
viewport.addEventListener('mx:entityedit',event=>{if(is3D||selectedSheet)sourceStyleDirty=true;if(selectedSheet&&documentModel)paperView?.setSheet(documentModel,selectedSheet,false);if(is3D&&documentModel)view3D?.updateEntity((event as CustomEvent).detail?.entity);});
drawAxes(el<SVGSVGElement & HTMLElement>('axis-indicator'),topAxes);
viewport.addEventListener('pointermove',e=>{cursorEvent=e;if(cursorFrame)return;cursorFrame=requestAnimationFrame(()=>{cursorFrame=0;const e=cursorEvent!;let label='Coordenadas del dibujo',p:{x:number;y:number;z?:number}|undefined;
 if(bim){label=bim&&'metrics'in bim?'Modelo de bloques · coordenadas del dibujo':bim.coordinateLabel();p=bim.cursorPoint(e.clientX,e.clientY);}else if(selectedSheet&&paperView){label='Papel ('+selectedSheet.units+') · X / Y';const r=paperView.canvas.getBoundingClientRect();p=paperView.paperPoint(e.clientX-r.left,e.clientY-r.top);}else if(is3D&&view3D){label='Punto sobre superficie · coordenadas del dibujo';if(!e.buttons)p=view3D.cursorPoint(e.clientX,e.clientY);}else if(active){const r=viewer.canvas.getBoundingClientRect();p={...drawingPoint(viewer.renderer.screenToWorld({x:e.clientX-r.left,y:e.clientY-r.top}),documentModel),z:workElevation};}
 const f=(n:number|undefined)=>n===undefined?'—':selectedSheet?coordinateFormatter.format(n):measurementNumber(n);el('cursor-coordinates').textContent=selectedSheet?`${label}: ${f(p?.x)} / ${f(p?.y)} · Elevación: —`:`${label} · Norte: ${f(p?.y)} | Este: ${f(p?.x)} | Elevación: ${f(p?.z)} · ${displayUnit()} (visualización)`;
 });});
viewport.addEventListener('pointerleave',()=>{if(cursorFrame)cancelAnimationFrame(cursorFrame);cursorFrame=0;el('cursor-coordinates').textContent='Coordenadas del dibujo · Norte: — | Este: — | Elevación: —';});

window.addEventListener('pointerdown',e=>{if(viewport.contains(e.target as Node)){activePointer=e.pointerId;pointerActive=true;}},true);window.addEventListener('pointerup',()=>pointerActive=false,true);window.addEventListener('pointercancel',()=>pointerActive=false,true);

el('clear').onclick=()=>void project?.newProject();
project=new ProjectManager({
 locked:busy=>{projectBusy=busy;controls();},
 jointDatamine:async (entries,docs,models)=>{
   if(!bim||!('attachLayers' in bim))throw Error('Abre el modelo de bloques para combinar la escena.');
   const view=bim,operation=new AbortController(),layers:import('./scene-layer').SceneLayer[]=[];
   controller=operation;el('busy').hidden=false;controls();
   let faces=0,grouped=0;
   const {GeometryReader}=await import('./scene-layer');
   const decoder=new GeometryReader();
   // Reserve room for the browser, the active model and GPU copies.
   const memory=(navigator as Navigator & {deviceMemory?:number}).deviceMemory??4;
   const budget={remaining:Math.floor(memory*1024**3/16)};
   const failed:string[]=[];
   try{
    for(const [i,e] of entries.entries()){
     const name=e.label??e.file.name;
     const progress=(message:string)=>el('progress-text').textContent=(i+1)+' / '+entries.length+' · '+name+' · '+message;
     progress('Preparando geometría…');
     const layer=view.createLayer(e,i?msrTint(i-1):'#779bc2');
     try{
      if(operation.signal.aborted)throw new DOMException('Cancelado','AbortError');
      if(wireFile(e.file)||(!docs.has(e.id)&&/\.dxf$/i.test(e.file.name))){
       const surface=await importSurface(e.file,operation.signal,n=>progress(n+' %'));
       if(!surface)throw Error('Malla vacía');
       layer.native(surface.result);faces+=surface.report.triangles;
      }else if(/\.dm$/i.test(e.file.name)){
       const header=datamineHeader(await e.file.slice(0,4096).arrayBuffer(),e.file.size,true);
       const {count}=datamineHeader(await e.file.slice(0,header.headerPages*header.page).arrayBuffer(),e.file.size);
       layer.blockCount=count;
       await layer.dm(operation.signal,decoder,budget,(signal,initial)=>
        view.loadOverviewLayer(layer,signal,initial?progress:()=>{}));
       if(layer.grouped)grouped++;
      }else if(models.has(e.id))layer.blocks(models.get(e.id)!);
      else if(docs.has(e.id)){
       const {prepareCadOverlay}=await import('./mixed-cad');
       const data=prepareCadOverlay(docs.get(e.id)!);layer.cad(data);faces+=data.faces.length/9;
      }else if(/\.msr%?$/i.test(e.file.name)){
       const {native,report}=await importMsr(e.file,operation.signal,true);
       if(!native)throw Error('Sin geometría nativa');
       layer.native(native);faces+=report.triangles;
      }
      if(!layer.blockCount&&layer.bounds().isEmpty())throw Error('Sin geometría visible');
      layers.push(layer);
     }catch(error){
      layer.dispose();
      if(operation.signal.aborted)throw error;
      failed.push(name+' · '+String(error));
     }
    }
    if(!layers.length)throw Error(failed.join(' — '));
    view.attachLayers(layers);
    el('mode-badge').textContent='DATAMINE · 3D';
    el('tab').textContent=el('context-name').textContent='Proyecto · Datamine';
    const total=view.sceneBlockCount();
    el('status').textContent=total.toLocaleString()+' bloques · '+(faces?faces.toLocaleString()+' triángulos · ':'')+(layers.length+1)+' archivos';
    notice(failed.length?'No se pudieron representar — '+failed.join(' — '):'Archivos en coordenadas originales.'+(grouped?' Se agruparon modelos según la memoria disponible. Activa un modelo para consultar sus datos.':''),!!failed.length);
   }catch(error){for(const layer of layers)layer.dispose();throw error;}
   finally{decoder.close();controller=undefined;el('busy').hidden=true;controls();}
 },
 jointMsr:async entries=>{
   const operation=new AbortController();
   controller=operation;el('busy').hidden=false;controls();
   try{
     const native=await msrScene(entries,operation.signal,s=>el('progress-text').textContent=s);
     const revision=fileRevision;
     await openBim(entries[0].file,[],undefined,native);
     if(revision===fileRevision)throw Error('No se pudo abrir la escena MSR.');
     currentName=entries.some(e=>wireFile(e.file))?'Proyecto · Datamine':'Proyecto · MSR';
     el('tab').textContent=el('context-name').textContent=currentName;
   }finally{controller=undefined;el('busy').hidden=true;controls();}
 },
 async prepareDxf(file){
  const operation=new AbortController();
  controller=operation;el('busy').hidden=false;controls();
  try{return await importSurface(file,operation.signal,n=>el('progress-text').textContent='Leyendo superficie DXF… '+n+' %');}
  finally{controller=undefined;el('busy').hidden=true;controls();}
 },
 attachDxf(items){
  if(!view3D)throw Error('Vista CAD 3D no disponible.');
  const origin=view3D.getWorldOrigin();
  const layers=items.map(({entry,surface})=>{
   const layer=new SceneLayer(entry,origin,'#799a86');
   layer.native(surface.result);layer.style(entry.color,entry.opacity);
   return layer;
  });
  view3D.attachDxf(layers);
  modelSpatialFaces=true;
  el('status').textContent=items.reduce((n,x)=>n+x.surface.report.triangles,0).toLocaleString()+' triángulos DXF · '+documentModel!.entities.length.toLocaleString()+' entidades CAD';
  el('notice').hidden=true;
 },
 meshes:id=>bim?.propertyMeshes(id)??view3D?.terrainMeshes(id)??[],
 visual:(entries,composite)=>{
  if(bim){
   for(const e of entries){
    const v=e.visual;if(v&&'mixedLook' in bim)bim.mixedLook(e.id,v);if(!v?.mode&&v?.alpha===undefined&&v?.shine===undefined)continue;
    const meshes=bim.propertyMeshes(e.id),key=JSON.stringify(v);
    if(!meshes.length||lastLook.get(meshes[0])===key)continue;
    for(const mesh of meshes)meshLook(mesh,v);
    lastLook.set(meshes[0],key);
    if('refreshMesh' in bim)bim.refreshMesh();else bim.render();
   }
   return;
  }
  if(view3D)for(const e of entries){
   const meshes=view3D.terrainMeshes(e.id);
   if(!meshes.length||!e.visual)continue;
   const key=JSON.stringify(e.visual);
   if(lastLook.get(meshes[0])===key)continue;
   for(const mesh of meshes)meshLook(mesh,e.visual);
   lastLook.set(meshes[0],key);view3D.draw();
  }
  const renderer=viewer.renderer as any;
  const styles=new Map(entries.filter(e=>e.visual).map(e=>[composite?e.id:'',e.visual!]));
  const widths=new Map([...styles].filter(([,v])=>v.width).map(([k,v])=>[k,v.width!]));
  const key=JSON.stringify([...widths]);
  if(renderer.fileWidths&&key!==JSON.stringify([...renderer.fileWidths])){
   renderer.fileWidths=widths;renderer.render();
  }
  view3D?.applyVisual(styles);
 },
 fileAppearance:(id,color,opacity)=>{
   if(bim&&'setSourceStyle'in bim)bim.setSourceStyle(id,color,opacity);
   else view3D?.setProjectStyle(id,color,opacity);
 },
 context:()=>({mixed:bim&&'getMixedSession'in bim?bim.getMixedSession():undefined}),
 fileVisibility:(id,visible)=>{if(view3D?.terrainVisible(id,visible))return true;if(bim&&'setFileVisible'in bim){el('viewport').classList.remove('file-view-hidden');bim.setFileVisible(visible,id);return true;}const mapping=documentModel?.metadata.mxSourceLayers as Record<string,{id:string;visible:boolean;frozen:boolean}>|undefined;if(!mapping&&documentModel&&!documentModel.metadata.mxProjectComposite){el('viewport').classList.toggle('file-view-hidden',!visible);if(!visible)tools?.escape();controls();return true;}if(!mapping||!view3D||!documentModel)return false;const states=(documentModel.metadata.mxFileVisibility??={}) as Record<string,boolean>;states[id]=visible;for(const [key,source]of Object.entries(mapping))if(source.id===id&&documentModel.layers[key]){documentModel.layers[key].isVisible=visible&&source.visible;documentModel.layers[key].isFrozen=source.frozen;}view3D.updateAppearance();return true;},
 selectItem:id=>{if(bim&&'selectItem'in bim)bim.selectItem(id);},
 inspect:()=>{tools?.clearSelection();bim?.escape();},
 space:id=>selectSpace(id),
 layer:(id,name,visible)=>{if(bim&&'setCadLayer'in bim){bim.setCadLayer(id,name,visible);return;}if(!documentModel)return;const mapping=documentModel.metadata.mxSourceLayers as Record<string,{id:string;layer:string;visible:boolean;frozen:boolean}>|undefined;for(const[key,l]of Object.entries(documentModel.layers))if(mapping?mapping[key]?.id===id&&mapping[key]?.layer===name:key===name){if(mapping?.[key]){mapping[key].visible=visible;mapping[key].frozen=false;}const states=documentModel.metadata.mxFileVisibility as Record<string,boolean>|undefined;l.isVisible=visible&&states?.[id]!==false;l.isFrozen=false;}if(selectedSheet)paperView?.setSheet(documentModel,selectedSheet,false);else if(is3D)view3D?.updateAppearance();else{const state=viewer.renderer.getViewState();viewer.renderer.setDocument(documentModel);viewer.renderer.setViewState(state);tools?.setNavigationMode('select');tools?.refresh();}renderLayers();},
 fit:id=>{if(bim&&'fitFile'in bim)bim.fitFile(id);else if(view3D)view3D.fitFile(id);else navigationAdapter().fit();},
 open:async(file,companions,state)=>{const revision=fileRevision;await open(file,companions,state);return fileRevision!==revision;},
 capture:()=>{
  if(bim)return{info:'describe'in bim?bim.describe():undefined,blocks:'modelData'in bim?bim.modelData():undefined,state:{kind:'model',worldOrigin:('metrics'in bim||bim.describe().msr)?bim.getWorldOrigin():null,view:bim.getState(),block:'getSession'in bim?bim.getSession():null,mixed:'getMixedSession'in bim?bim.getMixedSession():undefined}};
  if(!documentModel)return{state:null};
  const paths=entityPaths(documentModel),keys=new Map([...paths].map(([key,e])=>[e,key]));
  return{doc:documentModel,state:{kind:'cad',worldOrigin:is3D?view3D?.getWorldOrigin():null,activeLayer,space:selectedSheet?.id??(is3D?'3d':'model'),layerOperations:layerOperations(documentModel),view:navigationAdapter().state(),appearance:is3D?view3D?.getSession():null,layers:Object.entries(documentModel.layers).map(([key,l])=>({key,visible:l.isVisible!==false,frozen:!!l.isFrozen})),sessionLayers:[...sessionLayers.values()],measurements:tools?.captureMeasurements(),drawings:tools?.projectDrawings()??[],edits:[...(tools?.edits.changes??[])].filter(([e])=>keys.has(e)).map(([e,color])=>({key:keys.get(e),color}))}};
 },
 restore:async(state,resources)=>{
  if(documentModel)for(const f of resources)await loadLocalReference(documentModel,f,viewer);
  if(!state){if(documentModel){const v=viewer.renderer.getViewState();viewer.renderer.setDocument(documentModel);viewer.renderer.setViewState(v);}return;}
  validateProjectView(state);
  if(bim&&'describe'in bim&&bim.describe().msr?.indexed&&state.kind==='cad'){
   bim.preserveLegacyCadState(state);
   if(state.view.position&&state.view.target){const view=structuredClone(state.view),origin=bim.getWorldOrigin();if(state.worldOrigin){for(const key of ['position','target'])view[key]=view[key].map((v:number,i:number)=>v+state.worldOrigin[i]-origin[i]);rebaseOrbitPivot(view,state.worldOrigin,origin);}bim.setState(view);}
   notice('La malla MSR se ha recuperado completa. Los ajustes CAD de la representación anterior se conservan en el proyecto, separados de esta malla; no se aplican a índices que antes eran incorrectos.');return;
  }
  if(bim){if(state.block&&'restoreSession'in bim)bim.restoreSession(state.block);if(state.mixed&&'restoreMixed'in bim)bim.restoreMixed(state.mixed);bim.setState(state.view);return;}
  if(!documentModel||state.kind!=='cad')throw Error('Estado del archivo incompatible.');
  if(!Array.isArray(state.layers)||!Array.isArray(state.edits)||!Array.isArray(state.sessionLayers))throw Error('Estado CAD no válido.');
  if(state.layerOperations?.length)replayLayerOperations(documentModel,state.layerOperations);
  for(const l of state.layers){const layer=documentModel.layers[l.key];if(layer){layer.isVisible=l.visible===true;layer.isFrozen=l.frozen===true;}}
  sessionLayers.clear();activeLayer=typeof state.activeLayer==='string'?state.activeLayer:'MX_TRAZOS';for(const layer of state.sessionLayers){if(typeof layer.name!=='string'||!/^#[0-9a-f]{6}$/i.test(layer.color))throw Error('Capa de sesión no válida.');sessionLayers.set(layer.name,layer);}
  const paths=entityPaths(documentModel);for(const e of state.edits){const entity=paths.get(e.key);if(!entity)throw Error('Entidad modificada no encontrada.');tools!.edits.set(entity,e.color);}
  viewer.renderer.setDocument(documentModel);tools?.refresh();tools?.restoreProjectDrawings(state.drawings??[]);tools?.restoreMeasurements(state.measurements);
  if(state.space==='3d'){selectSpace('model');setView3D(true);if(state.appearance)view3D?.restoreSession(state.appearance);}
  else if(state.space!=='model'){if(!sheetsOf(documentModel).some(s=>s.id===state.space))throw Error('Presentación de proyecto no encontrada.');selectSpace(state.space);}else{selectedSheet=undefined;setView3D(false);el('viewer-paper').hidden=true;el('viewer').hidden=false;}
  navigationAdapter().restore(state.view);renderLayers();renderSpaces();showDrawingWarnings(viewer.getLoadResult()?.warnings??[]);
 },
 combined:(doc,preserve)=>{
  el('viewport').classList.remove('file-view-hidden');
  document.querySelector('.shell')!.classList.add('project-composite');closeBim();view3D?.destroy();view3D=undefined;viewer.clear();documentModel=doc;originalFile=undefined;active=true;currentName='Proyecto · Vista conjunta CAD';fileRevision++;selectedSheet=undefined;regions=[];regionIndex=-1;zoomReferenceScale=undefined;sessionLayers.clear();activeLayer='MX_TRAZOS';tools?.reset(true);modelSpatialFaces=true;el('viewer-paper').hidden=true;viewer.renderer.setDocument(doc);setView3D(true);const combinedView=currentCad3D();if(combinedView){for(const[id,style]of Object.entries((doc.metadata.mxProjectStyles??{}) as Record<string,{color?:string;opacity:number}>))combinedView.setProjectStyle(id,style.color,style.opacity,false);combinedView.updateAppearance();}if(combinedView&&preserve?.view?.position&&preserve.worldOrigin){const origin=combinedView.getWorldOrigin(),view=structuredClone(preserve.view);for(const key of ['position','target'])view[key]=view[key].map((n:number,i:number)=>n+preserve.worldOrigin[i]-origin[i]);rebaseOrbitPivot(view,preserve.worldOrigin,origin);combinedView.setState(view);}const heights=combinedView?.heightSummary;workElevation=heights&&Math.abs(heights.max-heights.min)<1e-7?heights.min:undefined;modelSpatialFaces=!!combinedView?.metrics.triangles&&!!heights&&heights.max-heights.min>1e-7;el('filename').textContent=currentName;el('tab').textContent=currentName;renderSpaces();renderLayers();updateProperties();controls();
 },
 mixed:async(input:MixedInput,preserve?:any)=>{
  if(controller)throw Error('Espera a que termine la operación actual.');controller=new AbortController();const signal=controller.signal;controls();el('busy').hidden=false;el('progress-text').textContent='Preparando CAD y bloques en la misma escena…';
  const host=document.createElement('div');host.className='bim-surface';host.style.visibility='hidden';el('viewer-bim').append(host);let candidate:BlockViewer|undefined;
  try{
   const {prepareMixed}=await import('./mixed-prepare'),{BlockViewer}=await import('./block-viewer');const prepared=prepareMixed(input),source=input.blocks.find(b=>b.id===input.active)!;
   candidate=new BlockViewer(host);await candidate.loadModel(source.model,source.name,signal,message=>el('progress-text').textContent=message,prepared.origin);if(source.state?.block)candidate.restoreSession(source.state.block);candidate.attachScene(input,id=>project?.changeActiveBlock(id),prepared.warnings);
   if(preserve?.mixed){validateProjectView(preserve);candidate.restoreMixed({...preserve.mixed,origin:prepared.origin,active:input.active});}
   if(signal.aborted)throw new DOMException('Cancelado','AbortError');closeBim();view3D?.destroy();view3D=undefined;is3D=false;bim=candidate;bimHost=host;if('mountTools'in candidate)candidate.mountTools(el('model-tools'));viewer.clear();documentModel=undefined;originalFile=undefined;active=false;sourceStyleDirty=false;tools?.reset(true);fileRevision++;currentName='Proyecto · CAD y bloques';
   document.querySelector('.shell')!.classList.remove('project-composite');document.querySelector('.shell')!.classList.add('bim-mode');host.style.visibility='';el('viewer-bim').hidden=false;for(const id of ['viewer','viewer-paper','viewer-3d','wire-info','empty','paper-info','drawing-region','layout-tabs'])el(id).hidden=true;
   document.querySelectorAll<HTMLElement>('.cad-overlay,.cad-command').forEach(n=>n.hidden=true);el('viewport').dataset.view3d='true';el('tab').textContent=currentName;el('context-name').textContent=currentName;el('mode-badge').textContent='ESCENA CONJUNTA · 3D';el('view-label').textContent='CAD + BLOQUES · 3D';el('zoom-label').textContent='3D';document.querySelector('.viewer-title span')!.textContent='Coordenadas originales · Un origen visual común';el('status').textContent=`${input.cad.length} archivo(s) CAD · ${input.blocks.length} modelo(s) de bloques · Procesamiento local`;
   candidate.background(document.querySelector('.shell')!.classList.contains('light-view'));candidate.resize();if(source.state?.block)candidate.restoreSession(source.state.block);candidate.fit();if(preserve?.view){const view=structuredClone(preserve.view),previous=preserve.mixed?.origin??preserve.worldOrigin;if(previous)for(const key of ['position','target'])if(view[key])view[key]=view[key].map((n:number,i:number)=>n+previous[i]-prepared.origin[i]);if(previous)rebaseOrbitPivot(view,previous,prepared.origin);candidate.setState(view);}
  }catch(error){if(candidate!==bim){candidate?.destroy();host.remove();}throw error;}finally{controller=undefined;el('busy').hidden=true;controls();}
 },
 clear:()=>clearWorkspace(),notice,light:()=>document.querySelector('.shell')!.classList.contains('light-view'),background:setBackground
});

const projectDraftPoint = (p:import('./drafting-data').DraftPoint)=>{const view=bim??(is3D?view3D:undefined);if(view)return view.draftProject(p);const m=documentModel?.savedView?.sceneTransform;let q={...p};if(m&&documentModel?.metadata.sceneTransformApplied!==true&&documentModel?.savedView?.sceneTransformApplied!==false)q={x:m.a*p.x+m.c*p.y+m.e,y:m.b*p.x+m.d*p.y+m.f,z:p.z};const a=viewer.renderer.worldToScreen(q),r=viewer.canvas.getBoundingClientRect();return{x:a.x+r.left,y:a.y+r.top};};
const draftVisibleCad=(entity:import('./vendor/cad/core/types').CadEntity)=>{
 const layer=documentModel?.layers[entity.layer??'0'];
 return !viewport.classList.contains('file-view-hidden')&&entity.isVisible!==false&&layer?.isVisible!==false&&!layer?.isFrozen&&
  (!is3D||currentCad3D()?.isDraftEntityVisible(entity)!==false);
};
const draftingCadFiles=()=>bim&&'draftCadFiles' in bim
 ? bim.draftCadFiles().map(file=>({
  doc:file.doc,name:file.name,visible:(e:import('./vendor/cad/core/types').CadEntity)=>e.isVisible!==false&&file.visible(e.layer??'0')
 }))
 : documentModel?[{doc:documentModel,name:currentName,visible:draftVisibleCad}]:[];
installTerrain(draftingCadFiles,openFiles,()=>!controller&&!projectBusy);
extraTools.append(el('terrain-open'));
window.addEventListener('mx:draftchange',()=>{
 if(!is3D||!view3D)return;
 const solids=visibleDraftSolids();
 view3D.setDraftGeometry(solids,visibleDraftBounds(solids));
});
viewport.addEventListener('mx:draftsolidcreated',()=>{
  if(bim || selectedSheet)return;
  // The navigation command also updates its active preset and fits the new solid.
  el('nav-iso').click();
});
installDrafting({
 otherFiles:()=>project.visibleFileNames(),
 selectCad:(p,additive)=>tools?.selectAt(p.x,p.y,additive),
 deleteSessionSelection:()=>tools?.deleteSelectedDrawings()??false,
 enabled:()=>!controller&&!projectBusy&&!selectedSheet&&!el('viewport').classList.contains('file-view-hidden'),
 project:projectDraftPoint,
 solidOnCanvas:()=>is3D&&!bim,
 pickSolid:(p)=>is3D&&!bim?view3D?.pickDraftSolid(p.x,p.y):undefined,
 cadSources:(scope,selected,inFrame)=>{
  if(scope!=='draw-export'&&bim&&'describe'in bim&&bim.describe().msr?.indexed)return {sources:[],warnings:['La malla grande no se incluye en esta exportación DXF. Solo pueden exportarse trazos de la sesión; guarda el proyecto para conservar el MSR original.']};
  const native=tools?.selectedEntity();
  const entities=new Set(selected);
  if(native&&draftVisibleCad(native)&&!selected.size){
   const original=documentModel?.entities.find(e=>e===native||!!e.handle&&e.handle===native.handle);
   if(original)entities.add(original);
  }
  const results=draftingCadFiles().map(file=>cadDxfSources(file.doc,file.name,entities,scope,projectDraftPoint,inFrame,file.visible));
  return {sources:results.flatMap(result=>result.sources),warnings:[...new Set(results.flatMap(result=>result.warnings))]};
 },
 cadShapes:()=>draftingCadFiles().flatMap(file=>
  shapesFromDocument(file.doc,{world3D:true}).flatMap(shape=>
   shape.entity&&file.visible(shape.entity)&&(!shape.rootEntity||file.visible(shape.rootEntity))
    ?[{entity:shape.rootEntity??shape.entity,closed:shape.closed,points:shape.points.map(p=>({x:p.x,y:p.y,z:p.z??0}))}]
    :[]
  )
 ),
 capture:(x,y,mode,z)=>{const view=bim??(is3D?view3D:undefined);if(view)return view.draftCapture(x,y,mode,z);return tools!.draftCapture(x,y,mode,z);}
});
const blockMenu=el<HTMLDetailsElement>('block-menu');
// The first click after a mouse hover should leave the choices available.
let openedOnHover=false;
blockMenu.addEventListener('pointerenter',event=>{
  if(event.pointerType!=='mouse'||blockMenu.inert||blockMenu.open)return;
  openedOnHover=true;
  blockMenu.open=true;
});
blockMenu.addEventListener('pointerleave',event=>{
  if(event.pointerType==='mouse'&&openedOnHover){
    blockMenu.open=false;
    openedOnHover=false;
  }
});
blockMenu.addEventListener('click',event=>{
  if((event.target as HTMLElement).closest('summary')){
    if(openedOnHover&&blockMenu.open&&event.detail>0)event.preventDefault();
    openedOnHover=false;
    return;
  }
  const action=(event.target as HTMLElement).closest<HTMLElement>('[data-block-tool]')?.dataset.blockTool;
  if(!action)return;
  openedOnHover=false;blockMenu.open=false;
  if(!bim||!('blockTool' in bim)){notice('Abre un modelo de bloques para usar estas herramientas.');return;}
  if(action==='legend'||action==='filters'){
    workspaceShell.classList.remove('workspace-maximized');
    el('maximize').setAttribute('aria-pressed','false');
    el('expand-right').click();
    project?.showBlockTools();
    if(compactLayout.matches)compactPanel('properties');
  }else if(compactLayout.matches)compactPanel();
  bim.blockTool(action);
});
document.addEventListener('pointerdown',e=>{if(!blockMenu.contains(e.target as Node))blockMenu.open=false;});
document.addEventListener('keydown',e=>{if(e.key==='Escape')blockMenu.open=false;});
const drawMenu=el('draw-menu') as HTMLDetailsElement;drawMenu.addEventListener('pointerenter',event=>{if(event.pointerType==='mouse')drawMenu.open=true;});drawMenu.addEventListener('pointerleave',event=>{if(event.pointerType==='mouse'&&!drawMenu.contains(document.activeElement))drawMenu.open=false;});

viewport.addEventListener('mx:draftselect',()=>{tools?.clearSelection();bim?.escape();view3D?.escape();project?.entitySelection();});

viewport.addEventListener('mx:draftwindow',()=>tools?.clearSelection());

installMeasurementUI(measurementContext);
window.addEventListener('mx:unitschange',()=>{project?.render(false);tools?.refreshMeasurements();view3D?.refreshMeasurements();if(bim&&'refreshMeasurements'in bim&&typeof bim.refreshMeasurements==='function')bim.refreshMeasurements();if(cursorEvent)viewport.dispatchEvent(new PointerEvent('pointermove',{clientX:cursorEvent.clientX,clientY:cursorEvent.clientY}));});
el<HTMLInputElement>('component-edit').onchange=()=>{viewport.dataset.vertexEdit=String(el<HTMLInputElement>('component-edit').checked);tools?.clearSelection();view3D?.escape();};

layerPanel=new LayerPanel({doc:()=>documentModel,layers:layersForView,active:()=>activeLayer,setActive:name=>activeLayer=name,owner:()=>currentName||'Sin CAD abierto',session:sessionLayers,drawings:()=>tools?.layerDrawings()??[],readonly:()=>!!controller||projectBusy||!!documentModel?.metadata.mxProjectComposite||!!bim,
 changed:structure=>{if(!documentModel)return;const v=viewer.renderer.getViewState();if(selectedSheet)paperView?.setSheet(documentModel,selectedSheet,false);else if(is3D&&view3D){if(structure){const state=view3D.getState(),old=view3D.getWorldOrigin();view3D.setDocument({...documentModel},false);const origin=view3D.getWorldOrigin();for(const key of ['position','target'] as const)state[key]=state[key].map((n:number,i:number)=>n+old[i]-origin[i]);rebaseOrbitPivot(state,old,origin);view3D.setState(state);}else view3D.updateVisibility();}else{viewer.renderer.setDocument(documentModel);viewer.renderer.setViewState(v);}tools?.refresh();sourceStyleDirty=true;project?.layersChanged();}});renderLayers();

void project.startRecovery();
