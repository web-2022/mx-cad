import {terrain} from './terrain';
self.onmessage=e=>{try{self.postMessage({result:terrain(e.data.curves,e.data.maxEdge,e.data.unit)});}catch(error){self.postMessage({error:error instanceof Error?error.message:String(error)});}};
