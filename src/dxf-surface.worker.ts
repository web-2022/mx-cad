import {readSurface} from './dxf-surface';
self.onmessage=async({data}:MessageEvent<File>)=>{
    try{
        const reader=/\.(zip|dmwf)$/i.test(data.name)?(await import('./datamine-indexed')).indexedSurface:readSurface;
        const surface=await reader(data,progress=>self.postMessage({progress}));
        const transfer=surface?.result.meshes.flatMap(m=>[m.positions.buffer,m.indices.buffer])??[];
        self.postMessage({surface},{transfer});
    }catch(error){self.postMessage({error:String(error)});}
};
