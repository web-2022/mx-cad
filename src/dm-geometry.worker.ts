import {readDmGeometry} from './datamine-sectors';
self.onmessage=async({data}:MessageEvent<File>)=>{
 try{
  const model=await readDmGeometry(data);
  self.postMessage({model},{transfer:[model.positions.buffer,model.sizes.buffer]});
 }catch(error){self.postMessage({error:String(error)});}
};
