import { writeFileSync } from 'node:fs';
import { roads,routes,inventory } from './east-structures.mjs';
import { routeProjector } from './corridor-sections.mjs';

// Highway spans only. Use both carriageways, once. The location of an old
// crossing can be substantially offset from the current OSM line.
const crossings = [
  ['Jackass Mountain',[1476348744]],['Monte Creek',[121055189,121055191]],
  ['Clanwilliam',[122574742,122574743]],['Quartz Creek',[1230740028,1230740031]],
  ['Yoho',[52039157,154714220]],['Kicking Horse cantilever',[1364242352,1364242354]],
  ['Park',[154721986,154721987]],
  ['REVELSTOKE',[],'through'],['R.W. BRUHN',[],'through'],['DONALD',[]],
  ['ALEXANDRA',[],'deck'],['SPENCES NEW',[],'deck'],['SAVONA',[]],
];
export const output='src/world/generated/river-structures.ts';
export function compile() {
  const ways=roads(), data=inventory(), result={};
  const lines=routes().map(r=>({id:r.id,project:routeProjector(r,250)}));
  for(const [name,ids,kind='girder'] of crossings){
    const records=data.features.filter(f=>f.properties.BMIS_STRUCTURE_NAME===name && f.properties.CROSS_SECTION_POSITION==='All Lanes');
    const paths=ids.length?ids.map(id=>ways.find(w=>w.id===id).points):records.map(f=>f.geometry.coordinates.map(([lon,lat])=>[lat,lon]));
    const ends=paths.flatMap(p=>[p[0],p.at(-1)]);
    const matches=lines.map(({id,project})=>({id,points:ends.map(([lat,lon])=>project({lat,lon}))}))
      .filter(m=>m.points.every(p=>p && p.distance<210))
      .sort((a,b)=>a.points[0].distance-b.points[0].distance);
    const {id,points}=matches[0], ss=points.map(p=>Math.round(p.chainage));
    const [lat,lon]=ends[0];
    (result[id]??=[]).push({name,kind,lat,lon,from:Math.min(...ss),to:Math.max(...ss),
      source:ids.length?'OSM '+ids.join('/'):'BC '+records[0].properties.BMIS_STRUCTURE_NUMBER});
  }
  return `// scripts/river-structures.mjs • © OpenStreetMap contributors ODbL 1.0, BC MOT_ROAD_STRUCTURE_SP OGL-BC
export const rivers: Readonly<Record<string, readonly {name:string;kind:string;lat:number;lon:number;from:number;to:number;source:string}[]>> = ${JSON.stringify(result,null,2)};
`;
}
if(import.meta.url==='file://'+process.argv[1]) writeFileSync(output,compile());
