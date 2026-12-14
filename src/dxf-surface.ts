import type {MsrMesh,MsrResult} from './msr';
import type {MsrReport} from './msr-import';

export type Surface = {result:MsrResult;report:MsrReport};

// Keep the original doubles until the renderer subtracts the local origin.
export async function readSurface(file:Blob, progress:(percent:number)=>void, chunk=2**20): Promise<Surface|undefined> {
    const meshes:MsrMesh[]=[];
    const min=[Infinity,Infinity,Infinity], max=[-Infinity,-Infinity,-Infinity];
    let positions=new Float64Array(9*32768), used=0, group='', faces=0, triangles=0;
    function flush(){
        if(!used)return;
        const indices=new Uint32Array(used/3);
        for(let i=0;i<indices.length;i++)indices[i]=i;
        meshes.push({name:group,positions:positions.slice(0,used),indices,pointRecord:0,faceRecord:0});
        used=0;
    }
    const xyz=new Float64Array(12);
    let section='',type='',layer='0',paper=false,variable='',units=0,ended=false,eof=false;
    function face(){
        if(paper)throw Error('La superficie contiene caras en espacio papel.');
        if(group!==layer||used+18>positions.length){flush();group=layer;}
        if(meshes.length>=2048)throw Error('Demasiados grupos de caras para la vista de superficies.');
        for(let i=0;i<9;i++)if(!Number.isFinite(xyz[i]))throw Error('Coordenadas incompletas en la cara '+(faces+1));
        function triangle(a:number,b:number,c:number){
            if(++triangles>4000000)throw Error('La superficie supera cuatro millones de triángulos.');
            for(const start of [a,b,c])for(let k=0;k<3;k++){
                const n=xyz[start+k];
                min[k]=Math.min(min[k],n);max[k]=Math.max(max[k],n);
                positions[used++]=n;
            }
        }
        triangle(0,3,6);
        if(!Number.isNaN(xyz[9])||!Number.isNaN(xyz[10])){
            if(!Number.isFinite(xyz[9]+xyz[10]+xyz[11]))throw Error('Cuarto vértice incompleto.');
            const same=(i:number)=>xyz[i]===xyz[9]&&xyz[i+1]===xyz[10]&&xyz[i+2]===xyz[11];
            if(!same(0)&&!same(6))triangle(0,6,9);
        }
        faces++;
    }
    let carry='',code:number|undefined;
    const decoder=new TextDecoder('windows-1252');
    for(let at=0;at<file.size;at+=chunk){
        const lines=(carry+decoder.decode(await file.slice(at,at+chunk).arrayBuffer())+(at+chunk>=file.size?'\n':'')).split('\n');
        carry=lines.pop()!;
        if(carry.length>1048576||at===0&&lines[0]?.startsWith('AutoCAD Binary'))return;
        for(const line of lines){
            const v=line.trim();
            if(code===undefined){if(v)code=Number(v);continue;}
            const g=code;code=undefined;
            if(g===0){
                if(section==='ENTITIES'&&type==='3DFACE')face();
                type=v.toUpperCase();
                if(type==='ENDSEC'){if(section==='ENTITIES')ended=true;section='';}
                if(type==='EOF')eof=true;
                if(section==='ENTITIES'){
                    if(type!=='3DFACE'&&type!=='VIEWPORT')return;
                    xyz.fill(NaN);xyz[2]=xyz[5]=xyz[8]=xyz[11]=0;layer='0';paper=false;
                }
            }else if(type==='SECTION'&&g===2){section=v.toUpperCase();type='';}
            else if(section==='HEADER'){
                if(g===9)variable=v;
                if(variable==='$INSUNITS'&&g===70)units=Number(v);
            }else if(section==='ENTITIES'&&type==='3DFACE'){
                if(g===8)layer=v;
                if(g===67)paper=Number(v)===1;
                if(g>=10&&g<=33&&g%10<=3){
                    if(!v||!Number.isFinite(Number(v)))throw Error('Coordenada DXF no válida.');
                    xyz[(g%10)*3+Math.floor(g/10)-1]=Number(v);
                }
            }
        }
        progress(Math.min(100,Math.floor((at+chunk)*100/file.size)));
    }
    if(!faces&&type!=='3DFACE')return;
    if(!ended||!eof)throw Error('El DXF de superficie está incompleto.');
    flush();
    const origin=min.map((n,i)=>(n+max[i])/2);
    return {result:{meshes,origin,records:faces,curves:[],warnings:[]},
        report:{dxf:true,units,indexed:true,meshes:meshes.length,vertices:triangles*3,triangles,
            records:faces,origin,bounds:{min,max},curves:0,closedCurves:0,warnings:[]}};
}
