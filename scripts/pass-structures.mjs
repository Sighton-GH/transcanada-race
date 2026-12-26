import { writeFileSync } from 'node:fs';
import { routes, roads } from './east-structures.mjs';
import { routeProjector } from './corridor-sections.mjs';

export const output='src/world/generated/pass-structures.ts';
export function compile() {
  const pass=routes().at(-2), project=routeProjector(pass,200);
  const sheds=[];
  for(const way of roads()){
    // The paired short gallery between the eastern sheds is tagged simply tunnel=yes.
    if(way.tags.tunnel!=='avalanche_protector' && ![296958324,296958333].includes(way.id)) continue;
    const [from,to]=[way.points[0],way.points.at(-1)].map(([lat,lon])=>Math.round(project({lat,lon}).chainage)).sort((a,b)=>a-b);
    const other=sheds.find(d=>d.from<to && from<d.to);
    if(other) {
      other.ids.push(way.id);
      other.from=Math.min(from,other.from);
      other.to=Math.max(to,other.to);
    } else sheds.push({from,to,ids:[way.id],open:way.points[0][1]<-117.6?-1:1});
  }
  return `// scripts/pass-structures.mjs • © OpenStreetMap contributors, ODbL 1.0. Open side modelled.
export const passRoute = '${pass.id}';
export const sheds = ${JSON.stringify(sheds.sort((a,b)=>a.from-b.from),null,2)};
`;
}
if(import.meta.url==='file://'+process.argv[1]) writeFileSync(output,compile());
