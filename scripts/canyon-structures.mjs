import { writeFileSync } from 'node:fs';
import { inventory, routes } from './east-structures.mjs';
import { routeProjector } from './corridor-sections.mjs';

// Lengths supplied in the Phase 4 brief. Viaduct allocation and cut positions modelled.
// A BMIS line may only cover part of a deck. Centre on both directions together.
const lengths = {
  SHEEP:108, BIGHORN:160, FRENCHMANS:134, BLACKWALL:110,
  'BIGHORN VIADUCT':138, 'LYNX VIADUCT':437, 'FRENCHMANS VIADUCT':184,
  'ELK VIADUCT':138, 'WOLF VIADUCT':322, 'GRIZZLY VIADUCT':184,
  'HEDGEHOG VIADUCT':115, 'MARMOT VIADUCT':161, 'CARIBOU VIADUCT':276,
};
const cuts = [[51.30047,-116.90577,300,34,10],[51.30408,-116.89281,300,60,18],
  [51.30509,-116.88289,300,48,14],[51.30412,-116.87072,300,27,8]];
export function phaseFour(route) {
  const project = routeProjector(route,200);
  const centre = (lat,lon) => Math.round(project({lat,lon}).chainage);
  const decks = Object.entries(lengths).map(([name,length]) => {
    const lines = inventory().features.filter(f => f.properties.BMIS_STRUCTURE_NAME?.replace(/ (WEST|EAST)$/,'') === name
      && Math.abs(f.geometry.coordinates[0][0]+116.89)<.05);
    const ends = lines.flatMap(f => [f.geometry.coordinates[0], f.geometry.coordinates.at(-1)]);
    const average = i => ends.reduce((n,p)=>n+p[i],0)/ends.length;
    const lat = average(1), lon = average(0), mid = centre(lat,lon);
    return {name,lat,lon,from:mid-length/2,to:mid+length/2,span:name.includes('VIADUCT')?23:length/Math.ceil(length/65)};
  }).sort((a,b)=>a.from-b.from);
  // Keep full bridge lengths. Clip modelled approaches where the projected line shortens.
  for(let i=1;i<decks.length;i++) {
    const a=decks[i-1], b=decks[i];
    if(a.to>b.from) {
      const joint=a.span!==23?a.to:b.span!==23?b.from:(a.to+b.from)/2;
      a.to=b.from=joint;
    }
  }
  const faces=cuts.map(([lat,lon,length,height,ditch])=>{
    const mid=centre(lat,lon);
    return {lat,lon,from:mid-length/2,to:mid+length/2,height,ditch};
  });
  return {decks,faces};
}
export const output='src/world/generated/canyon-structures.ts';
export function compile(){
  const route=routes().at(-1);
  return `// scripts/canyon-structures.mjs • BC MOT_ROAD_STRUCTURE_SP (OGL-BC), modelled extents
export const canyonRoute = '${route.id}';
export const canyon = ${JSON.stringify(phaseFour(route),null,2)};
`;
}
if(import.meta.url==='file://'+process.argv[1]) writeFileSync(output,compile());
