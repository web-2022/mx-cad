import {measureMesh} from './mesh-measure';
self.onmessage=e=>self.postMessage(measureMesh(e.data));
