import {unzipSync} from 'fflate';
self.onmessage=async({data:file}:MessageEvent<File>)=>{
 try{
  const bytes=new Uint8Array(await file.arrayBuffer());
  const names=new Set<string>();
  let size=0;
  unzipSync(bytes,{filter:e=>{
   if(e.name.startsWith('__MACOSX/')||! /\.(?:pt|tr|dm|dmwf|dmx|dxf|dwg|msr%?|csv|tsv)$/i.test(e.name))return false;
   if(names.has(e.name))throw Error('Entrada ZIP duplicada — '+e.name);
   names.add(e.name);size+=e.originalSize;
   if(size>1500*1024**2||names.size>10000)throw Error('El ZIP supera la memoria de extracción. Abre sus archivos por separado.');
   return false;
  }});
  if(!names.size)throw Error('El ZIP no contiene modelos compatibles.');
  // Keep a single large binary pair compressed for recovery and the indexed reader.
  const pt=[...names].find(n=>/pt\.dm$/i.test(n));
  if(names.size===2&&pt&&[...names].some(n=>n.toLowerCase()===pt.toLowerCase().replace(/pt\.dm$/,'tr.dm'))){
   self.postMessage({files:[file]});return;
  }
  const contents=unzipSync(bytes,{filter:e=>names.has(e.name)});
  const files=[...names].map(name=>new File([contents[name] as BlobPart],name.replace(/[\\/]/g,' · ')));
  self.postMessage({files});
 }catch(error){self.postMessage({error:String(error)});}
};
