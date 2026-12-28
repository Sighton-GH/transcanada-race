import {config,routeSpec} from './route-input.mjs';
import { writeFileSync } from 'node:fs';
import { routes, roads } from './east-structures.mjs';
import { routeProjector } from './corridor-sections.mjs';

export const output='src/world/generated/pass-structures.ts';
export function compile() {
  const rule=config.snowSheds,id=routeSpec.legs.find(l=>l.id===rule.leg)?.routeId;
  const pass=routes().find(r=>r.id===id);
  if(!pass)throw Error('Unknown snow shed leg '+rule.leg);
  const project=routeProjector(pass,200);
  // DriveBC's Jack McDonald west view (https://www.drivebc.ca/images/1161.jpg)
  // shows the columns on the viewer's left, i.e. right heading east. The
  // project's coarse Canadian MRDEM terrain also falls to the right across
  // both groups overall. Model the other seven galleries with that same
  // valley-facing side, as individual slopes are poorly resolved.
  const sheds=[];
  for(const way of roads()){
    // The paired short gallery between the eastern sheds is tagged simply tunnel=yes.
    if(way.tags.tunnel!=='avalanche_protector' && !rule.extraWays?.includes(way.id)) continue;
    const ends=[way.points[0],way.points.at(-1)].map(([lat,lon])=>project({lat,lon}));
    if(ends.some(h=>!h||h.distance>200))continue;
    const [from,to]=ends.map(h=>Math.round(h.chainage)).sort((a,b)=>a-b);
    const other=sheds.find(d=>d.from<to && from<d.to);
    if(other) {
      other.ids.push(way.id);
      other.from=Math.min(from,other.from);
      other.to=Math.max(to,other.to);
    } else sheds.push({from,to,ids:[way.id],open:rule.open??1});
  }
  return `// scripts/pass-structures.mjs • © OpenStreetMap contributors, ODbL 1.0. Open side modelled.
export const passRoute = '${pass.id}';
export const sheds = ${JSON.stringify(sheds.sort((a,b)=>a.from-b.from),null,2)};
`;
}
if(import.meta.url==='file://'+process.argv[1]) writeFileSync(output,compile());
