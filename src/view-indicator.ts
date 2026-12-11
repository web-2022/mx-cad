export type Axes={x:{x:number;y:number};y:{x:number;y:number};z:{x:number;y:number}};
/** Label offsets affect only readability; the axis endpoints always retain the
 * camera projection, including axes seen end-on. SVG stays free of blur filters. */
export function drawAxes(svg:SVGSVGElement,axes:Axes){
 const ns='http://www.w3.org/2000/svg',labels:{name:string;x:number;y:number}[]=[];
 svg.replaceChildren();svg.setAttribute('role','img');
 const title=document.createElementNS(ns,'title');title.textContent='Orientación de los ejes X, Y y Z';svg.append(title);
 const element=(name:string,attributes:Record<string,string|number>)=>{const node=document.createElementNS(ns,name);for(const[k,v]of Object.entries(attributes))node.setAttribute(k,String(v));return node;};
 for(const name of ['x','y','z'] as const){
  const q=axes[name];if(!q||![q.x,q.y].every(Number.isFinite))continue;
  const x=48+q.x*29,y=51-q.y*29,color=`var(--axis-color-${name})`;
  const line=element('line',{x1:48,y1:51,x2:x,y2:y,stroke:color,'stroke-width':2,'stroke-linecap':'round','vector-effect':'non-scaling-stroke'});svg.append(line);
  // A ring means this axis is viewed almost end-on, rather than an invented direction.
  svg.append(element('circle',{cx:x,cy:y,r:Math.hypot(q.x,q.y)<.08?3:1.8,fill:Math.hypot(q.x,q.y)<.08?'var(--axis-halo)':color,stroke:color,'stroke-width':1.5}));
  const candidates=[[x+6,y-5],[x-17,y-5],[x+6,y+16],[x-17,y+16],[x-5,y-13],[x-5,y+24]];
  const overlap=(a:{x:number;y:number},b:{x:number;y:number})=>a.x<b.x+17&&a.x+17>b.x&&a.y-15<b.y+4&&a.y+4>b.y-15;
  const locations=candidates.map(([a,b])=>({x:Math.max(5,Math.min(82,a)),y:Math.max(17,Math.min(92,b))}));
  const p=locations.find(p=>!labels.some(label=>overlap(p,label)))??locations[0];labels.push({name,...p});
 }
 // Draw all text last so an overlapping axis cannot obscure another axis label.
 for(const label of labels){const text=element('text',{x:label.x,y:label.y,fill:`var(--axis-color-${label.name})`,'data-axis':label.name});text.textContent=label.name.toUpperCase();svg.append(text);}
}
export const topAxes:Axes={x:{x:1,y:0},y:{x:0,y:1},z:{x:0,y:0}};
