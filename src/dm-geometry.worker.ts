import {readDmGeometry} from './datamine-sectors';
self.onmessage=async({data}:MessageEvent<{file:File;state?:unknown}>)=>{
 try{
  const model=await readDmGeometry(data.file,data.state);
  self.postMessage({model},{transfer:[model.positions.buffer,model.sizes.buffer,...(model.colors?[model.colors.buffer]:[])]});
 }catch(error){self.postMessage({error:String(error)});}
};
