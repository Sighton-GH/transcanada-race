import { readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { inventory, routes } from './east-structures.mjs';
import { ROUTE, SOURCE } from './highway-structures.mjs';
import { routeProjector } from './corridor-sections.mjs';

export const output='src/world/generated/highway-walls.ts';
export function compile(){
  const result={},east=inventory(), west=JSON.parse(gunzipSync(readFileSync(SOURCE)));
  for (const [i,route] of [JSON.parse(readFileSync(ROUTE)),...routes()].entries()){
    const project=routeProjector(route,180), walls=[];
    for(const {properties:p,geometry:g} of (i?east:west).features){
      if(p.BMIS_STRUCTURE_TYPE!=='RWALL'||p.HIGHWAY_NUMBER!=='1') continue;
      const position=p.CROSS_SECTION_POSITION;
      if(!/^(Above|Below) (Left|Right|Both)$/.test(position)) continue;
      const ends=[g.coordinates[0],g.coordinates.at(-1)].map(([lon,lat])=>project({lat,lon}));
      if(ends.some(e=>!e||e.distance>85))continue;
      const [a,b]=ends, direction=b.chainage>a.chainage?1:-1;
      const [from,to]=[a,b].map(e=>Math.round(e.chainage)).sort((x,y)=>x-y);
      if(to-from<8||to-from<p.FEATURE_LENGTH_M*.65)continue;
      for(const side of position.endsWith('Both')?[-1,1]:[direction*(position.endsWith('Right')?1:-1)]) {
        walls.push({id:p.BMIS_STRUCTURE_NUMBER,name:p.BMIS_STRUCTURE_NAME,from,to,side,above:position.startsWith('Above')});
      }
    }
    result[route.id]=walls.sort((a,b)=>a.from-b.from);
  }
  return `// scripts/highway-walls.mjs • BC MOT_ROAD_STRUCTURE_SP (OGL-BC)
export const walls: Readonly<Record<string,readonly {id:string;name:string;from:number;to:number;side:number;above:boolean}[]>> = ${JSON.stringify(result,null,2)};
`;
}
if(import.meta.url==='file://'+process.argv[1]) writeFileSync(output,compile());
