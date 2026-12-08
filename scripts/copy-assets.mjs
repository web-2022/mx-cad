import { cp, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
await mkdir(join(root, 'public/wasm'), { recursive: true });
await cp(join(root, 'node_modules/@flyfish-dev/cad-viewer/dist/wasm'), join(root, 'public/wasm'), { recursive: true });


await mkdir(join(root, 'public/ifc'), {recursive:true});
await cp(join(root, 'node_modules/web-ifc/web-ifc.wasm'), join(root, 'public/ifc/web-ifc.wasm'));

await mkdir(join(root,'public/licenses'),{recursive:true});
await cp(join(root,'node_modules/three/LICENSE'),join(root,'public/licenses/three.txt'));
await cp(join(root,'node_modules/web-ifc/LICENSE.md'),join(root,'public/licenses/web-ifc.txt'));

await cp(join(root,'node_modules/node-unrar-js/LICENSE.md'),join(root,'public/licenses/node-unrar-js.txt'));
await cp(join(root,'docs/licenses/unrar.txt'),join(root,'public/licenses/unrar.txt'));

await import('./table-reader-assets.mjs');

// Constrained local terrain triangulation and its MIT arithmetic dependencies.
for(const name of ['cdt2d','binary-search-bounds','robust-in-sphere','robust-orientation','robust-scale','robust-subtract','robust-sum','two-product','two-sum']){
 await cp(join(root,'node_modules',name,'LICENSE'),join(root,'public/licenses',name+'.txt'));
}
