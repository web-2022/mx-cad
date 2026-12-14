import {readMsr,msrDxf} from './msr';
self.onmessage=e=>{try{
 const result=readMsr(new Uint8Array(e.data.bytes)),min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity];
 const geometry=[...result.meshes,...result.curves,...(result.markers??[]).map(positions=>({positions}))];
 for(const mesh of geometry)for(let i=0;i<mesh.positions.length;i++){const a=i%3;min[a]=Math.min(min[a],mesh.positions[i]);max[a]=Math.max(max[a],mesh.positions[i]);}
 const triangles=result.meshes.reduce((n,m)=>n+m.indices.length/3,0),indexed=e.data.forceNative||triangles>100000;
 const report={markers:result.markers?.reduce((n,m)=>n+m.length/3,0),records:result.records,meshes:result.meshes.length,curves:result.curves.length,closedCurves:result.curves.filter(c=>c.closed).length,vertices:geometry.reduce((n,m)=>n+m.positions.length/3,0),triangles,origin:result.origin,bounds:{min,max},indexed,colors:result.meshes.map(m=>m.color??null),pointFragments:result.meshes.reduce((n,m)=>n+(m.pointFragments??1),0),faceFragments:result.meshes.reduce((n,m)=>n+(m.faceFragments??1),0),warnings:result.warnings};
 if(indexed){report.warnings.push('Vista indexada de malla completa, con consulta individual y exportación PNG. La exportación DXF de esta malla grande aún no está disponible.');const transfer=[...result.meshes,...result.curves].flatMap(m=>[m.positions.buffer,...('indices'in m?[m.indices.buffer]:[])]);self.postMessage({native:result,report},{transfer:[...transfer,...(result.markers??[]).map(p=>p.buffer)]});}
 else self.postMessage({dxf:msrDxf(result),report});
}catch(error){self.postMessage({error:error instanceof Error?error.message:String(error)});}};
