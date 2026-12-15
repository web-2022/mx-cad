import {datamineBasis,identity,transform,type Blocks,type Column} from './block-data.ts';
/** Legacy DM pages: 508 usable words, four reserved. No DMX/compression guessing. */
export function datamineHeader(buffer:ArrayBuffer,fileSize=buffer.byteLength,probe=false){const v=new DataView(buffer);if(buffer.byteLength<2048)throw Error('Archivo DM incompleto.');let word=0,little=true;for(const le of [true,false]){if(v.getFloat64(192,le)===456789){word=8;little=le;break;}if(v.getFloat32(96,le)===987654){word=4;little=le;break;}}if(!word)throw Error('No se reconoce la firma DM 32/64 bits. DMX y variantes antiguas sin firma no están soportados.');const page=word*512,num=(o:number)=>word===8?v.getFloat64(o,little):v.getFloat32(o,little),text=(o:number,n:number)=>{let s='';for(let w=0;w<n;w++)for(let j=0;j<4;j++)s+=String.fromCharCode(v.getUint8(o+w*word+j));return s.replace(/\0/g,'').trimEnd();};const fieldCount=num(25*word),pages=num(26*word),last=num(27*word);if(!Number.isInteger(fieldCount)||fieldCount<1||fieldCount>10000||!Number.isInteger(pages)||pages<2||pages*page!==fileSize||!Number.isInteger(last)||last<0)throw Error('Cabecera DM inválida o tamaño de páginas incoherente.');
 const first=Math.floor((508-28)/7),extra=Math.floor(508/7),headerPages=1+Math.ceil(Math.max(0,fieldCount-first)/extra);if(headerPages>=pages)throw Error('DM sin páginas de registros.');
 if(probe)return {word,little,page,pages,headerPages,defs:[],count:0,width:0,perPage:0};
 if(buffer.byteLength<headerPages*page)throw Error('Cabecera DM incompleta.');
 const defs:{name:string;numeric:boolean;position:number;fallback:number|string;unit:string;words:number}[]=[];const names=new Set<string>();let width=0;
 for(let i=0;i<fieldCount;i++){const off=i<first?(28+i*7)*word:(1+Math.floor((i-first)/extra))*page+((i-first)%extra)*7*word;const name=text(off,2),type=text(off+2*word,1).trim(),position=num(off+3*word),part=num(off+4*word);
  if(!name||!['N','A'].includes(type)||!Number.isInteger(position)||position<0||position>508)
   throw Error(`Descriptor DM no compatible (${name||i}).`);
  width=Math.max(width,position);
  // Explicit character fields store four characters per word, even in 64-bit DM.
  if(part!==1){
   const previous=defs.at(-1);
   if(type!=='A'||!previous||previous.numeric||previous.name!==name||!previous.position||
      part!==previous.words+1||position!==previous.position+previous.words)
    throw Error(`Descriptor DM no compatible (${name}): continuación de texto inválida.`);
   previous.words++;
   continue;
  }
  if(names.has(name))throw Error(`Descriptor DM no compatible (${name}): nombre duplicado.`);
  names.add(name);
  defs.push({name,numeric:type==='N',position,words:1,fallback:type==='N'?num(off+6*word):text(off+6*word,1),unit:text(off+5*word,1).trim()});
 }
 if(width<1)throw Error('Modelo sin registros explícitos.');const perPage=Math.floor(508/width);if(last>perPage)throw Error('Cantidad de registros finales inválida.');const count=(pages-headerPages-1)*perPage+last;if(count<1||!Number.isSafeInteger(count))throw Error('Modelo vacío.');
 return {word,little,page,pages,headerPages,defs,count,width,perPage};
}
export function readDatamine(buffer:ArrayBuffer,geometryOnly=false,attributes:ReadonlySet<string>=new Set()):Blocks{
 const start=performance.now(),v=new DataView(buffer),{word,little,page,headerPages,defs:fields,count,width,perPage}=datamineHeader(buffer);
 const defs=geometryOnly?fields.filter(field=>attributes.has(field.name)||/^([XYZ](C|INC|0|MORIG)|ANGLE[123]|ROTAXIS[123])$/i.test(field.name)):fields;
 const num=(offset:number)=>word===8?v.getFloat64(offset,little):v.getFloat32(offset,little);
 const text=(offset:number,words:number)=>{let result='';for(let i=0;i<words;i++)for(let j=0;j<4;j++)result+=String.fromCharCode(v.getUint8(offset+i*word+j));return result.replace(/\0/g,'').trimEnd();};
 const absent=(n:number)=>Math.abs(n+1e30)<=1e30*2e-7||!Number.isFinite(n)?NaN:n;const columns:Column[]=defs.map(d=>({name:d.name,numeric:d.numeric&&!/^(IJK|ZONE|DOMAIN|DOMINIO|LITHO|LITO|LITHOLOGY|CLASS|CLASE|CATE|CATVP|CATE_S)$/i.test(d.name),unit:d.unit,implicit:d.position===0?(typeof d.fallback==='number'?absent(d.fallback):d.fallback):undefined,data:d.position===0?new Float64Array(0):d.numeric?new Float64Array(count):new Array<string>(count)}));
 for(let i=0;i<count;i++){const off=(headerPages+Math.floor(i/perPage))*page+(i%perPage)*width*word;for(let j=0;j<defs.length;j++){const d=defs[j];if(!d.position)continue;const p=off+(d.position-1)*word;if(d.numeric)(columns[j].data as Float64Array)[i]=absent(num(p));else(columns[j].data as string[])[i]=text(p,d.words);}}
 const col=(name:string)=>columns.find(c=>c.name.toUpperCase()===name),at=(name:string,i=0)=>{const c=col(name);if(!c||!c.numeric)throw Error('Falta campo numérico '+name);const n=c.implicit??c.data[i];if(typeof n!=='number'||!Number.isFinite(n))throw Error(`Campo ${name} inválido en registro ${i+1}.`);return n;};
 for(const n of ['XC','YC','ZC','XINC','YINC','ZINC'])at(n);const rotNames=['X0','Y0','Z0','ANGLE1','ANGLE2','ANGLE3','ROTAXIS1','ROTAXIS2','ROTAXIS3'];const rotated=rotNames.some(n=>!!col(n));if(rotated&&rotNames.some(n=>!col(n)))throw Error('Transformación Datamine incompleta.');if(rotated)for(const n of [...rotNames,'XMORIG','YMORIG','ZMORIG']){const c=col(n);if(!c||c.implicit===undefined)throw Error('Solo se admite una transformación común en campos implícitos: '+n);}
 const basis=rotated?datamineBasis([at('ANGLE1'),at('ANGLE2'),at('ANGLE3')],[at('ROTAXIS1'),at('ROTAXIS2'),at('ROTAXIS3')]):[...identity],pivot=rotated?[at('X0'),at('Y0'),at('Z0')]:[0,0,0],localOrigin=rotated?[at('XMORIG'),at('YMORIG'),at('ZMORIG')]:[0,0,0];
 const positions=new Float64Array(count*3),sizes=new Float64Array(count*3),min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity];for(let i=0;i<count;i++){const p=transform([at('XC',i)-localOrigin[0],at('YC',i)-localOrigin[1],at('ZC',i)-localOrigin[2]],basis);for(let a=0;a<3;a++){const d=at(['XINC','YINC','ZINC'][a],i),x=p[a]+pivot[a];if(d<=0)throw Error(`Dimensión no positiva en registro ${i+1}.`);positions[i*3+a]=x;sizes[i*3+a]=d;min[a]=Math.min(min[a],x);max[a]=Math.max(max[a],x);}}
 return{format:`Datamine DM ${word*8} bits`,count,columns,positions,sizes,basis,origin:min.map((n,a)=>n+(max[a]-n)/2),units:'unidades del modelo (sin CRS inferido)',warnings:['DM nativo heredado; DMX no soportado.','Se conserva IJK como atributo de celda padre; no se utiliza como identificador único de subbloque.','No se ha verificado la ausencia de solapes. No se suman volúmenes ni se infieren toneladas.','Transformación CDTRAN local → mundo aplicada; pendiente comparación visual con Datamine/Deswik.'],timings:{readMs:performance.now()-start}};
}
