/// <reference types="vite/client" />
import {createExtractorFromData} from 'node-unrar-js/esm/index.esm.js';
import wasmUrl from 'node-unrar-js/esm/js/unrar.wasm?url';

const maxBytes=1500*1024*1024;
const supported=/\.(?:mxproject|dwg|dxf|msr%?|ifc|glb|gltf|bin|pt|tr|dm|dmx|csv|txt|tsv|png|jpe?g|webp|bmp|shx|ttf|otf|ctb|stb)$/i;

self.onmessage=async ({data:{file:data,directory}}:MessageEvent<{file:File;directory?:FileSystemDirectoryHandle}>)=>{
 try{
  const response=await fetch(wasmUrl);
  if(!response.ok)throw Error('No se pudo iniciar el lector RAR.');
  const extractor=await createExtractorFromData({data:await data.arrayBuffer(),wasmBinary:await response.arrayBuffer()});
  const {arcHeader,fileHeaders}=extractor.getFileList();
  if(arcHeader.flags.volume)throw Error('Extrae primero el RAR dividido en volúmenes.');
  let total=0,count=0,regular=0;
  const names=new Set<string>();
  for(const header of fileHeaders){
   if(++count>10000)throw Error('El RAR contiene demasiadas entradas.');
   if(header.flags.directory)continue;
   regular++;
   if(!supported.test(header.name))continue;
   if(header.flags.encrypted)throw Error('Extrae primero los archivos protegidos con contraseña.');
   total+=header.unpSize;
   if(!Number.isSafeInteger(header.unpSize)||header.unpSize<0||total>maxBytes||header.unpSize>768*1024**2)throw Error('La extracción del RAR supera la memoria disponible para el lector. Abre los archivos descomprimidos.');
   if(names.has(header.name))throw Error('El RAR contiene entradas repetidas. Extrae los archivos antes de cargarlos.');
   names.add(header.name);
  }
  if(!regular)throw Error('El RAR está vacío. Solo contiene carpetas, sin archivos.');
  if(!names.size)throw Error('El RAR no contiene formatos compatibles con MX CAD.');
  const files:File[]=[];
  for(const {fileHeader,extraction} of extractor.extract({files:header=>names.has(header.name)}).files){
   if(!extraction||extraction.byteLength!==fileHeader.unpSize)throw Error('No se pudo extraer una de las entradas completas.');
   const name=fileHeader.name.split(/[\\/]/).at(-1)!;
   if(directory&&names.size>1&&extraction.byteLength>128*1024**2&&'createSyncAccessHandle' in FileSystemFileHandle.prototype){
    const handle=await directory.getFileHandle(crypto.randomUUID(),{create:true});
    const output=await (handle as any).createSyncAccessHandle();
    try{
     for(let at=0;at<extraction.byteLength;){
      const written=output.write(extraction.subarray(at,at+4*1024**2),{at});
      if(!written)throw Error('Espacio local insuficiente para extraer '+name);
      at+=written;
     }
    }finally{output.close();}
    const source=await handle.getFile();
    files.push(new File([source],name));
   }else files.push(new File([extraction as BlobPart],name));
  }
  if(files.length!==names.size)throw Error('No se extrajeron todos los archivos compatibles.');
  const basenames=new Set<string>();
  for(const file of files){
   const name=file.name.toLowerCase();
   if(basenames.has(name))throw Error('Hay archivos con el mismo nombre en carpetas distintas. Cárgalos por separado.');
   basenames.add(name);
  }
  self.postMessage({files});
 }catch(error){
  self.postMessage({error:error instanceof Error?error.message:'No se pudo leer el RAR.'});
 }
};
