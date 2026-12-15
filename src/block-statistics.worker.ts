import {dmStatisticsTable} from './datamine-sectors';
self.onmessage=async({data})=>{
 try{
  const result=await dmStatisticsTable(data.file,data.filter,percent=>self.postMessage({percent}));
  self.postMessage({result});
 }catch(error){self.postMessage({error:String(error)});}
};
