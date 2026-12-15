import {datamineHeader} from './datamine-reader.ts';

type Row = (values:number[], row:number)=>void;

async function records(file:File, fields:string[], consume:Row){
    const buffer=await file.arrayBuffer();
    const bytes=new Uint8Array(buffer);
    const validate=(values:number[],row:number)=>{
        if(values.some(n=>!Number.isFinite(n)||Math.abs(n+1e30)<=2e23))
            throw Error(`${file.name}, registro ${row}: valor ausente o inválido.`);
        consume(values,row);
    };
    const missing=(name:string)=>Error(`${file.name}: falta el campo numérico ${name}.`);
    if(bytes.subarray(0,256).includes(0)){
        const {defs,count,width,word,page,headerPages,perPage,little}=datamineHeader(buffer);
        const columns=fields.map(name=>{
            const column=defs.find(d=>d.name.trim().toUpperCase()===name&&d.numeric);
            if(!column)throw missing(name);
            return column;
        });
        const view=new DataView(buffer);
        for(let i=0;i<count;i++){
            const base=(headerPages+Math.floor(i/perPage))*page+i%perPage*width*word;
            validate(columns.map(c=>{
                if(!c.position)return Number(c.fallback);
                const offset=base+(c.position-1)*word;
                return word===8?view.getFloat64(offset,little):view.getFloat32(offset,little);
            }),i+1);
        }
    }else{
        const lines=new TextDecoder().decode(buffer).trim().split(/\r?\n/);
        const separator=lines[0].match(/[,;\t]/)?.[0]??/\s+/;
        const split=(line:string)=>line.trim().split(separator).map(v=>v.trim().replace(/^"|"$/g,''));
        const header=split(lines[0].toUpperCase());
        const indices=fields.map(name=>{
            const index=header.indexOf(name);
            if(index<0)throw missing(name);
            return index;
        });
        for(let i=1;i<lines.length;i++){
            if(!lines[i].trim())continue;
            const cells=split(lines[i]);
            validate(indices.map(j=>cells[j]?Number(cells[j]):NaN),i);
        }
    }
}

// A DXF with explicit faces works with the existing project, measurement and export paths.
async function mesh(pt:File,tr:File){
    const points=new Map<number,number[]>();
    await records(pt,['PID','XP','YP','ZP'],([id,...xyz],row)=>{
        if(!Number.isSafeInteger(id)||points.has(id))throw Error(`${pt.name}, registro ${row}: PID inválido o duplicado (${id}).`);
        points.set(id,xyz);
    });
    const chunks:BlobPart[]=[];
    let data='0\nSECTION\n2\nENTITIES\n',count=0;
    await records(tr,['PID1','PID2','PID3'],(ids,row)=>{
        if(new Set(ids).size!==3)throw Error(`${tr.name}, registro ${row}: vértices repetidos.`);
        data+='0\n3DFACE\n8\nDATAMINE\n';
        for(let i=0;i<4;i++){
            const id=ids[Math.min(i,2)],p=points.get(id);
            if(!p)throw Error(`${tr.name}, registro ${row}: PID ${id} ausente en ${pt.name}.`);
            data+=`1${i}\n${p[0]}\n2${i}\n${p[1]}\n3${i}\n${p[2]}\n`;
        }
        if(++count%4096===0){chunks.push(new Blob([data]));data='';}
    });
    if(!count)throw Error(`${tr.name}: sin triángulos.`);
    chunks.push(data+'0\nENDSEC\n0\nEOF\n');
    return new File(chunks,tr.name+'.dxf',{type:'application/dxf'});
}

// An ordinary block model may also end in pt.dm or tr.dm. Check its schema first.
async function isMeshTable(file:File,role:string){
    const prefix=await file.slice(0,4096).arrayBuffer();
    if(!new Uint8Array(prefix).includes(0))return false;
    try{
        const {headerPages,page}=datamineHeader(prefix,file.size,true);
        const size=headerPages*page;
        const header=size<=prefix.byteLength?prefix:await file.slice(0,size).arrayBuffer();
        const fields=new Set(datamineHeader(header,file.size).defs.filter(d=>d.numeric).map(d=>d.name.toUpperCase()));
        const required=role==='pt'?['PID','XP','YP','ZP']:['PID1','PID2','PID3'];
        return !fields.has('XC')&&required.every(field=>fields.has(field));
    }catch{return false;}
}

export async function importWireframes(files:File[]){
    const names=new Set(files.map(f=>f.name.toLowerCase()));
    const groups=new Map<string,{pt?:File,tr?:File}>();
    const output:File[]=[];
    for(const file of files){
        const dm=/^(.+?)(pt|tr)\.dm$/i.exec(file.name);
        if(dm){
            const role=dm[2].toLowerCase();
            const companion=dm[1]+(role==='pt'?'tr.dm':'pt.dm');
            if(!names.has(companion.toLowerCase())){
                if(await isMeshTable(file,role))
                    throw Error(`Selecciona juntos ${file.name} y ${companion} para abrir la malla Datamine.`);
                output.push(file);
                continue;
            }
        }
        const match=dm??/^(.+)\.(pt|tr)$/i.exec(file.name);
        if(!match){output.push(file);continue;}
        const key=match[1].toLowerCase(),ext=match[2].toLowerCase() as 'pt'|'tr';
        const group=groups.get(key)??{};
        if(group[ext])throw Error(`Archivo duplicado: ${file.name}.`);
        group[ext]=file;
        groups.set(key,group);
    }
    for(const [name,{pt,tr}] of groups){
        if(!pt||!tr)throw Error(`Selecciona juntos ${name}.pt y ${name}.tr para abrir la malla Datamine.`);
        if((/\.dm$/i.test(pt.name)||pt.size+tr.size>32*1024**2)&&new Uint8Array(await pt.slice(0,256).arrayBuffer()).includes(0)){
            const header=new DataView(new ArrayBuffer(4));
            header.setUint32(0,pt.size,true);
            output.push(new File([header.buffer,pt,tr],name+'.dmwf'));
        }else output.push(await mesh(pt,tr));
    }
    return output;
}
