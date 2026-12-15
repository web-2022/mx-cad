import {dmStatistics} from './datamine-sectors';
self.onmessage=async({data})=>{
 try{
  const result=await dmStatistics(data.file,data.field,data.filter,percent=>self.postMessage({percent}));
  self.postMessage({result});
 }catch(error){self.postMessage({error:String(error)});}
};
