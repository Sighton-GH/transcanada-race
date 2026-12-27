import { writeFileSync } from 'node:fs';
import { inventory, routes } from './east-structures.mjs';
import { routeProjector } from './corridor-sections.mjs';

export const output='src/world/generated/canyon-tunnels.ts';
export function compile(){
  const route=routes()[0], project=routeProjector(route,200);
  const portals=[];
  for(const {properties:p,geometry:g} of inventory().features){
    if(p.BMIS_STRUCTURE_TYPE!=='TUNNEL'||p.FEATURE_LENGTH_M<100) continue;
    const ends=[g.coordinates[0],g.coordinates.at(-1)].map(([lon,lat])=>project({lat,lon}));
    if(ends.some(e=>!e||e.distance>90)) continue;
    // The lining, cover and portal frame all have to meet at the same shoulder row.
    const [from,to]=ends.map(e=>route.points.reduce((a,b)=>Math.abs(b.chainage-e.chainage)<Math.abs(a.chainage-e.chainage)?b:a).chainage).sort((a,b)=>a-b);
    portals.push({name:p.BMIS_STRUCTURE_NAME,from,to,length:p.FEATURE_LENGTH_M});
  }
  return `// scripts/canyon-tunnels.mjs • BC MOT_ROAD_STRUCTURE_SP, OGL-BC
export const fraserRoute = '${route.id}';
export const portals = ${JSON.stringify(portals.sort((a,b)=>a.from-b.from),null,2)};
`;
}
if(import.meta.url==='file://'+process.argv[1]) writeFileSync(output,compile());
