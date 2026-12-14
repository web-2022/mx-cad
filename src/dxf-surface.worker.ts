import {readSurface} from './dxf-surface';
self.onmessage=async({data}:MessageEvent<File>)=>{
    try{
        const surface=await readSurface(data,progress=>self.postMessage({progress}));
        const transfer=surface?.result.meshes.flatMap(m=>[m.positions.buffer,m.indices.buffer])??[];
        self.postMessage({surface},{transfer});
    }catch(error){self.postMessage({error:String(error)});}
};
