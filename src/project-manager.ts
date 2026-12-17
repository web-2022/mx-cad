import {LocalSession} from './local-session';
import {sessionData,type recoverData} from './project-data';
import {datamineScene,wireFile} from './datamine-overlay';
import {msrTint} from './msr-scene';
import {expandArchives} from './project-rar';
import {measurementSettings,restoreMeasurementSettings,unitKey,unitDefinitions} from './measurement-units';
import {largeDm} from './datamine-sectors';
import {draftStore,validateDrafts} from './drafting-data';
import type { Blocks } from './block-data';
import type { MixedInput } from './mixed-types';
import { loadPackage, savePackage, writeProject, modelFile, type ProjectEntry } from './project-data';
import { blockBounds } from './mixed-coordinates';
import { sheetsOf } from './drawing-spaces';
import { combineCad } from './project-cad';
import type { CadDocument } from './vendor/cad/core/types';
type SaveDestination = {name: string; requestPermission?(options:{mode:'readwrite'}):Promise<PermissionState>; createWritable(): Promise<{write(data: string|Blob): Promise<void>; close(): Promise<void>; abort(): Promise<void>}>};
type SavePicker = (options: {
    id: string;
    suggestedName: string;
    types: {description: string; accept: Record<string, string[]>}[];
}) => Promise<SaveDestination>;
type OpenDestination = SaveDestination & {getFile():Promise<File>};
type OpenPicker = (options:{id:string;types:{description:string;accept:Record<string,string[]>}[]})=>Promise<OpenDestination[]>;
const projectFileTypes=[{description:'Proyecto MX CAD',accept:{'application/json':['.mxproject']}}];

function projectFilename(value: string) {
    const base = value.trim().replace(/\.mxproject$/i, '').trim().replace(/[. ]+$/, '');
    return base && !/[<>:"/\\|?*\x00-\x1f]/.test(base) ? base + '.mxproject' : undefined;
}

import {fileProperties} from './file-properties';
interface Adapter {
    meshes(id:string):any[];
    visual(entries:ProjectEntry[],composite:boolean):void;
    jointDatamine(entries:ProjectEntry[],docs:Map<string,CadDocument>,models:Map<string,Blocks>):Promise<void>;
    jointMsr(entries:ProjectEntry[]):Promise<void>;
    locked?(busy:boolean):void;
    open(file: File, companions: File[], state: any): Promise<boolean>;
    context?(): {
        mixed?: any;
    };
    capture(): {
        state: any;
        doc?: CadDocument;
        blocks?: Blocks;
        info?: any;
    };
    restore(state: any, resources: File[]): Promise<void>;
    combined(doc: CadDocument, state?: any): void;
    prepareDxf(file:File):Promise<import('./dxf-surface').Surface|undefined>;
    attachDxf(layers:{entry:ProjectEntry;surface:import('./dxf-surface').Surface}[]):void;
    mixed(input: MixedInput, state?: any): Promise<void>;
    fileVisibility?(id: string, visible: boolean): boolean;
    fileAppearance?(id: string, color: string | undefined, opacity: number): void;
    selectItem?(id: number): void;
    inspect?(): void;
    fit?(id: string): void;
    layer?(id: string, name: string, visible: boolean): void;
    space?(id: string): void;
    clear(): void;
    notice(message: string, error?: boolean): void;
    light(): boolean;
    background(light: boolean): void;
}
export class ProjectManager {
    entries: ProjectEntry[] = [];
    active?: string;
    private infos = new Map<string, any>();
    private infoCache = new WeakMap<Blocks, string>();
    private selected?: string;
    private saved = '';
    private projectName = 'proyecto.mxproject';
    private linked = false;
    private saveDestination?: SaveDestination;
    private downloadName?: string;
    get activeFileId(){return this.active;}
    get measurementFile() { return this.entries.find(e => e.id === this.active)?.file; }

    private surfaces=new WeakMap<File,import('./dxf-surface').Surface>();
    private get indexedCad(){
        return this.entries.some(e=>this.infos.get(e.id)?.msr?.dxf)&&this.entries.length>1
            &&this.entries.every(e=>this.docs.has(e.id)||this.infos.get(e.id)?.msr?.dxf);
    }
    private async prepareTerrain(e:ProjectEntry){
        const surface=this.surfaces.get(e.file)??await this.adapter.prepareDxf(e.file);
        if(surface){
            this.surfaces.set(e.file,surface);
            this.infos.set(e.id,{msr:surface.report,count:surface.report.meshes,items:[],bounds:surface.report.bounds});
            return surface;
        }
    }
    private get nativeScene(){
        const sources=this.entries.filter(e=>!/\.(ifc|glb|gltf)$/i.test(e.file.name));
        return sources.length>1&&sources.every(e=>/\.msr%?$/i.test(e.file.name))&&sources.some(e=>this.infos.get(e.id)?.msr?.indexed);
    }
    private renderGroup?:{others:ProjectEntry[]};
    private msrColor(e:ProjectEntry){
        if(this.composite&&this.infos.get(e.id)?.msr?.dxf)return '#799a86';
        const others=this.composite?this.renderGroup?.others:undefined;
        const ordinal=others?.indexOf(e)??-1;
        if(ordinal>=0)return ordinal?msrTint(ordinal-1):'#779bc2';
        if(this.composite&&this.entries.every(x=>wireFile(x.file)))return msrTint(this.entries.indexOf(e));
        if(this.composite&&this.nativeScene&&/\.msr%?$/i.test(e.file.name)){
            return msrTint(this.entries.filter(x=>/\.msr%?$/i.test(x.file.name)).indexOf(e));
        }
        return undefined;
    }
    private visibleSources() {
        const paired=!!datamineScene(this.entries);
        return this.entries.filter(e => e.visible && (paired || this.docs.has(e.id) || this.models.has(e.id) || this.infos.get(e.id)?.msr?.indexed)).map(e => {
            const d = this.docs.get(e.id);
            const unit = d?.header?.$INSUNITS ?? d?.header?.INSUNITS ?? d?.units ?? this.models.get(e.id)?.units;
            return {id:e.id, name:e.file.name, file:e.file, unit, effective:unitKey(unit) ?? measurementSettings.assignments[e.id]};
        });
    }

    measurementSceneContext() {
        if (!this.composite) return undefined;
        const sources = this.visibleSources();
        if (sources.length === 1) return sources[0];
        const common = sources.every(s => s.effective === sources[0]?.effective) ? sources[0]?.effective : undefined;
        return {id:'scene:'+sources.map(s => s.id).join(','), unit:common,
            name:'Vista conjunta · '+(common ? unitDefinitions[common].label : 'unidades no declaradas o incompatibles'), blocked:!common};
    }

    private updateUnitWarning() {
        const warning = document.getElementById('project-unit-warning')!;
        const sources = this.composite ? this.visibleSources() : [];
        const missing = sources.filter(s => !s.effective);
        const mismatch = new Set(sources.map(s => s.effective).filter(Boolean)).size > 1;
        warning.hidden = sources.length < 2 || (!missing.length && !mismatch);
        warning.textContent = warning.hidden ? '' : [
            mismatch ? 'Unidades distintas. Las coordenadas se muestran sin escalar.' : '',
            missing.length ? 'Verifica las unidades antes de comparar. Abre cada archivo individualmente y usa «Unidades y medición» para asignarlas. Pendientes — '+missing.map(s=>s.name).join(', ') : ''
        ].filter(Boolean).join(' ');
    }

    private busy = false;
    private composite = false;
    private compositeState: any = null;
    private docs = new Map<string, CadDocument>();
    private models = new Map<string, Blocks>();
    constructor(private adapter: Adapter) {
        window.addEventListener('mx:draftchange',()=>this.render(false));
        document.getElementById('save-project-top')!.onclick = () => void this.save();
        document.getElementById('save-alternate')!.onclick=()=>void this.save(!this.linked);
        this.installMenu();
        document.getElementById('open-project-top')!.onclick = () => void this.openProject();
        (document.getElementById('project-input') as HTMLInputElement).onchange = e => {
            const input = e.target as HTMLInputElement, f = input.files?.[0];
            input.value = '';
            if (f)
                void this.load(f);
        };
        document.getElementById('collapse-left')!.onclick = () => { document.querySelector('.shell')!.classList.add('left-collapsed'); document.getElementById('expand-left')!.hidden = false; };
        document.getElementById('expand-left')!.onclick = () => { document.querySelector('.shell')!.classList.remove('left-collapsed', 'panels-hidden'); document.getElementById('panel-toggle')!.setAttribute('aria-pressed', 'false'); document.getElementById('expand-left')!.hidden = true; };
        document.getElementById('collapse-right')!.onclick = () => { document.querySelector('.shell')!.classList.add('right-collapsed'); document.getElementById('expand-right')!.hidden = false; };
        document.getElementById('expand-right')!.onclick = () => { document.querySelector('.shell')!.classList.remove('right-collapsed', 'panels-hidden'); document.getElementById('panel-toggle')!.setAttribute('aria-pressed', 'false'); document.getElementById('expand-right')!.hidden = true; };
        this.render();
    }
    private installMenu() {
        const menu = document.getElementById('project-menu')!;
        const trigger = document.getElementById('project-trigger') as HTMLButtonElement;
        const actions = document.getElementById('project-actions')!;
        const show = (open: boolean) => {
            actions.hidden = !open;
            trigger.setAttribute('aria-expanded', String(open));
        };
        menu.addEventListener('pointerenter', event => {
            if (event.pointerType === 'mouse') show(!trigger.disabled);
        });
        menu.addEventListener('pointerleave', event => {
            if (event.pointerType === 'mouse' && !actions.contains(document.activeElement)) show(false);
        });
        trigger.onclick = event => show(event.pointerType === 'mouse' || actions.hidden);
        actions.addEventListener('click', event => {
            if (event.target instanceof HTMLButtonElement) {
                trigger.focus();
                show(false);
            }
        }, {capture:true});
        menu.addEventListener('focusout', event => {
            if (!menu.contains(event.relatedTarget as Node | null)) show(false);
        });
        document.addEventListener('pointerdown', event => {
            if (!menu.contains(event.target as Node)) show(false);
        });
        menu.addEventListener('keydown', event => {
            if (event.key === 'Escape' && !actions.hidden) {
                event.stopPropagation();
                trigger.focus();
                show(false);
            } else if (event.key === 'ArrowDown' && event.target === trigger) {
                event.preventDefault();
                show(true);
                actions.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus();
            }
        });
    }
    get hasContent() { return this.entries.length > 0 || draftStore.files.length > 0; }
    private snapshot() {
        if (this.composite) {
            this.compositeState = JSON.parse(JSON.stringify(this.adapter.capture().state));
            const id = datamineScene(this.entries)?.blocks.id ?? this.compositeState?.mixed?.active, e = this.entries.find(e => e.id === id);
            if (e)
                e.state = { ...e.state, block: this.compositeState.block };
            return;
        }
        if (!this.active)
            return;
        const e = this.entries.find(e => e.id === this.active);
        if (!e)
            return;
        const snapshot = this.adapter.capture();
        e.state = JSON.parse(JSON.stringify(snapshot.state));
        if (snapshot.doc)
            this.docs.set(e.id, { ...snapshot.doc, raw: undefined });
        if (snapshot.blocks)
            this.models.set(e.id, snapshot.blocks);
        if (snapshot.info)
            this.infos.set(e.id, snapshot.info);
    }
    layersChanged(){this.snapshot();this.render();}
    resource(file: File) {
        const e = this.entries.find(e => e.id === this.active);
        if (e && !this.composite) {
            e.resources = e.resources.filter(f => f.name.toLowerCase() !== file.name.toLowerCase());
            e.resources.push(file);
        }
    }
    reset() { this.linked=false; this.saveDestination = undefined; this.downloadName = undefined; draftStore.files=[];draftStore.activeId=undefined;window.dispatchEvent(new Event('mx:drafts-restored'));
        this.entries = []; this.active = undefined; this.selected = undefined; this.composite = false; this.compositeState = null; this.docs.clear(); this.models.clear(); this.infos.clear(); this.render(); }
    async add(files: File[]) {
        if (this.busy)
            return;
        const project = files.find(f => /\.mxproject$/i.test(f.name));
        if (project) {
            if (files.length !== 1) {
                this.adapter.notice('Abre un proyecto MX CAD por vez.', true);
                return;
            }
            await this.load(project);
            return;
        }
        const pairedBackup=(f:File)=>/\.msr%$/i.test(f.name)&&files.some(p=>p.name.toLowerCase()===f.name.slice(0,-1).toLowerCase());
        const models = files.filter(f => modelFile(f.name)&&!pairedBackup(f));
        if(files.some(pairedBackup))this.adapter.notice('El .msr% homónimo se conserva como acompañante: se abre el .msr principal, sin duplicar versiones.');
        if (!models.length) {
            this.adapter.notice('Selecciona archivos DWG, DXF, MSR (superficies triangulares), IFC, GLB/glTF o modelos de bloques compatibles.', true);
            return;
        }
        this.busy = true;
        this.snapshot();
        const companions=files.filter(f=>!modelFile(f.name));
        const previousIDs = new Set(this.entries.map(e => e.id)), captured = this.adapter.capture().state, previousScene = this.composite ? structuredClone(this.compositeState) : captured?.worldOrigin ? structuredClone(captured) : undefined, previousActive = this.active;
        try {
            const added:ProjectEntry[]=[];
            const incoming=[...this.entries,...models.map(file=>({file}))];
            const pair=datamineScene(incoming);
            for (const file of models) {
                const e: ProjectEntry = { id: crypto.randomUUID(), file, companions: /\.msr$/i.test(file.name)?[...companions,...files.filter(f=>pairedBackup(f)&&f.name.slice(0,-1).toLowerCase()===file.name.toLowerCase())]:companions, resources: [], state: null, visible: true, opacity: 1 };
                e.expanded=previousIDs.size===0&&models.length===1&&/\.(dwg|dxf|msr%?)$/i.test(e.file.name);this.entries.push(e);
                if(incoming.length>1&&incoming.every(x=>/\.(dwg|dxf)$/i.test(x.file.name))&&/\.dxf$/i.test(file.name)&&file.size>=64*1024**2&&await this.prepareTerrain(e)){
                    e.opacity=.28;added.push(e);continue;
                }
                if(wireFile(file)){
                    e.opacity=.55;
                    if(pair){added.push(e);continue;}
                }
                if(pair&&/\.dm$/i.test(file.name)&&pair.blocks.file!==file){added.push(e);continue;}
                if (e&&!await this.activate(e)) {
                    this.entries = this.entries.filter(x => x !== e);
                }else added.push(e);
            }
            if(!added.length)return;
            if(pair&&this.entries.length===1&&wireFile(added[0].file)){
                if(!await this.activate(added[0]))this.entries=[];
                return;
            }
            if(this.indexedCad||datamineScene(this.entries)){
                await this.combine(true);
                return;
            }
            if (this.nativeScene || this.entries.length>1&&this.entries.every(e=>wireFile(e.file)) || !this.entries.some(e=>largeDm(e.file)||this.infos.get(e.id)?.msr?.indexed) && this.entries.filter(e => /\.(dwg|dxf|msr%?|dm|dmx|csv|txt|tsv)$/i.test(e.file.name)).length > 1) {
                if (!await this.combine(true, undefined, previousScene)) {
                    const all = this.entries, selection = this.selected;
                    this.entries = all.filter(e => previousIDs.has(e.id));
                    if (previousScene && this.entries.length > 1)
                        await this.combine(true, undefined, previousScene);
                    else if (previousActive) {
                        const previous = this.entries.find(e => e.id === previousActive);
                        if (previous)
                            await this.activate(previous);
                    }
                    this.entries = all;
                    this.selected = selection;
                    this.adapter.notice('El archivo permanece en el árbol para consulta individual. No se pudo añadir a la escena: comprueba unidades y avisos del archivo.', true);
                }
            }
            else if(this.entries.length>1&&this.entries.some(e=>this.infos.get(e.id)?.msr?.indexed)){this.adapter.notice('Las mallas grandes conservan su malla completa en consulta individual. Los demás archivos permanecen en el árbol; esta vista no los superpone.');}
            else if (previousActive && models.every(f => /\.(ifc|glb|gltf)$/i.test(f.name))) {
                const selected = this.selected;
                await this.activate(this.entries.find(e => e.id === previousActive)!);
                this.selected = selected;
                this.adapter.notice('Archivo añadido al árbol. IFC/GLB/glTF se consultan con doble clic en el archivo. La escena anterior se conserva.');
            }
        }
        catch (error) {
            this.adapter.notice(String(error), true);
        }
        finally {
            this.busy = false;
            this.render();
        }
    }
    private async activate(e: ProjectEntry) {
        this.snapshot();
        if (!await this.adapter.open(e.file, e.companions, e.state))
            return false;
        this.active = e.id;
        this.selected = e.id;
        this.composite = false;
        if (e.state?.kind === 'model')
            await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
        await this.adapter.restore(e.state, e.resources);
        this.adapter.fileVisibility?.(e.id, e.visible);
        this.snapshot();
        this.render();
        return true;
    }
    async select(id: string) {
        if (this.busy)
            return;
        const e = this.entries.find(e => e.id === id);
        if (!e)
            return;
        this.busy = true;
        this.render();
        try {
            await this.activate(e);if(/\.(dwg|dxf|msr%?)$/i.test(e.file.name))e.expanded=true;
        }
        catch (error) {
            this.adapter.notice('No se restauró todo el estado: ' + String(error), true);
        }
        finally {
            this.busy = false;
            this.render();
        }
    }
    async remove(id: string) {
        if (this.busy)
            return;
        this.snapshot();
        const index = this.entries.findIndex(e => e.id === id);
        if (index < 0)
            return;
        const wasPair=this.composite&&(!!datamineScene(this.entries)||this.entries.every(e=>wireFile(e.file)));
        const wasActive = this.active === id, preserve = this.composite ? this.adapter.capture().state : undefined, shared = /\.(dwg|dxf|msr%?|dm|dmx|csv|txt|tsv)$/i.test(this.entries[index].file.name);
        this.entries.splice(index, 1);
        this.docs.delete(id);
        this.models.delete(id);
        this.infos.delete(id);
        if (this.selected === id)
            this.selected = this.entries[Math.min(index, this.entries.length - 1)]?.id;
        if (wasPair || wasActive || this.composite && shared) {
            this.active = undefined;
            this.composite = false;
            if (this.entries.length) {
                if((wasPair||this.infos.get(this.entries[0].id)?.msr?.dxf)&&this.entries.length===1)await this.select(this.entries[0].id);
                else if(wasPair)await this.combine();
                else if(this.entries.length===1&&/\.msr%?$/i.test(this.entries[0].file.name))await this.select(this.entries[0].id);
                else if (this.entries.some(e => /\.(dwg|dxf|msr%?|dm|dmx|csv|txt|tsv)$/i.test(e.file.name)))
                    await this.combine(false, undefined, preserve);
                else
                    await this.select(this.entries[Math.min(index, this.entries.length - 1)].id);
            }
            else
                this.adapter.clear();
        }
        this.render();
    }
    async combine(force = false, activeID?: string, preserve?: any) {
        if (this.busy && !force)
            return;
        let pair=datamineScene(this.entries);
        if (!pair&&this.entries.some(e=>largeDm(e.file))) {
            this.adapter.notice('Los archivos DM grandes se consultan individualmente por sectores.',true);
            return false;
        }
        this.busy = true;
        this.snapshot();
        this.render();
        try {
            if(this.entries.length>1&&this.entries.every(e=>wireFile(e.file))){
                await this.adapter.jointMsr(this.entries);
                this.composite=true;this.active=undefined;
                this.selected=this.entries[0].id;this.snapshot();return true;
            }
            if(pair&&activeID&&pair.others.some(e=>e.id===activeID&&/\.dm$/i.test(e.file.name))){
                const target=this.entries.find(e=>e.id===activeID)!;
                if(!await this.activate(target))return false;
                for(const e of this.entries)e.dmPrimary=e===target||undefined;
                pair=datamineScene(this.entries)!;
            }
            if(pair){
                for(const item of pair.others){
                    if(wireFile(item.file)||/\.dm$/i.test(item.file.name)||this.docs.has(item.id)||this.models.has(item.id)||this.infos.get(item.id)?.msr?.indexed)continue;
                    if(!await this.activate(item))throw Error('No se pudo leer '+item.file.name);
                }
                if(this.active!==pair.blocks.id&&!await this.activate(pair.blocks))return false;
                for(const e of pair.others)if(/\.dm$/i.test(e.file.name))this.models.delete(e.id);
                await this.adapter.jointDatamine(pair.others,this.docs,this.models);
                this.composite=true;
                this.active=undefined;
                this.selected=activeID===pair.blocks.id?activeID:pair.others[0].id;
                this.snapshot();
                return true;
            }
            const cad = this.entries.filter(e => /\.(dwg|dxf|msr%?)$/i.test(e.file.name)), blocks = this.entries.filter(e => /\.(dm|dmx|csv|txt|tsv)$/i.test(e.file.name));
            if(cad.length>1&&cad.every(e=>/\.(dwg|dxf)$/i.test(e.file.name))){
                for(const e of cad)if(/\.dxf$/i.test(e.file.name)&&e.file.size>=64*1024**2&&!this.infos.has(e.id)&&!this.docs.has(e.id))
                    await this.prepareTerrain(e);
            }
            for (const e of [...cad, ...blocks])
                if (!this.docs.has(e.id) && !this.models.has(e.id) && !this.infos.get(e.id)?.msr?.indexed && !await this.activate(e))
                    throw Error('No se pudo leer ' + e.file.name);
            this.snapshot();
            if(this.nativeScene){
                await this.adapter.jointMsr(cad);
                this.composite=true;
                this.active=undefined;
                this.selected=activeID??this.selected??cad[0].id;
                this.snapshot();
                return true;
            }
            if(this.indexedCad){
                const drawings=cad.filter(e=>this.docs.has(e.id));
                const layers=[];
                for(const entry of cad.filter(e=>!this.docs.has(e.id))){
                    const surface=await this.prepareTerrain(entry);
                    if(!surface)throw Error('No se pudo leer '+entry.file.name);
                    if(entry.opacity===1&&entry.visual?.alpha===undefined)entry.opacity=.28;
                    layers.push({entry,surface});
                }
                const doc:CadDocument=drawings.length?combineCad(drawings.map(entry=>({entry:{...entry,visible:true,color:undefined,opacity:1},doc:this.docs.get(entry.id)!}))):{
                    format:'dxf',layers:{},blocks:{},entities:[],warnings:[],
                    metadata:{mxProjectComposite:true,mxSourceLayers:{},mxTerrainOrigin:layers[0].surface.result.origin}
                };
                doc.metadata.mxProjectStyles=Object.fromEntries(drawings.map(e=>[e.id,{color:e.color,opacity:e.opacity}]));
                this.adapter.combined(doc);
                for(const e of drawings)if(!e.visible)this.adapter.fileVisibility?.(e.id,false);
                this.adapter.attachDxf(layers);
                this.active=undefined;this.composite=true;this.selected=layers[0].entry.id;
                this.snapshot();return true;
            }
            if(cad.some(e=>this.infos.get(e.id)?.msr?.indexed)){this.adapter.notice('Las mallas grandes se consultan individualmente para conservar la malla completa. Los archivos permanecen en el árbol.',true);return false;}
            if (blocks.length) {
                const requested = activeID ?? this.compositeState?.mixed?.active ?? this.active, active = blocks.some(e => e.id === requested) ? requested : blocks[0].id;
                const input: MixedInput = { active, cad: cad.map(e => ({ id: e.id, name: e.label ?? e.file.name, doc: this.docs.get(e.id)!, opacity: e.opacity, color: e.color })), blocks: blocks.map(e => ({ id: e.id, name: e.label ?? e.file.name, model: this.models.get(e.id)!, state: e.state, opacity: e.opacity, color: e.color })) };
                await this.adapter.mixed(input, preserve);
                const state = this.adapter.capture().state;
                if (state?.mixed) {
                    for (const e of [...cad, ...blocks])
                        if (state.mixed.settings[e.id])
                            state.mixed.settings[e.id].visible = e.visible;
                    await this.adapter.restore(state, []);
                }
                this.adapter.notice('Vista conjunta: CAD y bloques en una sola escena. Usa las casillas del árbol para controlar cada archivo. IFC/GLB se siguen consultando individualmente.');
            }
            else {
                const doc = combineCad(cad.map(entry => ({ entry: { ...entry, visible: true, color: undefined, opacity: 1 }, doc: this.docs.get(entry.id)! })));
                doc.metadata.mxProjectStyles = Object.fromEntries(cad.map(e => [e.id, { color: e.color, opacity: e.opacity }]));
                this.adapter.combined(doc, preserve);
                for (const e of cad)
                    if (!e.visible)
                        this.adapter.fileVisibility?.(e.id, false);
                this.adapter.notice('Vista conjunta CAD: Model en coordenadas originales. Los Layouts y la edición se consultan en cada archivo.');
            }
            this.composite = true;
            this.active = undefined;
            this.selected = activeID ?? this.selected ?? this.entries[0]?.id;
            return true;
        }
        catch (error) {
            this.adapter.notice(String(error), true);
            return false;
        }
        finally {
            this.busy = false;
            this.render();
        }
    }
    changeActiveBlock(id: string) {
        if (this.busy)
            return;
        const state = this.adapter.capture().state;
        void this.combine(false, id, state);
    }
    private askDownloadName(suggested=this.projectName) {
        const dialog = document.getElementById('save-project-dialog') as HTMLDialogElement;
        const form = dialog.querySelector('form')!;
        const input = document.getElementById('project-name') as HTMLInputElement;
        input.value = suggested.replace(/\.mxproject$/i, '');
        input.setCustomValidity('');
        input.oninput = () => input.setCustomValidity('');
        return new Promise<string | undefined>(resolve => {
            let name: string | undefined;
            dialog.addEventListener('close', () => resolve(name), {once:true});
            document.getElementById('cancel-project-save')!.onclick = () => dialog.close();
            form.onsubmit = event => {
                event.preventDefault();
                name = projectFilename(input.value);
                if (!name) {
                    input.setCustomValidity('Escribe un nombre válido para el archivo.');
                    input.reportValidity();
                    return;
                }
                dialog.close();
            };
            dialog.showModal();
            input.select();
        });
    }
    private async pickDestination(suggestedName: string) {
        const picker = (window as Window & {showSaveFilePicker?: SavePicker}).showSaveFilePicker;
        try {
            return await picker?.call(window, {
                id: 'mx-cad-project',
                suggestedName,
                types: projectFileTypes
            });
        } catch (error) {
            if (!(error instanceof DOMException && error.name === 'SecurityError')) throw error;
        }
    }
    private async writeProjectFile(text: string|Blob, name: string, destination?: SaveDestination) {
        if (destination) {
            const writer = await destination.createWritable();
            try {
                if(typeof text==='string')await writer.write(text);
                else for(let i=0;i<text.size;i+=8*1024**2)await writer.write(text.slice(i,i+8*1024**2));
                await writer.close();
            } catch (error) {
                await writer.abort().catch(() => {});
                throw error;
            }
            return;
        }
        const url = URL.createObjectURL(typeof text==='string'?new Blob([text], {type:'application/json'}):text);
        const link = document.createElement('a');
        link.href = url;
        link.download = name;
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 60000);
    }
    private async save(linked=this.linked): Promise<'saved' | 'downloaded' | undefined> {
        if (this.busy || !this.hasContent) return;
        this.busy = true;
        try {
            this.render();
            const changing=linked!==this.linked;
            const suggested=changing?this.projectName.replace(/(-vinculado|-completo)?\.mxproject$/i,linked?'-vinculado.mxproject':'-completo.mxproject'):this.projectName;
            const destination = (changing?undefined:this.saveDestination) ?? await this.pickDestination(suggested);
            if(destination?.requestPermission && await destination.requestPermission({mode:'readwrite'})!=='granted')
                throw new DOMException('Permiso de escritura rechazado.', 'NotAllowedError');
            const name = destination?.name ?? (changing?undefined:this.downloadName) ?? await this.askDownloadName(suggested);
            if (!name) return;
            this.snapshot();
            const text = await savePackage(linked,label=>this.adapter.notice("Verificando "+label),this.entries, this.active, this.adapter.light(), this.composite, this.composite ? this.compositeState : null, { measurements:measurementSettings, drawings: draftStore.files, activeDrawing: draftStore.activeId??null, selected: this.selected??null, rightCollapsed: document.querySelector('.shell')!.classList.contains('right-collapsed'), leftCollapsed: document.querySelector('.shell')!.classList.contains('left-collapsed') });
            this.adapter.notice('Guardando proyecto…');
            await this.writeProjectFile(text, name, destination);
            this.linked=linked;
            this.projectName = name;
            this.saveDestination = destination;
            this.downloadName = destination?undefined:name;
            this.saved = this.fingerprint();
            this.adapter.notice((destination ? 'Proyecto guardado: ' + name : 'Descarga iniciada: ' + name + ' · copia del proyecto')+(linked?' · Vinculado. Conserva los originales.':''));
            return destination ? 'saved' : 'downloaded';
        } catch (error) {
            if (this.saveDestination && error instanceof DOMException &&
                ['NotAllowedError', 'NotFoundError', 'SecurityError'].includes(error.name)) {
                this.saveDestination = undefined;
                this.adapter.notice('No se pudo escribir en el archivo anterior. Pulsa Guardar proyecto para elegir de nuevo la ubicación.', true);
            } else if (!(error instanceof DOMException && error.name === 'AbortError')) {
                this.adapter.notice(String(error), true);
            }
        } finally {
            this.busy = false;
            this.render();
        }
    }
    private async openProject() {
        if(this.busy)return;
        const picker=(window as Window & {showOpenFilePicker?:OpenPicker}).showOpenFilePicker;
        if(picker){
            try {
                const [destination]=await picker.call(window,{id:'mx-cad-project',types:projectFileTypes});
                if(destination)await this.load(await destination.getFile(),destination);
                return;
            }catch(error){
                if(error instanceof DOMException && error.name==='AbortError')return;
                if(!(error instanceof DOMException && error.name==='SecurityError')){
                    this.adapter.notice(String(error),true);
                    return;
                }
            }
        }
        document.getElementById('project-input')!.click();
    }
    private recovery=new LocalSession(()=>{
        if(this.busy)return undefined;
        if(!this.hasContent)return null;
        this.snapshot();
        const shell=document.querySelector('.shell')!;
        const ui=JSON.parse(JSON.stringify({
            measurements:measurementSettings,drawings:draftStore.files,activeDrawing:draftStore.activeId,
            selected:this.selected,leftCollapsed:shell.classList.contains('left-collapsed'),
            rightCollapsed:shell.classList.contains('right-collapsed')
        }));
        return {name:this.projectName,...sessionData(this.entries,this.active,this.adapter.light(),this.composite,this.composite?this.compositeState:null,ui)};
    });
    async startRecovery(){
        await this.recovery.start(async(name,state)=>{
            if(this.hasContent||this.busy)return false;
            const ok=await this.load(new File([],name),undefined,state);
            return ok===true;
        });
    }
    async load(file: File, destination?: SaveDestination,recovered?:ReturnType<typeof recoverData>) {
        if (this.busy)
            return;
        if (!await this.confirmReplace('Abrir proyecto'))
            return;
        this.busy = true;
        this.snapshot();
        this.render();
        let viewChanged = false;
        const previous = { entries: this.entries, active: this.active, docs: this.docs, models: this.models, infos: this.infos, selected: this.selected, composite: this.composite, state: this.compositeState };
        try {
            const p = recovered??await loadPackage(file,chooseOriginals,label=>this.adapter.notice('Verificando '+label));
            const restoredDrafts=validateDrafts(p.ui?.drawings??[]);
            const restoredMeasurements=p.ui?.measurements??null;
            this.entries = p.entries;
            this.active = undefined;
            this.docs = new Map();
            this.models = new Map();
            this.infos = new Map();
            this.composite = false;
            const drawing=p.combined&&this.entries.some(x=>/\.dxf$/i.test(x.file.name)&&x.file.size>=64*1024**2)
                ?this.entries.find(x=>/\.dwg$/i.test(x.file.name)):undefined;
            const e = (p.combined?datamineScene(this.entries)?.blocks:undefined)??drawing??this.entries.find(e => e.id === p.active) ?? this.entries[0];
            viewChanged = true;
            if(!e)this.adapter.clear();
            if (e&&!await this.activate(e))
                throw Error('No se pudo abrir el archivo activo del proyecto.');
            this.selected = this.entries.some(x => x.id === p.ui?.selected) ? p.ui.selected : this.active;
            if (this.selected)
                document.querySelector('.shell')!.classList.add('has-project-selection');
            document.querySelector('.shell')!.classList.toggle('left-collapsed', p.ui?.leftCollapsed === true);
            document.getElementById('expand-left')!.hidden = p.ui?.leftCollapsed !== true;
            document.querySelector('.shell')!.classList.toggle('right-collapsed', p.ui?.rightCollapsed === true);
            document.getElementById('expand-right')!.hidden = p.ui?.rightCollapsed !== true;
            this.adapter.background(p.light);
            this.adapter.notice('Proyecto local restaurado. Los formatos compatibles se reúnen automáticamente.');
            if (p.combined) {
                await this.combine(true, p.combinedState?.mixed?.active, p.combinedState);
                if (this.composite && p.combinedState)
                    await this.adapter.restore(p.combinedState, []);
            }
            restoreMeasurementSettings(restoredMeasurements);window.dispatchEvent(new Event('mx:unitschange'));draftStore.files=restoredDrafts;draftStore.activeId=restoredDrafts.find(d=>d.id===p.ui?.activeDrawing)?.id;window.dispatchEvent(new Event('mx:drafts-restored'));
            if(p.combined&&!this.composite&&recovered)throw Error('No se pudo reunir la escena guardada.');
            if(recovered&&this.entries.some(e=>e.id===p.ui?.selected))this.selected=p.ui.selected;
            this.saved = recovered?'':this.fingerprint();
            this.linked=p.linked;
            this.projectName = file.name;
            this.saveDestination = destination;
            this.downloadName = undefined;
            return true;
        }
        catch (error) {
            this.entries = previous.entries;
            this.active = previous.active;
            this.docs = previous.docs;
            this.models = previous.models;
            this.infos = previous.infos;
            this.selected = previous.selected;
            this.composite = previous.composite;
            if (viewChanged) {
                const old = this.entries.find(e => e.id === previous.active);
                try {
                    if (old && await this.adapter.open(old.file, old.companions, old.state)) {
                        await new Promise<void>(r => requestAnimationFrame(() => requestAnimationFrame(() => r())));
                        await this.adapter.restore(old.state, old.resources);
                    }
                    else if (previous.composite && previous.state?.mixed) {
                        this.composite = false;
                        await this.combine(true, previous.state.mixed.active, previous.state);
                        await this.adapter.restore(previous.state, []);
                    }
                    else if (previous.composite)
                        this.adapter.combined(combineCad(this.entries.filter(e => e.visible && this.docs.has(e.id)).map(entry => ({ entry, doc: this.docs.get(entry.id)! }))));
                }
                catch {
                    this.adapter.notice('No se pudo restaurar la vista anterior. Los archivos del proyecto se conservaron.', true);
                }
            }
            this.adapter.notice('No se abrió el proyecto: ' + String(error), true);
        }
        finally {
            this.busy = false;
            this.render();
        }
    }
    private fingerprint() { this.snapshot(); return JSON.stringify([measurementSettings,draftStore.files,draftStore.activeId,this.entries.map(e => ({ id: e.id, label: e.label, visible: e.visible, opacity: e.opacity, visual: e.visual, color: e.color, state: e.state }))]); }
    private askBeforeReplacing(title: string, downloaded = false) {
        const dialog = document.getElementById('new-project-dialog') as HTMLDialogElement;
        document.getElementById('replace-project-title')!.textContent = title;
        document.getElementById('replace-project-message')!.textContent = downloaded
            ? 'Comprueba que el archivo .mxproject se haya guardado antes de continuar.'
            : 'El proyecto actual contiene cambios sin guardar.';
        return new Promise<string>(resolve => {
            dialog.oncancel = () => resolve('cancel');
            for (const button of dialog.querySelectorAll<HTMLButtonElement>('[data-new]')) {
                const action = button.dataset.new!;
                button.hidden = action !== 'cancel' && (downloaded ? action !== 'continue' : action === 'continue');
                button.onclick = () => { dialog.close(); resolve(action); };
            }
            dialog.showModal();
        });
    }
    private async confirmReplace(title: string) {
        if (!this.hasContent || this.fingerprint() === this.saved)
            return true;
        const action = await this.askBeforeReplacing(title);
        if (action === 'discard')
            return true;
        if (action !== 'save')
            return false;

        const previousSave = this.saved;
        const result = await this.save();
        if (result !== 'downloaded')
            return result === 'saved';
        if (await this.askBeforeReplacing(title, true) === 'continue')
            return true;
        this.saved = previousSave;
        return false;
    }
    private askNewProject() {
        const dialog = document.getElementById('create-project-dialog') as HTMLDialogElement;
        const form = dialog.querySelector('form')!;
        const input = document.getElementById('new-project-name') as HTMLInputElement;
        input.value = '';
        input.setCustomValidity('');
        input.oninput = () => input.setCustomValidity('');
        return new Promise<{name: string} | 'temporary' | undefined>(resolve => {
            const finish = (choice?: {name: string} | 'temporary') => {
                dialog.close();
                resolve(choice);
            };
            dialog.oncancel = () => resolve(undefined);
            document.getElementById('cancel-create-project')!.onclick = () => finish();
            document.getElementById('create-temporary-project')!.onclick = () => finish('temporary');
            form.onsubmit = event => {
                event.preventDefault();
                const name = projectFilename(input.value);
                if (name) finish({name});
                else {
                    input.setCustomValidity('Escribe un nombre válido para el archivo.');
                    input.reportValidity();
                }
            };
            dialog.showModal();
        });
    }
    async newProject() {
        if (this.busy || !await this.confirmReplace('Nuevo proyecto')) return;
        const choice = await this.askNewProject();
        if (!choice) return;
        this.busy = true;
        this.render();
        try {
            let name = 'proyecto.mxproject';
            let destination: SaveDestination | undefined;
            if (choice !== 'temporary') {
                destination = await this.pickDestination(choice.name);
                name = destination?.name ?? choice.name;
                const text = await writeProject([], undefined, this.adapter.light());
                await this.writeProjectFile(text, name, destination);
            }
            this.adapter.clear();
            this.reset();
            restoreMeasurementSettings(null);
            await this.recovery.clear();
            this.projectName = name;
            this.saveDestination = destination;
            this.downloadName = choice!=='temporary'&&!destination?name:undefined;
            this.saved = '';
            if (choice !== 'temporary') {
                this.adapter.notice(destination ? 'Proyecto creado: ' + name : 'Proyecto creado. Descarga iniciada: ' + name);
            }
        } catch (error) {
            if (!(error instanceof DOMException && error.name === 'AbortError')) this.adapter.notice(String(error), true);
        } finally {
            this.busy = false;
            this.render();
        }
    }
    showBlockTools(){
        const id=this.composite?(datamineScene(this.entries)?.blocks.id??this.adapter.context?.().mixed?.active):this.active;
        const entry=this.entries.find(e=>e.id===id);
        if(entry)this.inspect(entry);
    }
    private fileMenu(event: MouseEvent, e: ProjectEntry) {
        event.preventDefault();
        event.stopPropagation();
        if (this.busy) return;
        document.getElementById('file-actions')?.remove();
        const menu = document.createElement('div');
        menu.id = 'file-actions';
        menu.popover = 'auto';
        menu.setAttribute('role', 'group');
        menu.setAttribute('aria-label', e.label ?? e.file.name);
        const add = (label: string, action: () => void) => {
            const item = document.createElement('button');
            item.type = 'button';
            item.textContent = label;
            item.onclick = () => {
                menu.hidePopover();
                if (!this.busy && this.entries.includes(e)) action();
            };
            menu.append(item);
        };
        add('Ajustar al archivo', async () => {
            if (!this.composite && this.active !== e.id) await this.select(e.id);
            if (this.composite || this.active === e.id) this.adapter.fit?.(e.id);
        });
        add('Quitar del proyecto', () => void this.remove(e.id));
        menu.ontoggle = () => { if (!menu.matches(':popover-open')) menu.remove(); };
        document.body.append(menu);
        menu.showPopover();
        menu.style.left = Math.max(0, Math.min(event.clientX, innerWidth - menu.offsetWidth - 4)) + 'px';
        menu.style.top = Math.max(0, Math.min(event.clientY, innerHeight - menu.offsetHeight - 4)) + 'px';
        menu.querySelector('button')!.focus({preventScroll:true});
    }
    private inspect(e: ProjectEntry) { this.adapter.inspect?.(); this.selected = e.id; document.querySelector('.shell')!.classList.add('has-selection', 'has-project-selection'); this.render(false); }
    refreshVisual(){
        this.adapter.visual(this.entries.filter(e=>this.composite||e.id===this.active),this.composite);
    }
    render(rebuildTree = true) {
        this.renderGroup=this.composite?datamineScene(this.entries):undefined;
        this.updateUnitWarning();
        const host = document.getElementById('project-tree')!;
        const layerEditor=document.getElementById('cad-edit-tools')!;
        if(rebuildTree){document.querySelector('.sidebar')!.append(layerEditor);host.replaceChildren();}
        const button = (text: string, action: () => void) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = text; b.disabled = this.busy; b.onclick = action; return b; };
        if (rebuildTree) {
            if (!this.composite && this.entries.length > 1)
                host.append(button('Volver a la escena del proyecto', () => void this.combine()));
            for (const e of this.entries) {
                const branch = document.createElement('details');
                branch.open = !!e.expanded;
                branch.className = 'file-branch';
                branch.dataset.file = e.id;
                branch.classList.toggle('selected', e.id === this.selected);
                branch.classList.toggle('file-hidden', !e.visible);
                branch.ontoggle = () => { const changed = e.expanded !== branch.open; e.expanded = branch.open; if (changed && branch.open) {
                    const focused = document.activeElement === summary;
                    this.render();
                    if (focused)
                        document.querySelector<HTMLElement>('[data-file="' + CSS.escape(e.id) + '"]>summary')?.focus({ preventScroll: true });
                } };
                const summary = document.createElement('summary');
                summary.setAttribute('role', 'treeitem');
                summary.setAttribute('aria-selected', String(e.id === this.selected));
                const visible = document.createElement('input');
                visible.type = 'checkbox';
                visible.checked = e.visible;
                visible.disabled = this.busy;
                visible.setAttribute('aria-label', 'Mostrar archivo ' + (e.label ?? e.file.name));
                visible.onclick = event => event.stopPropagation();
                visible.onchange = () => void this.visibility(e, visible.checked);
                const fileButton=button('▣ ' + (e.label ?? e.file.name), () => this.inspect(e));
                summary.oncontextmenu = event => this.fileMenu(event, e);
                fileButton.title = 'Clic derecho para ajustar o quitar. Doble clic para ver solo este archivo.';
                fileButton.ondblclick = () => void this.select(e.id);
                const tint=this.msrColor(e);
                if(tint)fileButton.style.borderLeft='5px solid '+(e.color??tint);
                summary.append(visible,fileButton);
                if (/\.(ifc|glb|gltf)$/i.test(e.file.name)) {
                    const badge = document.createElement('span');
                    badge.className = 'badge';
                    badge.textContent = 'Individual';
                    badge.title = 'Este formato no se superpone con CAD y bloques; abre su vista individual.';
                    summary.append(badge);
                }
                branch.append(summary);
                if (!e.expanded) {
                    host.append(branch);
                    continue;
                }
                if(this.composite&&this.nativeScene&&/\.msr%?$/i.test(e.file.name)){
                    host.append(branch);
                    continue;
                }
                const doc = this.docs.get(e.id), model = this.models.get(e.id);
                if (doc) {
                    const section = document.createElement('details');
                    const title = document.createElement('summary');
                    title.textContent = 'Capas CAD · ' + Object.keys(doc.layers).length;
                    section.append(title);
                    for (const [key, layer] of Object.entries(doc.layers)) {
                        const row = document.createElement('div');
                        row.className = 'tree-layer';
                        const toggle = document.createElement('input');
                        toggle.type = 'checkbox';
                        toggle.checked = layer.isVisible !== false && !layer.isFrozen;
                        toggle.setAttribute('aria-label', 'Mostrar capa ' + key + ' de ' + (e.label ?? e.file.name));
                        toggle.onchange = () => {
                            layer.isVisible = toggle.checked;
                            layer.isFrozen = false;
                            e.state = { ...e.state, layers: Object.entries(doc.layers).map(([key, l]) => ({ key, visible: l.isVisible !== false, frozen: !!l.isFrozen })) };
                            if (this.composite || this.active === e.id)
                                this.adapter.layer?.(e.id, key, toggle.checked);
                        };
                        row.append(toggle, button(key, () => { this.inspect(e); const info = document.getElementById('project-properties')!; const label = document.createElement('p'); label.textContent = 'Capa: ' + key + ' · ' + (layer.isVisible === false ? 'Oculta' : 'Visible') + ' · Color: ' + String(layer.color ?? 'BYLAYER'); info.append(label); }));
                        section.append(row);
                    }
                    if(this.composite||e.id!==this.active)branch.append(section);
                    const spaces = document.createElement('details'), label = document.createElement('summary');
                    label.textContent = 'Model y Layouts';
                    spaces.append(label, button('Model', () => void this.openSpace(e, 'model')));
                    for (const sheet of sheetsOf(doc))
                        spaces.append(button(sheet.name, () => void this.openSpace(e, sheet.id)));
                    branch.append(spaces);
                }
                if (model) {
                    for (const title of ['Atributos (' + model.columns.length + ')', 'Filtros, leyendas y cortes']) {
                        const section = document.createElement('details'), heading = document.createElement('summary');
                        heading.textContent = title;
                        section.append(heading);
                        if (title.startsWith('Atributos')) {
                            const names = document.createElement('p');
                            names.textContent = model.columns.map(c => c.name).join(' · ');
                            section.append(names);
                        }
                        else
                            section.append(button('Editar este modelo', () => {
                                this.inspect(e);
                                if (this.composite)
                                    this.changeActiveBlock(e.id);
                                else
                                    void this.select(e.id);
                            }));
                        branch.append(section);
                    }
                }
                if (!doc && !model) {
                    const info = this.infos.get(e.id);
                    if (info?.items?.length) {
                        const section = document.createElement('details'), title = document.createElement('summary');
                        title.textContent = (info.msr?.datamine?'Mallas Datamine · ':info.msr?.dxf?'Superficies DXF · ':info.msr?'Superficies MSR · ':'Elementos BIM · ') + info.count;
                        section.append(title);
                        for (const item of info.items)
                            section.append(button(item.name, () => {
                                if (this.active === e.id) {
                                    this.inspect(e);
                                    this.adapter.selectItem?.(item.id);
                                }
                                else
                                    void this.select(e.id).then(() => this.adapter.selectItem?.(item.id));
                            }));
                        if (info.count > 500) {
                            const note = document.createElement('p');
                            note.textContent = 'Primeros 500 elementos. Abre el archivo individualmente para buscar en todos.';
                            section.append(note);
                        }
                        branch.append(section);
                    }
                }
                host.append(branch);
            }
        }
        else {
            for (const branch of host.querySelectorAll<HTMLElement>('[data-file]')) {
                const selected = branch.dataset.file === this.selected;
                branch.classList.toggle('selected', selected);
                branch.querySelector('summary')?.setAttribute('aria-selected', String(selected));
            }
        }
        const panel = document.getElementById('project-properties')!;
        panel.replaceChildren();
        const selected = this.entries.find(e => e.id === this.selected);
        if (!selected)
            document.querySelector('.shell')!.classList.remove('has-project-selection');
        const tools = document.getElementById('model-tools')!;
        const scene = this.adapter.context?.() ?? this.adapter.capture().state;
        const pair=this.composite?datamineScene(this.entries):undefined;
        tools.hidden = !!selected && selected.id !== (pair?.blocks.id ?? scene?.mixed?.active ?? this.active);
        layerEditor.hidden=this.composite||!!this.models.get(this.active??'')||!!this.infos.get(this.active??'');
        const activeBranch=Array.from(host.querySelectorAll<HTMLElement>('[data-file]')).find(b=>b.dataset.file===this.active);
        if(activeBranch&&!layerEditor.hidden)activeBranch.append(layerEditor);
        const legacy = document.querySelector<HTMLElement>('.properties>.panel-content');
        if (legacy)
            legacy.hidden = !!selected && selected.id !== this.active;
        const displayed=this.entries.filter(e=>this.composite||e.id===this.active);
        const apply=()=>this.adapter.visual(displayed,this.composite);
        if(!this.busy)apply();
        if (selected) {
            const e = selected, doc = this.docs.get(e.id), model = this.models.get(e.id), heading = document.createElement('h2');
            heading.textContent = e.label ?? e.file.name;
            panel.append(heading);
            const info = document.createElement('p');
            const declaredUnit=unitKey(doc?.header?.$INSUNITS??doc?.header?.INSUNITS??doc?.units??this.infos.get(e.id)?.msr?.units??model?.units);const assignedUnit=measurementSettings.assignments[e.id];
            info.textContent = (e.file.name.split('.').pop() ?? '').toUpperCase() + ' · ' + (declaredUnit?'Unidades declaradas: '+unitDefinitions[declaredUnit].label:assignedUnit?'Unidades asignadas en el proyecto: '+unitDefinitions[assignedUnit].label:'Unidades no declaradas') + ' · ' + (model ? model.count + ' bloques' : doc ? doc.entities.length + ' entidades' : this.infos.has(e.id) ? this.infos.get(e.id).count + ' elementos' : this.composite&&datamineScene(this.entries)?'Escena Datamine':'Consulta individual') + ' · ' + (e.visible ? 'Visible' : 'Oculto');
            panel.append(info);
            const meshes=displayed.includes(e)?this.adapter.meshes(e.id):[];
            const unit=declaredUnit??assignedUnit;
            if(displayed.includes(e))fileProperties(panel,e,doc,meshes,unit?unitDefinitions[unit].symbol:'u',apply,!!scene?.mixed);
            const msr=(doc?.metadata.mxMsrSource??this.infos.get(e.id)?.msr) as import('./msr-import').MsrReport|undefined;
            if(msr){const summary=document.createElement('p');summary.textContent=msr.datamine?`Datamine · ${msr.vertices} puntos · ${msr.triangles} triángulos`:msr.dxf?`DXF · ${msr.records} caras · ${msr.triangles} triángulos · Vista 3D`:`MSR nativo experimental · ${msr.meshes} malla(s) · ${msr.curves??0} curva(s) (${msr.closedCurves??0} cerradas) · ${msr.markers?msr.markers+' marcadores · ':''}${msr.vertices} vértices · ${msr.triangles} caras. Color uniforme recuperado cuando está declarado y verificado; otros materiales y atributos pueden faltar. ${msr.indexed?'Vista indexada completa; DXF de esta malla grande no disponible.':'La exportación DXF es parcial.'} El original se conserva en el proyecto.`;panel.append(summary);}
            if (doc) {
                const min = doc.header?.EXTMIN ?? doc.header?.$EXTMIN, max = doc.header?.EXTMAX ?? doc.header?.$EXTMAX;
                const xyz = (p: any) => p && ['x', 'y', 'z'].every(k => Number.isFinite(p[k])) ? [p.x, p.y, p.z] : undefined;
                const a = xyz(min), b = xyz(max), bounds = document.createElement('p');
                bounds.textContent = msr?.bounds?'Límites XYZ calculados de la geometría: '+msr.bounds.min.join(', ')+' → '+msr.bounds.max.join(', '):a && b ? 'Límites XYZ declarados: ' + a.join(', ') + ' → ' + b.join(', ') : 'Límites XYZ: no disponibles en los metadatos del lector.';
                panel.append(bounds);
            }
            const declared = this.infos.get(e.id)?.bounds;
            if (declared) {
                const bounds = document.createElement('p');
                bounds.textContent = 'Límites XYZ de origen: ' + declared.min.join(', ') + ' → ' + declared.max.join(', ');
                panel.append(bounds);
            }
            if (model) {
                const limits = document.createElement('p');
                let text = this.infoCache.get(model);
                if (!text) {
                    const box = blockBounds(model);
                    text = 'Límites XYZ del modelo: ' + box.min.map(n => n.toFixed(3)).join(', ') + ' → ' + box.max.map(n => n.toFixed(3)).join(', ');
                    this.infoCache.set(model, text);
                }
                limits.textContent = text;
                panel.append(limits);
            }
            if (pair&&(model||/\.dm$/i.test(e.file.name))&&pair.blocks!==e)panel.append(button('Activar para filtros, leyenda y estadística',()=>this.changeActiveBlock(e.id)));
            if (!pair && model && this.composite && e.id !== scene?.mixed?.active)
                panel.append(button('Editar filtros, leyendas y cortes', () => this.changeActiveBlock(e.id)));
            if (scene?.mixed?.settings[e.id] || this.composite && (doc||meshes.length||pair?.others.includes(e)||this.nativeScene&&/\.msr%?$/i.test(e.file.name))) {
                const label = document.createElement('label');
                label.textContent = 'Opacidad visual de superficies ';
                const opacity = document.createElement('input');
                opacity.type = 'range';
                opacity.min = '0';
                opacity.max = '1';
                opacity.step = '.05';
                opacity.value = String(scene?.mixed?.settings[e.id]?.opacity ?? e.opacity);
                opacity.setAttribute('aria-label', 'Opacidad de ' + (e.label ?? e.file.name));
                opacity.oninput = () => { if(e.visual)delete e.visual.alpha; e.opacity = Number(opacity.value); void this.appearance(e); };
                label.append(opacity);
                const color = document.createElement('input');
                color.type = 'color';
                color.value = e.color ?? this.msrColor(e) ?? '#ffffff';
                color.setAttribute('aria-label', 'Color visual de ' + (e.label ?? e.file.name));
                color.onchange = () => { e.color = color.value; void this.appearance(e); };
                if(!panel.querySelector('[aria-label="Transparencia"]')&&(model||meshes.length||scene?.mixed||pair?.others.includes(e)))panel.append(label);
                panel.append(color, button('Color original', () => { e.color = undefined; color.value = this.msrColor(e)??'#ffffff'; void this.appearance(e); }));
            }
            const rename = document.createElement('input');
            rename.value = e.label ?? e.file.name;
            rename.maxLength = 512;
            rename.setAttribute('aria-label', 'Nombre mostrado');
            rename.onchange = () => {
                if (rename.value.trim())
                    e.label = rename.value.trim();
                this.render();
            };
            panel.append(rename);
        }
        document.getElementById('stat-files')!.textContent = String(this.entries.length+draftStore.files.length);
        document.getElementById('file-count')!.textContent = (this.entries.length+draftStore.files.length) + ' archivo(s) en proyecto';
        const saveButton = document.getElementById('save-project-top')!;
        saveButton.textContent = this.saveDestination || this.downloadName ? 'Guardar proyecto' : 'Guardar proyecto…';
        if(this.linked)saveButton.textContent='Guardar vinculado'+(this.saveDestination||this.downloadName?'':'…');
        const alt=document.getElementById('save-alternate') as HTMLButtonElement;
        alt.textContent=this.linked?'Guardar como completo…':'Guardar como vinculado…';
        alt.title=this.linked?'Incluir los archivos originales':'Guardar solo referencias y ajustes. Al abrir se piden los originales.';
        alt.disabled=this.busy||!this.hasContent||(!this.linked&&!this.entries.length);
        saveButton.title = this.saveDestination ? 'Actualizar ' + this.saveDestination.name : this.downloadName ? 'Descargar una copia con el nombre ' + this.downloadName : 'Elegir dónde guardar el proyecto';
        this.adapter.locked?.(this.busy);
        if(!this.busy)this.recovery.schedule();
    }
    visibleFileNames() { return this.entries.filter(e=>e.visible).map(e=>e.label??e.file.name); }
    entitySelection(detail?: any) { this.selected = this.entries.some(e => e.id === detail?.fileID) ? detail.fileID : undefined; this.render(false); if (detail) {
        const pre = document.createElement('pre');
        pre.className = 'picked-properties';
        pre.textContent = JSON.stringify({ archivo: detail.name, atributos: detail.attributes ?? {}, coordenadasOriginales: detail.worldPoint }, null, 2);
        document.getElementById('project-properties')!.append(pre);
    } }
    private async openSpace(e: ProjectEntry, id: string) { await this.select(e.id); this.adapter.space?.(id); }
    private async appearance(e: ProjectEntry) {
        const tint=this.msrColor(e);
        if(tint){
            const label=document.querySelector<HTMLElement>('[data-file="'+CSS.escape(e.id)+'"]>summary button');
            if(label)label.style.borderLeftColor=e.color??tint;
        }
        if (this.adapter.context && !this.adapter.context().mixed) {
            this.adapter.fileAppearance?.(e.id, e.color, e.visual?.alpha===undefined?e.opacity:1-e.visual.alpha/100);
            return;
        }
        const state = this.adapter.capture().state;
        if (!state?.mixed?.settings[e.id]) {
            this.adapter.fileAppearance?.(e.id, e.color, e.visual?.alpha===undefined?e.opacity:1-e.visual.alpha/100);
            return;
        }
        Object.assign(state.mixed.settings[e.id], { opacity: e.opacity, color: e.color ?? null });
        await this.adapter.restore(state, []);
        this.compositeState = state;
    }
    private async visibility(e: ProjectEntry, visible: boolean) {
        e.visible = visible;
        if (!this.composite && this.active && this.active !== e.id) {
            this.render();
            return;
        }
        const state = this.adapter.capture().state;
        if (this.composite && state?.mixed?.settings[e.id]) {
            state.mixed.settings[e.id].visible = visible;
            await this.adapter.restore(state, []);
            this.compositeState = state;
            this.render();
        }
        else if (this.composite && /\.(ifc|glb|gltf)$/i.test(e.file.name)) {
            this.render();
        }
        else if ((this.composite || this.active === e.id) && this.adapter.fileVisibility?.(e.id, visible)) {
            this.render();
        }
        else if (this.entries.some(x => x.visible)) {
            await this.combine();
        }
        else {
            this.adapter.clear();
            this.composite = false;
            this.active = undefined;
            this.render();
        }
    }
}

async function chooseOriginals(names:string[]){
    const dialog=document.createElement('dialog');
    dialog.id='linked-originals';
    dialog.innerHTML='<h2>Proyecto vinculado</h2><p>Selecciona los originales o el RAR que los contiene. Puedes añadir archivos de varias carpetas. Se verificará su contenido antes de abrir el proyecto.</p><ul style="max-height:25vh;overflow:auto;overflow-wrap:anywhere"></ul><input type="file" multiple aria-label="Añadir originales"><p role="status"></p><button disabled>Verificar y abrir</button> <button>Cancelar</button>';
    const list=dialog.querySelector('ul')!;
    for(const name of names){
        const item=document.createElement('li');
        item.textContent=name;
        list.append(item);
    }
    const selected:File[]=[];
    const input=dialog.querySelector('input')!;
    const [accept,cancel]=dialog.querySelectorAll('button');
    input.onchange=()=>{
        selected.push(...Array.from(input.files??[]));
        input.value='';
        accept.disabled=!selected.length;
        dialog.querySelector('[role=status]')!.textContent=selected.map(f=>f.name).join(', ');
    };
    document.body.append(dialog);
    await new Promise<void>((resolve,reject)=>{
        accept.onclick=()=>dialog.close('open');
        cancel.onclick=()=>dialog.close();
        dialog.onclose=()=>{
            dialog.remove();
            if(dialog.returnValue==='open')resolve();
            else reject(new DOMException('Selección cancelada','AbortError'));
        };
        dialog.showModal();
    });
    const expanded=await expandArchives(selected,new AbortController());
    const {importWireframes}=await import('./datamine-wireframe');
    return importWireframes(expanded);
}
