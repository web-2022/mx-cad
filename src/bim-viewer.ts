import type {MsrPart} from './msr-scene';
import type {MsrResult} from './msr';
import type {MsrReport} from './msr-import';
import {OrbitNavigation} from './orbit-navigation';
import {draftProjection,draftCapture} from './three-drafting';
import * as T from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {modelFormat,resourceKey,type BimGeometry,type BimItem} from './bim-types';

export class BimViewer {
  private renderer:any;
  private camera:any;
  private scene=new T.Scene();
  private root=new T.Group();
  private orbit:any;
  private observer:ResizeObserver;
  private items:BimItem[]=[];
  private meshes=new Map<number,any[]>();
  private list:HTMLElement;
  private properties:HTMLElement;
  private filter:HTMLInputElement;
  private stage:HTMLElement;
  private helper:any;
  private sourceBounds?:{min:number[];max:number[]};
  private pointer?:{x:number;y:number};
  readonly canvas:HTMLCanvasElement;
  readonly orbitNavigation:OrbitNavigation;
  private selectedId?:number;
  private legacyCadState?:any;private nativePositions:Float32Array[]=[];private nativeOrigin=[0,0,0];private msrReport?:MsrReport;private nativeMaterials:{material:any;color:string}[]=[];private nativeAppearance={wire:false,color:null as string|null,opacity:1};
  constructor(privateHost:HTMLElement,nativeMesh=false){
    privateHost.innerHTML='<div class="bim-stage"></div><aside class="bim-panel"><strong>Elementos del modelo</strong><input id="bim-search" placeholder="Buscar elemento…" aria-label="Buscar elemento BIM"><div id="bim-elements"></div><h3>Propiedades</h3><dl id="bim-properties"><p>Selecciona un elemento del modelo.</p></dl></aside>';
    this.stage=privateHost.querySelector('.bim-stage')!;this.list=privateHost.querySelector('#bim-elements')!;this.properties=privateHost.querySelector('#bim-properties')!;this.filter=privateHost.querySelector('#bim-search')!;
    this.renderer=new T.WebGLRenderer({antialias:true,preserveDrawingBuffer:true});this.canvas=this.renderer.domElement;this.canvas.setAttribute('aria-label','Modelo 3D BIM');this.stage.append(this.canvas);
    this.renderer.setPixelRatio(Math.min(devicePixelRatio||1,2));this.scene.background=new T.Color('#111d31');
    this.camera=nativeMesh?new T.OrthographicCamera(-1,1,1,-1,.01,1e8):new T.PerspectiveCamera(45,1,.01,1e8);if(nativeMesh)this.camera.up.set(0,0,1);this.camera.position.set(5,4,5);
    this.orbit=new OrbitControls(this.camera,this.canvas);this.orbit.mouseButtons.MIDDLE=T.MOUSE.PAN;this.orbit.addEventListener('change',()=>this.render());
    this.orbitNavigation=new OrbitNavigation({canvas:this.canvas,camera:this.camera,controls:this.orbit,vertical:new T.Vector3(0,nativeMesh?0:1,nativeMesh?1:0),pick:(x,y)=>this.orbitHit(x,y),center:()=>{const b=this.orbitBounds();return b.isEmpty()?undefined:b.getCenter(new T.Vector3());},selection:()=>{const b=this.orbitBounds(this.selectedId);return this.selectedId===undefined||b.isEmpty()?undefined:b.getCenter(new T.Vector3());},hasSelection:()=>this.selectedId!==undefined,draw:()=>this.render()});
    this.scene.add(new T.HemisphereLight(0xffffff,0x596377,2.5));const sun=new T.DirectionalLight(0xffffff,3);sun.position.set(5,10,7);this.scene.add(sun);this.scene.add(this.root);
    this.filter.oninput=()=>this.renderItems();
    this.canvas.onpointerdown=e=>{this.pointer={x:e.clientX,y:e.clientY};};
    this.canvas.onpointerup=e=>{if(!this.root.visible)return;
      if(!this.pointer||Math.hypot(e.clientX-this.pointer.x,e.clientY-this.pointer.y)>4)return;
      const r=this.canvas.getBoundingClientRect(),ray=new T.Raycaster();ray.setFromCamera(new T.Vector2((e.clientX-r.left)/r.width*2-1,-(e.clientY-r.top)/r.height*2+1),this.camera);
      const hit=ray.intersectObject(this.root,true).find((h:any)=>{for(let n=h.object;n;n=n.parent)if(!n.visible)return false;return true;});
      if(hit)this.select(hit.object.userData.mxBimId);
    };
    this.observer=new ResizeObserver(()=>this.resize());this.observer.observe(this.stage);
  }
  async load(file:File,companions:File[],signal:AbortSignal,onProgress:(message:string)=>void){
    if(modelFormat(file.name)==='ifc')await this.loadIfc(file,signal,onProgress);
    else await this.loadGltf(file,companions,signal);
    if(signal.aborted)throw new DOMException('Apertura cancelada','AbortError');
    if(!this.items.length)throw Error('El modelo no contiene geometría compatible.');
    this.root.updateMatrixWorld(true);
    const bounds=new T.Box3().setFromObject(this.root),center=bounds.getCenter(new T.Vector3()),size=bounds.getSize(new T.Vector3());
    if(bounds.isEmpty()||![center.x,center.y,center.z,size.x,size.y,size.z].every(Number.isFinite))throw Error('El modelo tiene coordenadas o límites inválidos.');
    this.sourceBounds={min:bounds.min.toArray(),max:bounds.max.toArray()};this.root.position.sub(center);this.root.updateMatrixWorld(true);this.renderItems();
    return{count:this.items.length,format:modelFormat(file.name).toUpperCase()};
  }
  private sources=new Map<string,{visible:boolean;color?:string;opacity:number;tint:string}>();
  private hiddenItems=new Set<number>();
  async loadNativeMsr(file:File,model:MsrResult,report:MsrReport,signal:AbortSignal,parts?:MsrPart[]){

    this.msrReport=report;this.renderer.toneMapping=T.ACESFilmicToneMapping;this.renderer.toneMappingExposure=.9;this.nativeOrigin=[...model.origin];this.camera.up.set(0,0,1);this.orbitNavigation.setVertical(new T.Vector3(0,0,1));
    let id=0;
    const append=(data:MsrResult,part?:MsrPart)=>{
      const first=this.root.children.length;
      const prefix=part?part.name+' · ':'';
      for(const source of data.meshes){
        if(signal.aborted)throw new DOMException('Cancelado','AbortError');
        const local=new Float32Array(source.positions.length);for(let i=0;i<local.length;i++)local[i]=source.positions[i]-this.nativeOrigin[i%3];
        this.nativePositions.push(local);const base=new T.BufferGeometry(),position=new T.BufferAttribute(local,3);base.setAttribute('position',position);base.setIndex(new T.BufferAttribute(source.indices,1));base.computeVertexNormals();const normal=base.getAttribute('normal');
        const color=part?.tint??source.color??'#b0b0b0',material=new T.MeshStandardMaterial({color,side:T.DoubleSide,flatShading:true,roughness:.8,metalness:0});this.nativeMaterials.push({material,color});const objects:any[]=[];id++;
        // Shared vertex/normal buffers. Spatially bounded face batches accelerate ray picking
        // while preserving every original triangle, its winding and its source index.
        for(let at=0;at<source.indices.length;at+=49152){
          const indices=source.indices.subarray(at,Math.min(at+49152,source.indices.length)),geometry=new T.BufferGeometry(),box=new T.Box3(),point=new T.Vector3();geometry.setAttribute('position',position);geometry.setAttribute('normal',normal);geometry.setIndex(new T.BufferAttribute(indices,1));
          for(const i of indices)box.expandByPoint(point.set(local[i*3],local[i*3+1],local[i*3+2]));geometry.boundingBox=box;geometry.boundingSphere=box.getBoundingSphere(new T.Sphere());
          const mesh=new T.Mesh(geometry,material);mesh.userData.mxBimId=id;this.root.add(mesh);objects.push(mesh);
        }
        this.meshes.set(id,objects);this.items.push({id,name:prefix+(source.name??file.name),type:report.datamine?'Malla Datamine':report.dxf?'Superficie DXF':'Superficie MSR',properties:{Vértices:String(source.positions.length/3),Triángulos:String(source.indices.length/3),'Color original':source.color??'No recuperado','Fragmentos de puntos':String(source.pointFragments??1),'Fragmentos de caras':String(source.faceFragments??1)}});
      }
      // Batch independent segments so separate paths never share an edge.
      const addOverlay=(name:string,local:Float32Array,count:number,points=false)=>{
        if(!local.length)return;
        const geometry=new T.BufferGeometry();
        geometry.setAttribute('position',new T.BufferAttribute(local,3));
        const object=points
          ?new T.Points(geometry,new T.PointsMaterial({color:part?.tint??0xff7625,size:5,sizeAttenuation:false}))
          :new T.LineSegments(geometry,new T.LineBasicMaterial({color:part?.tint??0x167ab8}));
        object.userData.mxBimId=++id;
        this.nativePositions.push(local);
        this.root.add(object);
        this.meshes.set(id,[object]);
        this.items.unshift({id,name:prefix+name,type:name,properties:{Cantidad:String(count)}});
      };
      for(const closed of [false,true]){
        const curves=data.curves.filter(c=>c.closed===closed);
        const edges=curves.reduce((n,c)=>n+c.positions.length/3-(closed?0:1),0);
        const local=new Float32Array(edges*6);
        let at=0;
        for(const {positions:p} of curves){
          for(let i=0;i<p.length-(closed?0:3);i+=3){
            for(let j=0;j<6;j++)local[at++]=p[(i+j)%p.length]-this.nativeOrigin[j%3];
          }
        }
        addOverlay(closed?'Polígonos MSR':'Polilíneas MSR',local,curves.length);
      }
      const markers=data.markers??[];
      const dots=new Float32Array(markers.reduce((n,p)=>n+p.length,0));
      let at=0;
      for(const p of markers)for(let i=0;i<p.length;i++)dots[at++]=p[i]-this.nativeOrigin[i%3];
      addOverlay('Marcadores MSR',dots,dots.length/3,true);
      if(part){
        this.sources.set(part.id,{visible:part.visible,tint:part.tint,color:part.color,opacity:part.opacity});
        for(const object of this.root.children.slice(first))object.userData.sourceId=part.id;
      }
    };
    if(parts){
      for(const part of parts)append(part.data,part);
      this.syncSources();
    }else append(model);
    this.root.updateMatrixWorld(true);const bounds=new T.Box3().setFromObject(this.root),center=bounds.getCenter(new T.Vector3());this.root.position.sub(center);this.root.updateMatrixWorld(true);this.sourceBounds={min:[...report.bounds.min],max:[...report.bounds.max]};this.renderItems();
    const panel=this.filter.closest('aside')!,options=document.createElement('section');options.className='msr-appearance';options.innerHTML='<h3>Representación MSR</h3><label><input id="msr-wire" type="checkbox"> Alámbrico</label><label>Color del visor <input id="msr-color" type="color"></label><button id="msr-original" type="button">Restaurar color original</button><label>Opacidad <input id="msr-opacity" type="range" min="0.05" max="1" step="0.05" value="1"></label><p>La apariencia cambia solo en el visor. Guardar proyecto conserva el MSR original. Esta vista indexada admite PNG; la exportación DXF de mallas grandes aún no está disponible.</p>';
    if(report.datamine){
      options.querySelector('h3')!.textContent='Representación Datamine';
      options.querySelector('p')!.textContent='Malla completa con color del visor. Vista individual 3D.';
    }else if(report.dxf){
      options.querySelector('h3')!.textContent='Representación DXF';
      options.querySelector('p')!.textContent='Solo visualización 3D. Se conserva el DXF original fuera del visor. Colores de referencia. Exportación PNG disponible.';
    }
    if(parts){
      options.querySelector('p')!.textContent='Usa las casillas de Archivos del proyecto para comparar los MSR. En Propiedades puedes cambiar el color y la opacidad de cada archivo.';
      for(const key of ['msr-color','msr-original','msr-opacity']){
        const el=options.querySelector('#'+key)!;
        ((el.closest('label')??el) as HTMLElement).style.display='none';
      }
    }
    const firstColor=model.meshes[0]?.color??'#b0b0b0',input=(id:string)=>options.querySelector<HTMLInputElement>('#'+id)!;input('msr-color').value=firstColor;input('msr-wire').onchange=()=>{this.nativeAppearance.wire=input('msr-wire').checked;this.updateNativeAppearance();};input('msr-color').onchange=()=>{this.nativeAppearance.color=input('msr-color').value;this.updateNativeAppearance();};input('msr-opacity').oninput=()=>{this.nativeAppearance.opacity=Number(input('msr-opacity').value);this.updateNativeAppearance();};options.querySelector<HTMLButtonElement>('#msr-original')!.onclick=()=>{this.nativeAppearance.color=null;input('msr-color').value=firstColor;this.updateNativeAppearance();};const warnings=document.createElement('details'),summary=document.createElement('summary');summary.textContent=report.dxf?'Compatibilidad DXF':'Compatibilidad del archivo MSR';warnings.append(summary);for(const text of report.warnings){const p=document.createElement('p');p.textContent=text;warnings.append(p);}options.append(warnings);panel.append(options);
    return {count:this.items.length,format:report.datamine?'Datamine':report.dxf?'DXF':'MSR'};
  }
  private syncSources(){
    for(const obj of this.root.children){
      const source=this.sources.get(obj.userData.sourceId);
      if(!source)continue;
      obj.visible=source.visible&&!this.hiddenItems.has(obj.userData.mxBimId);
      const material=obj.material;
      material.color.set(source.color??source.tint);
      material.opacity=source.opacity;
      material.transparent=source.opacity<1;
      material.depthWrite=source.opacity===1;
    }
  }
  propertyMeshes(id:string){
    return this.msrReport?this.root.children.filter((o:any)=>o.isMesh&&(!this.sources.size||o.userData.sourceId===id)):[];
  }
  setSourceStyle(id:string,color:string|undefined,opacity:number){
    const source=this.sources.get(id);
    if(source){Object.assign(source,{color,opacity});this.syncSources();this.render();}
  }
  private updateNativeAppearance(){for(const {material,color}of this.nativeMaterials){material.color.set(this.nativeAppearance.color??color);material.wireframe=this.nativeAppearance.wire;material.opacity=this.nativeAppearance.opacity;material.transparent=material.opacity<1;material.depthWrite=material.opacity===1;}this.syncSources();this.render();}
  coordinateLabel(){return this.msrReport?.dxf?'Superficie DXF · coordenadas del dibujo':this.msrReport?'Superficie MSR · coordenadas del dibujo':'Geometría BIM importada';}
  getWorldOrigin(){return this.nativeOrigin.map((n,i)=>n-this.root.position.toArray()[i]);}
  private async loadIfc(file:File,signal:AbortSignal,progress:(s:string)=>void){
    const bytes=await file.arrayBuffer();if(signal.aborted)throw new DOMException('Cancelado','AbortError');
    await new Promise<void>((resolve,reject)=>{
      const worker=new Worker(new URL('./ifc-worker.ts',import.meta.url),{type:'module'});
      const finish=(error?:Error)=>{clearTimeout(timer);signal.removeEventListener('abort',abort);worker.terminate();error?reject(error):resolve();};
      const abort=()=>finish(new DOMException('Apertura cancelada','AbortError'));
      const timer=setTimeout(()=>finish(Error('El IFC tardó demasiado. Prueba un modelo más pequeño.')),180000);
      signal.addEventListener('abort',abort,{once:true});
      worker.onerror=()=>finish(Error('No se pudo procesar el IFC. Comprueba el archivo y los recursos WASM.'));
      worker.onmessage=event=>{try{
        if(event.data.type==='geometry'){
          const d=event.data.data as BimGeometry,g=new T.BufferGeometry();g.setAttribute('position',new T.BufferAttribute(d.positions,3));g.setAttribute('normal',new T.BufferAttribute(d.normals,3));g.setIndex(new T.BufferAttribute(d.indices,1));
          const material=new T.MeshStandardMaterial({color:new T.Color(...d.color.slice(0,3)),opacity:d.color[3],transparent:d.color[3]<1,side:T.DoubleSide});
          const mesh=new T.Mesh(g,material);mesh.applyMatrix4(new T.Matrix4().fromArray(d.matrix));mesh.userData.mxBimId=d.id;this.root.add(mesh);this.meshes.set(d.id,[...(this.meshes.get(d.id)??[]),mesh]);
          if(this.root.children.length%100===0)progress(`Procesando IFC… ${this.root.children.length} partes`);
        }else if(event.data.type==='done'){this.items=event.data.items;finish();}
        else if(event.data.type==='error')finish(Error(event.data.message));
      }catch(error){finish(error instanceof Error?error:Error(String(error)));}};
      worker.postMessage({bytes,wasmPath:new URL('ifc/',document.baseURI).href},[bytes]);
    });
  }
  private async loadGltf(file:File,companions:File[],signal:AbortSignal){
    const bytes=await file.arrayBuffer();if(signal.aborted)throw new DOMException('Cancelado','AbortError');
    const manager=new T.LoadingManager(),urls=new Set<string>(),byPath=new Map<string,string>(),byName=new Map<string,string[]>();
    for(const part of companions){if(part===file)continue;const url=URL.createObjectURL(part),path=part.webkitRelativePath||part.name;urls.add(url);byPath.set(path,url);byName.set(part.name,[...(byName.get(part.name)??[]),url]);}
    manager.setURLModifier((url:string)=>{
      if(urls.has(url)||url.startsWith('blob:'))return url;
      if(/^data:(application\/(octet-stream|gltf-buffer)|image\/(png|jpeg|webp));base64,/i.test(url))return url;
      const key=resourceKey(url),matches=byName.get(key.split('/').at(-1)!);
      const local=byPath.get(key)??(matches?.length===1?matches[0]:undefined);
      if(!local)throw Error(`Falta el archivo local ${key}. Selecciona el glTF junto con sus .bin y texturas.`);return local;
    });
    try{
      const gltf=await new GLTFLoader(manager).parseAsync(bytes,'');
      this.root.add(gltf.scene);let id=0;
      gltf.scene.traverse((object:any)=>{
        if(!object.isMesh&&!object.isLine&&!object.isPoints)return;
        const properties:Record<string,string>={};for(const [key,value]of Object.entries(object.userData??{}))properties[key]=(typeof value==='object'?JSON.stringify(value):String(value)).slice(0,2000);
        properties.Nombre=String(object.userData?.name||object.name||`Objeto ${id+1}`);object.userData.mxBimId=++id;
        this.meshes.set(id,[object]);this.items.push({id,name:properties.Nombre,type:object.type,properties});
      });
    }finally{for(const url of urls)URL.revokeObjectURL(url);}
  }
  private renderItems(){
    this.list.replaceChildren();const query=this.filter.value.toLocaleLowerCase();
    const matches=this.items.filter(i=>(i.name+' '+i.type).toLocaleLowerCase().includes(query));
    for(const item of matches.slice(0,500)){
      const row=document.createElement('div'),check=document.createElement('input'),button=document.createElement('button');row.className='bim-item';check.type='checkbox';check.disabled=this.sources.get(this.meshes.get(item.id)?.[0]?.userData.sourceId)?.visible===false;check.checked=this.meshes.get(item.id)?.some(m=>m.visible)??false;check.setAttribute('aria-label',`Mostrar ${item.name}`);
      check.onchange=()=>{if(this.sources.size){
        if(check.checked)this.hiddenItems.delete(item.id);else this.hiddenItems.add(item.id);
        this.syncSources();this.clearSelection();this.render();return;
      }for(const mesh of this.meshes.get(item.id)??[])mesh.visible=check.checked;this.clearSelection();this.render();};
      button.textContent=item.name;button.title=item.type;button.onclick=()=>this.select(item.id);row.append(check,button);this.list.append(row);
    }
    if(matches.length>500){const p=document.createElement('p');p.textContent=`Se muestran 500 de ${matches.length}. Usa la búsqueda para encontrar otros elementos.`;this.list.append(p);}
  }
  private clearSelection(){this.selectedId=undefined;if(this.helper){this.scene.remove(this.helper);this.helper.geometry.dispose();this.helper.material.dispose();this.helper=undefined;}}
  private select(id:number){
    const item=this.items.find(i=>i.id===id);if(!item)return;this.clearSelection();this.selectedId=id;this.properties.replaceChildren();
    const objects=(this.meshes.get(id)??[]).filter(mesh=>mesh.visible);
    const bounds=new T.Box3();
    for(const mesh of objects)bounds.union(new T.Box3().setFromObject(mesh));
    const rows:[string,string][]=[['Tipo',item.type]];
    if(!bounds.isEmpty()){
      const center=bounds.getCenter(new T.Vector3()).sub(this.root.position).add(new T.Vector3(...this.nativeOrigin));
      rows.push(['Centro XYZ',center.toArray().map((n:number)=>n.toLocaleString('es-PE',{maximumFractionDigits:4})).join(' / ')]);
      this.helper=new T.Box3Helper(bounds,0xf9bc39);this.scene.add(this.helper);
    }
    const materials=objects.flatMap(mesh=>[mesh.material].flat());
    const colors=new Set(materials.flatMap(material=>material?.color?['#'+material.color.getHexString()]:[]));
    if(colors.size)rows.push(['Color',colors.size===1?[...colors][0]:'Varios']);
    if(objects.length)rows.push(['Representación',objects.every(mesh=>mesh.isLine)?'Líneas':materials.length&&materials.every(material=>material?.wireframe)?'Alámbrico':objects.some(mesh=>mesh.isMesh)?'Superficie':'Puntos']);
    for(const [key,value] of rows){
      const row=document.createElement('div'),dt=document.createElement('dt'),dd=document.createElement('dd');
      dt.textContent=key;dd.textContent=value;row.append(dt,dd);this.properties.append(row);
    }
    const attributes=document.createElement('details'),summary=document.createElement('summary'),list=document.createElement('dl');
    summary.textContent='Datos del elemento';attributes.append(summary,list);
    for(const [key,value] of Object.entries(item.properties)){
      const dt=document.createElement('dt'),dd=document.createElement('dd');dt.textContent=key;dd.textContent=value;list.append(dt,dd);
    }
    const row=document.createElement('div'),term=document.createElement('dt'),detail=document.createElement('dd');
    term.hidden=true;term.textContent='Datos del elemento';detail.append(attributes);row.append(term,detail);this.properties.append(row);
    this.render();
  }
  private orbitBounds(id?:number){const box=new T.Box3();this.root.updateMatrixWorld(true);if(this.root.visible)for(const [key,objects]of this.meshes)if(id===undefined||id===key)for(const mesh of objects)if(mesh.visible)box.union(new T.Box3().setFromObject(mesh));return box;}
  private orbitHit(x:number,y:number){const r=this.canvas.getBoundingClientRect(),ray=new T.Raycaster();this.camera.updateMatrixWorld();this.root.updateMatrixWorld(true);ray.params.Line.threshold=this.camera.position.distanceTo(this.orbit.target)*Math.tan(this.camera.fov*Math.PI/360)*16/Math.max(r.height,1);ray.setFromCamera(new T.Vector2((x-r.left)/r.width*2-1,1-(y-r.top)/r.height*2),this.camera);return ray.intersectObject(this.root,true).find((h:any)=>{for(let n=h.object;n;n=n.parent)if(!n.visible)return false;return h.object.material?.opacity!==0;})?.point;}
  preserveLegacyCadState(state:any){this.legacyCadState=structuredClone(state);}
  getSession(){return{legacyCad:this.legacyCadState,appearance:this.msrReport?{...this.nativeAppearance}:undefined,hidden:this.sources.size?[...this.hiddenItems]:[...this.meshes].filter(([,meshes])=>meshes.every(m=>!m.visible)).map(([id])=>id)};}
  restoreSession(s:any){if(s.legacyCad){if(s.legacyCad.kind!=='cad')throw Error('Estado CAD anterior no válido.');this.legacyCadState=structuredClone(s.legacyCad);}if(this.msrReport&&s.appearance){const a=s.appearance;if(typeof a.wire!=='boolean'||!Number.isFinite(a.opacity)||a.opacity<.05||a.opacity>1||a.color!==null&&!/^#[0-9a-f]{6}$/i.test(a.color))throw Error('Aspecto MSR no válido.');this.nativeAppearance={...a};const wire=document.getElementById('msr-wire') as HTMLInputElement|null,color=document.getElementById('msr-color') as HTMLInputElement|null,opacity=document.getElementById('msr-opacity') as HTMLInputElement|null;if(wire)wire.checked=a.wire;if(color)color.value=a.color??this.nativeMaterials[0]?.color??'#b0b0b0';if(opacity)opacity.value=String(a.opacity);this.updateNativeAppearance();}if(!Array.isArray(s.hidden)||s.hidden.some((id:any)=>!this.meshes.has(id)))throw Error('Elementos BIM no válidos.');for(const[id,meshes]of this.meshes)for(const m of meshes)m.visible=!s.hidden.includes(id);this.hiddenItems=new Set(s.hidden);this.syncSources();this.renderItems();this.render();}
  getState(){return {...(this.camera.isOrthographicCamera?{zoom:this.camera.zoom,left:this.camera.left,right:this.camera.right,top:this.camera.top,bottom:this.camera.bottom}:{}),orbitPivot:this.orbitNavigation.snapshot(),up:this.camera.up.toArray(),position:this.camera.position.toArray(),target:this.orbit.target.toArray(),near:this.camera.near,far:this.camera.far};}
  setState(s:{position:number[];target:number[];near:number;far:number;up?:number[];orbitPivot?:unknown;[key:string]:any}){if(this.camera.isOrthographicCamera)for(const k of ['zoom','left','right','top','bottom'])if(Number.isFinite(s[k]))this.camera[k]=s[k];if(s.up)this.camera.up.fromArray(s.up);this.camera.position.fromArray(s.position);this.orbit.target.fromArray(s.target);this.camera.near=s.near;this.camera.far=s.far;this.camera.updateProjectionMatrix();this.orbit.update();this.orbitNavigation.restore(s.orbitPivot);this.render();}
  setInteractionMode(mode:'select'|'pan'|'orbit'){this.orbitNavigation.setMode(mode);this.orbit.mouseButtons.LEFT=mode==='pan'?T.MOUSE.PAN:mode==='orbit'?T.MOUSE.ROTATE:-1;}
  preset(view:string){if(this.msrReport)this.camera.up.set(0,view==='top'?1:0,view==='top'?0:1);const directions:Record<string,number[]>=this.msrReport?{top:[0,0,1],front:[0,-1,0],side:[1,0,0],iso:[1,-1,.5]}:{top:[0,1,1e-6],front:[0,0,1],side:[1,0,0],iso:[1,.8,1]};this.fit(directions[view]);}
  zoomWindow(b:{x:number;y:number;width:number;height:number}){const w=this.stage.clientWidth,h=this.stage.clientHeight,ray=new T.Raycaster();ray.setFromCamera(new T.Vector2((b.x+b.width/2)/w*2-1,1-(b.y+b.height/2)/h*2),this.camera);const normal=this.camera.getWorldDirection(new T.Vector3()),plane=new T.Plane().setFromNormalAndCoplanarPoint(normal,this.orbit.target),target=ray.ray.intersectPlane(plane,new T.Vector3());if(!target)return;if(this.camera.isOrthographicCamera){const delta=target.clone().sub(this.orbit.target);this.camera.position.add(delta);this.orbit.target.copy(target);this.zoom(Math.min(w/b.width,h/b.height));this.orbit.update();this.render();return;}const offset=this.camera.position.clone().sub(this.orbit.target).multiplyScalar(1/Math.min(w/b.width,h/b.height));this.orbit.target.copy(target);this.camera.position.copy(target).add(offset);this.orbit.update();this.render();}
  fitFile(id:string){
    if(!this.sources.has(id)){this.fit();return;}
    const box=new T.Box3();
    for(const o of this.root.children)if(o.userData.sourceId===id&&o.visible)box.expandByObject(o);
    if(box.isEmpty())return;
    const center=box.getCenter(new T.Vector3()),size=box.getSize(new T.Vector3()).length();
    this.camera.position.add(center.clone().sub(this.orbit.target));
    this.orbit.target.copy(center);
    this.camera.zoom=Math.min(this.camera.right-this.camera.left,this.camera.top-this.camera.bottom)/Math.max(size*1.1,.001);
    this.camera.updateProjectionMatrix();this.orbit.update();this.render();
  }
  fit(direction?:number[]){
    this.resize();const bounds=new T.Box3().setFromObject(this.root),center=bounds.getCenter(new T.Vector3()),size=bounds.getSize(new T.Vector3());
    const radius=Math.max(size.length()/2,.001);
    if(this.camera.isOrthographicCamera){const dir=new T.Vector3(...(direction??[1,-1,.5])).normalize();this.camera.position.copy(center).addScaledVector(dir,radius*3);this.camera.lookAt(center);this.camera.updateMatrixWorld();const right=new T.Vector3(1,0,0).applyQuaternion(this.camera.quaternion),up=new T.Vector3(0,1,0).applyQuaternion(this.camera.quaternion);let xExtent=0,yExtent=0;for(const positions of this.nativePositions)for(let i=0;i<positions.length;i+=3){const x=positions[i]+this.root.position.x-center.x,y=positions[i+1]+this.root.position.y-center.y,z=positions[i+2]+this.root.position.z-center.z;xExtent=Math.max(xExtent,Math.abs(x*right.x+y*right.y+z*right.z));yExtent=Math.max(yExtent,Math.abs(x*up.x+y*up.y+z*up.z));}const aspect=this.stage.clientWidth/Math.max(this.stage.clientHeight,1),half=Math.max(yExtent,xExtent/aspect,.001)*1.1;this.camera.left=-half*aspect;this.camera.right=half*aspect;this.camera.top=half;this.camera.bottom=-half;this.camera.zoom=1;this.camera.near=Math.max(radius/10000,.00001);this.camera.far=radius*100;this.orbit.target.copy(center);this.camera.updateProjectionMatrix();this.orbit.update();this.render();return;}
    let distance=radius/Math.sin(Math.atan(Math.tan(this.camera.fov*Math.PI/360)*Math.min(this.camera.aspect,1)))*1.15;
    this.camera.near=Math.max(distance/10000,.00001);this.camera.far=Math.max(distance*100,10);this.camera.position.copy(center).add(new T.Vector3(...(direction??(this.msrReport?[1,-1,.5]:[1,.8,1]))).normalize().multiplyScalar(distance));this.orbit.target.copy(center);this.orbit.minDistance=this.camera.near*2;this.orbit.maxDistance=this.camera.far/2;this.camera.updateProjectionMatrix();this.orbit.update();this.render();
  }
  zoom(factor:number){if(this.camera.isOrthographicCamera){this.camera.zoom=Math.max(1e-8,Math.min(1e8,this.camera.zoom*factor));this.camera.updateProjectionMatrix();this.render();return;}this.camera.position.sub(this.orbit.target).multiplyScalar(1/factor).add(this.orbit.target);this.orbit.update();this.render();}
  background(light:boolean){this.scene.background=new T.Color(light?'#f4f5f7':'#111d31');this.render();}
  resize(){const w=this.stage.clientWidth,h=this.stage.clientHeight;if(!w||!h)return;this.renderer.setSize(w,h);if(this.camera.isOrthographicCamera){const half=(this.camera.top-this.camera.bottom)/2;this.camera.left=-half*w/h;this.camera.right=half*w/h;}else this.camera.aspect=w/h;this.camera.updateProjectionMatrix();this.render();}
  escape(){this.orbitNavigation.escape();this.pointer=undefined;this.clearSelection();this.properties.replaceChildren();this.render();}
  draftProject(p:{x:number;y:number;z:number}){return draftProjection(this.camera,this.canvas,this.getWorldOrigin(),p);}
 draftCapture(x:number,y:number,mode:string,z:number){return draftCapture(this.camera,this.canvas,this.scene,this.getWorldOrigin(),x,y,mode,z);}
 cursorPoint(clientX:number,clientY:number){if(!this.root.visible)return;const r=this.canvas.getBoundingClientRect();if(clientX<r.left||clientX>r.right||clientY<r.top||clientY>r.bottom)return;const ray=new T.Raycaster();ray.setFromCamera(new T.Vector2((clientX-r.left)/r.width*2-1,1-(clientY-r.top)/r.height*2),this.camera);const hit=ray.intersectObject(this.root,true).find((h:any)=>h.object.isMesh&&h.object.visible);if(!hit)return;const p=hit.point.clone().sub(this.root.position).add(new T.Vector3(...this.nativeOrigin));return {x:p.x,y:p.y,z:p.z};}
  render(){this.renderer.render(this.scene,this.camera);this.orbitNavigation?.draw();const inverse=this.camera.quaternion.clone().invert(),axes:any={};for(const [name,v]of [['x',[1,0,0]],['y',[0,1,0]],['z',[0,0,1]]] as const){const p=new T.Vector3(...v).applyQuaternion(inverse);axes[name]={x:p.x,y:p.y};}document.getElementById('viewport')?.dispatchEvent(new CustomEvent('mx:axes',{detail:axes}));}
  setFileVisible(visible:boolean,id?:string){
    if(this.sources.size){
      const source=this.sources.get(id??'');
      if(source){source.visible=visible;this.syncSources();this.escape();this.renderItems();}
      return;
    }
    this.root.visible=visible;if(!visible)this.escape();this.render();}
  describe(){return{msr:this.msrReport,count:this.items.length,bounds:this.sourceBounds,items:this.items.slice(0,500).map(i=>({...i,properties:{...i.properties}}))};}
  selectItem(id:number){this.select(id);}
  mountTools(target:HTMLElement){const panel=this.filter.closest('aside')!;target.replaceChildren(panel);}
  destroy(){this.filter.closest('aside')?.remove();
    this.observer.disconnect();this.orbitNavigation.dispose();this.orbit.dispose();this.clearSelection();
    const geometries=new Set<any>(),materials=new Set<any>(),textures=new Set<any>();this.root.traverse((o:any)=>{if(o.geometry)geometries.add(o.geometry);for(const m of(Array.isArray(o.material)?o.material:[o.material]))if(m){materials.add(m);for(const v of Object.values(m))if((v as any)?.isTexture)textures.add(v);}});
    for(const g of geometries)g.dispose();for(const m of materials)m.dispose();for(const t of textures){t.dispose();t.source?.data?.close?.();}this.renderer.dispose();this.renderer.forceContextLoss();this.canvas.remove();
  }
}
