/** Conservative peak estimate includes source, CPU positions/normals, indices,
 * GPU buffers and driver staging. This is a budget, not a hardware guarantee. */
export function checkSurfaceBudget(vertices:number,faces:number,sourceBytes:number,budget=512*1024*1024){
 if(![vertices,faces,sourceBytes,budget].every(v=>Number.isSafeInteger(v)&&v>=0)||vertices>0xffffffff)throw Error('Dimensiones de superficie inválidas.');
 const estimated=sourceBytes+vertices*72+faces*48;
 if(estimated>budget)throw Error(`La superficie necesita aproximadamente ${Math.ceil(estimated/1048576)} MiB de memoria de trabajo; presupuesto ${Math.floor(budget/1048576)} MiB. No se omitió ni simplificó geometría.`);
 return estimated;
}
/** Read four-byte scalars across arbitrary fragment boundaries without a full
 * concatenation copy. DataViews also honor nonzero byte offsets. */
export class FragmentReader{
 private part=0;private at=0;private views:DataView[];private scratch=new DataView(new ArrayBuffer(4));
 constructor(parts:Uint8Array[]){this.views=parts.map(p=>new DataView(p.buffer,p.byteOffset,p.byteLength));}
 private next(float:boolean){
  while(this.part<this.views.length&&this.at===this.views[this.part].byteLength){this.part++;this.at=0;}
  const view=this.views[this.part];if(!view)throw Error('Fragmentos incompletos.');
  if(this.at+4<=view.byteLength){const value=float?view.getFloat32(this.at,true):view.getUint32(this.at,true);this.at+=4;return value;}
  for(let i=0;i<4;i++){while(this.part<this.views.length&&this.at===this.views[this.part].byteLength){this.part++;this.at=0;}if(!this.views[this.part])throw Error('Fragmentos incompletos.');this.scratch.setUint8(i,this.views[this.part].getUint8(this.at++));}
  return float?this.scratch.getFloat32(0,true):this.scratch.getUint32(0,true);
 }
 float32(){return this.next(true);}
 uint32(){return this.next(false);}
}
