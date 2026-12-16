import {largeDm} from './datamine-sectors.ts';
import type {ProjectEntry} from './project-data';

export const wireFile=(file:File)=>/\.(zip|dmwf|tr\.dxf)$/i.test(file.name);
export function datamineScene<E extends Pick<ProjectEntry,'file'>>(entries:E[]){
 if(entries.length<2||entries.some(e=>!/\.(zip|dmwf|dm|dmx|csv|tsv|txt|dwg|dxf|msr%?)$/i.test(e.file.name)))return;
 const large=entries.find(e=>largeDm(e.file));
 const blocks=entries.find(e=>/\.dm$/i.test(e.file.name)&&!largeDm(e.file))??large??entries.find(e=>/\.(dm|dmx|csv|tsv|txt)$/i.test(e.file.name));
 if(!blocks||(!large&&!entries.some(e=>wireFile(e.file))))return;
 return {blocks,others:entries.filter(e=>e!==blocks)};
}
