import { writeFileSync } from 'node:fs';
import { inventory, routes } from './east-structures.mjs';
import { routeProjector } from './corridor-sections.mjs';

// ENR July 2023, https://www.enr.com/articles/56764-cliffhanger-451m-upgrade-for-treacherous-stretch-of-highway-1-in-british-columbia
// Bridge lengths, span ranges, fence total, wall totals and count are published.
// Individual viaduct lengths, cut centres and dimensions, wall sites and heights are modelled.
// A BMIS line may only cover part of a deck. Centre on both directions together.
const lengths = {
  SHEEP:108, BIGHORN:160, FRENCHMANS:134, BLACKWALL:110,
  'BIGHORN VIADUCT':138, 'LYNX VIADUCT':437, 'FRENCHMANS VIADUCT':184,
  'ELK VIADUCT':138, 'WOLF VIADUCT':322, 'GRIZZLY VIADUCT':184,
  'HEDGEHOG VIADUCT':115, 'MARMOT VIADUCT':161, 'CARIBOU VIADUCT':276,
};
// Parsons' overview captions put cuts 1–3 before Bighorn, after Lynx and after Frenchman's.
// https://www.parsons.com/project/kicking-horse-canyon-phase-four-british-columbia-canada/
// Model the fourth in the eastern cut. Centre points on the OSM eastbound route.
const cuts = [[51.298862,-116.909024,300,34,10],[51.301656,-116.898896,300,60,18],
  [51.303254,-116.894061,300,48,14],[51.30412,-116.87072,300,27,8]];

// Assumed downhill fill sites between structures, keyed to the preceding named deck.
// No measured individual wall endpoints. Never extend a fill wall onto a deck.
const fills = [
  ['BIGHORN VIADUCT',51.299798,-116.906948,95,5,'concrete'],
  ['LYNX VIADUCT',51.301656,-116.898896,205,7,'MSE'],
  ['FRENCHMANS',51.303254,-116.894061,65,4,'MSE'],
  ['ELK VIADUCT',51.304899,-116.886898,310,8,'MSE'],
  ['GRIZZLY VIADUCT',51.306036,-116.87622,55,5,'MSE'],
  ['MARMOT VIADUCT',51.302383,-116.868962,220,6,'MSE'],
  ['MARMOT VIADUCT',51.300193,-116.866012,178,8,'MSE'],
  ['MARMOT VIADUCT',51.298503,-116.862834,170,5,'MSE'],
];
export function phaseFour(route) {
  const project = routeProjector(route,200);
  const centre = (lat,lon) => Math.round(project({lat,lon}).chainage);
  const features = inventory().features;
  const decks = Object.entries(lengths).map(([name,length]) => {
    const lines = features.filter(f => f.properties.BMIS_STRUCTURE_NAME?.replace(/ (WEST|EAST)$/,'') === name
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
  const walls = fills.map(([preceding,lat,lon,length,height,kind],i)=>{
    const k = decks.findIndex(d => d.name === preceding);
    const lo = decks[k].to + 2, hi = decks[k+1].from - 2;
    const from = Math.max(lo,Math.min(hi-length,centre(lat,lon)-length/2));
    const to = from + length;
    if (to > hi) throw Error('Review shortened fill site after '+preceding);
    return { name:'Phase 4 '+kind+' wall '+(i || 1),lat,lon,from,to,height,kind };
  });
  for (let i=1;i<walls.length;i++) if (walls[i].from < walls[i-1].to) throw Error('Overlapping fill walls');
  return {decks,faces,walls};
}
export const output='src/world/generated/canyon-structures.ts';
export function compile(){
  const route=routes().at(-1);
  return `// scripts/canyon-structures.mjs • BC MOT_ROAD_STRUCTURE_SP (OGL-BC), © OpenStreetMap contributors ODbL 1.0, modelled extents
export const canyonRoute = '${route.id}';
export const canyon = ${JSON.stringify(phaseFour(route),null,2)};
`;
}
if(import.meta.url==='file://'+process.argv[1]) writeFileSync(output,compile());
