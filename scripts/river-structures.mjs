import { readFileSync,writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { config } from './route-input.mjs';
import { LocalFrame } from './hwy1/geo.mjs';
import { roads,routes,inventory } from './east-structures.mjs';
import { routeProjector } from './corridor-sections.mjs';

// Highway spans only. Use both carriageways, once. The location of an old
// crossing can be substantially offset from the current OSM line.
const crossings = [
  ['Jackass Mountain',[1476348744]],['Monte Creek',[121055189,121055191]],
  ['Clanwilliam',[122574742,122574743]],['Quartz Creek',[1230740028,1230740031]],
  ['Yoho',[52039157,154714220]],['Kicking Horse cantilever',[1364242352,1364242354]],
  ['Park',[154721986,154721987]],
  ['REVELSTOKE',[],'through'],['DONALD',[]],
  // The replacement steel girder bridge opened to two lanes in October 2026.
  // https://www2.gov.bc.ca/gov/content/transportation-projects/highway1-kamloops-alberta/rw-bruhn-bridge
  ['R.W. BRUHN',[30574904]],
  ['ALEXANDRA',[],'deck'],['SPENCES NEW',[],'deck'],['SAVONA',[]],
  ['DONALD O/H',[135466539,53025763]],
  // Keep unnamed OSM highway structures identified by way, including the
  // single short Banff crossing whose two directions have different way IDs.
  ['Highway 1 · 208347273',[208347273]],
  ['Highway 1 · 1469475565',[1469475565]],
  ['Highway 1/93 · 269994549',[269994549,269994556]],
  ['Highway 1 · 270272512',[270272512]],
  ['Highway 1 · 298365612',[298365612]],
  // Twin highway decks west of Lake Louise: NRN flags omit part of the mapped spans.
  ['Highway 1 · 1028559017',[1028559017,1028559015]],
];
export const output='src/world/generated/river-structures.ts';
// Paired bridges where the skew makes a common span inaccurate. Geometry,
// direction and all extents come from the pinned OSM ways, not edited stations.
// The 53026839/53026847 pair has a visible metal cap rail on each outside
// concrete parapet (field imagery review documented in DATA-PROVENANCE.md).
const directionalPairs = [{ids:[1028559017,1028559015],material:'steel'},{ids:[53026839,53026847],material:'concrete',outerCapRail:true},{ids:[269994566,269994543],material:'concrete'}];
function compileDirectional(ways,sections){
  const result={},mapped=JSON.parse(gunzipSync(readFileSync(config.mappedCells??'tools/surroundings/land-cells.json.gz')));
  for(const {ids,material,outerCapRail} of directionalPairs){
    const paths=ids.map(id=>{
      const w=ways.find(w=>w.id===id);
      if(w?.tags.bridge!=='yes'||!['yes','-1'].includes(w.tags.oneway)||!/(?:^| )1(?:;|$)/.test(w.tags.ref))throw Error('Not a directed Highway 1 bridge '+id);
      return w.tags.oneway==='-1'?[...w.points].reverse():w.points;
    });
    const matches=sections.map(route=>{const project=routeProjector(route,250);return {route,paths:paths.map(p=>p.map(([lat,lon])=>project({lat,lon})))};}).filter(c=>c.paths.every(p=>p.every(q=>q&&q.distance<100)));
    if(matches.length!==1)throw Error('Ambiguous directional bridge section '+ids);
    const {route,paths:projected}=matches[0];
    const spans=projected.map((p,i)=>{
      const sign=Math.sign(p.at(-1).chainage-p[0].chainage);
      if(Math.abs(p.at(-1).chainage-p[0].chainage)<8||p.some((q,i)=>i&&sign*(q.chainage-p[i-1].chainage)<-1))throw Error('Ambiguous bridge direction '+ids[i]);
      return {id:ids[i],direction:sign>0?'east':'west',from:Math.min(...p.map(q=>q.chainage)),to:Math.max(...p.map(q=>q.chainage))};
    });
    const east=spans.find(s=>s.direction==='east'),west=spans.find(s=>s.direction==='west');
    if(!east||!west||Math.max(east.from,west.from)>=Math.min(east.to,west.to))throw Error('Not overlapping opposing decks '+ids);
    // Suppress obsolete source bridge flags through the entire overlapping raw
    // run, without touching the original route package or any neighbouring run.
    let from=Math.min(east.from,west.from),to=Math.max(east.to,west.to);
    for(let i=0;i<route.points.length-1;i++){
      const a=route.points[i],b=route.points[i+1];
      if(a.structure!=='bridge'||a.chainage>=east.to||b.chainage<=east.from)continue;
      let first=i,last=i;
      while(first>0&&route.points[first-1].structure==='bridge')first--;
      while(last+1<route.points.length-1&&route.points[last+1].structure==='bridge')last++;
      from=Math.min(from,route.points[first].chainage);to=Math.max(to,route.points[last+1].chainage);i=last;
    }
    // Rail lines are from the pinned mapped land, not from rendered scenery.
    // Keep near-deck segments as coordinates so a skewed crossing protects
    // the full rail corridor under each deck, including its abutment.
    const frame=new LocalFrame(route.origin),local=paths.flatMap(p=>p.map(([lat,lon,h])=>frame.toLocal(lon,lat,h??route.origin.height)));
    const bounds=[Math.min(...local.map(p=>p[0]))-70,Math.min(...local.map(p=>p[2]))-70,Math.max(...local.map(p=>p[0]))+70,Math.max(...local.map(p=>p[2]))+70];
    const rail=[];
    for(const c of Object.values(mapped[route.id]??{})){
      if(c.i*4096>bounds[2]||(c.i+1)*4096<bounds[0]||c.j*4096>bounds[3]||(c.j+1)*4096<bounds[1])continue;
      for(const entry of c.rails){let x=c.i*4096,z=c.j*4096;const row=entry[2];for(let k=0;k<row.length;k+=2){
        const before=[x,z];x+=row[k]*.5;z+=row[k+1]*.5;if(!k)continue;
        if(Math.min(before[0],x)<=bounds[2]&&Math.max(before[0],x)>=bounds[0]&&Math.min(before[1],z)<=bounds[3]&&Math.max(before[1],z)>=bounds[1])rail.push([before[0],before[1],x,z]);
      }}
    }
    const round=x=>Math.round(x*100)/100;
    const span=s=>({way:s.id,from:round(s.from),to:round(s.to)});
    (result[route.id]??=[]).push({from:Math.floor(from*100)/100,to:Math.ceil(to*100)/100,east:span(east),west:span(west),material,...(outerCapRail?{outerCapRail:true}:{}),rail});
  }
  return result;
}
export function compile() {
  const ways=roads(), data=inventory(), result={};
  const sections=routes(),lines=sections.map(r=>({id:r.id,project:routeProjector(r,250)}));
  for(const [name,ids,kind='girder'] of crossings){
    const records=data.features.filter(f=>f.properties.BMIS_STRUCTURE_NAME===name && f.properties.CROSS_SECTION_POSITION==='All Lanes');
    const paths=ids.length?ids.map(id=>{
      const way=ways.find(w=>w.id===id);
      if(!way?.tags.bridge || way.tags.bridge==='no' || !/(?:^| )1(?:;|$)/.test(way.tags.ref)) throw Error('Missing Highway 1 bridge '+id);
      return way.points;
    }):records.map(f=>f.geometry.coordinates.map(([lon,lat])=>[lat,lon]));
    const ends=paths.flatMap(p=>[p[0],p.at(-1)]);
    const matches=lines.map(({id,project})=>({id,points:ends.map(([lat,lon])=>project({lat,lon}))}))
      .filter(m=>m.points.every(p=>p && p.distance<210))
      .sort((a,b)=>a.points[0].distance-b.points[0].distance);
    const {id,points}=matches[0], ss=points.map(p=>Math.round(p.chainage));
    const [lat,lon]=ends[0];
    let from=Math.min(...ss),to=Math.max(...ss),replaceRaw,concreteMedian;
    if(name==='Quartz Creek'){
      // BC project and construction survey: 185 m structure; the August
      // 2026 visual review confirms the two approach joints are about
      // 184.4 m apart. Keep OSM's road alignment, not its longer bridge tag.
      const route=sections.find(r=>r.id===id),project=routeProjector(route,250);
      const joints=[{lat:51.479830,lon:-117.360998},{lat:51.479750,lon:-117.358380}].map(j=>project(j));
      if(joints.some(p=>!p||p.distance>8)||Math.abs(joints[1].chainage-joints[0].chainage-185)>4)throw Error('Quartz Creek bridge joints off mapped alignment');
      let a=from,b=to;
      for(let i=0;i<route.points.length-1;i++){
        const p=route.points[i],q=route.points[i+1];
        if(p.structure!=='bridge'||p.chainage>=to||q.chainage<=from)continue;
        let first=i,last=i;while(first>0&&route.points[first-1].structure==='bridge')first--;
        while(last+1<route.points.length-1&&route.points[last+1].structure==='bridge')last++;
        a=Math.min(a,route.points[first].chainage);b=Math.max(b,route.points[last+1].chainage);i=last;
      }
      const mid=(joints[0].chainage+joints[1].chainage)/2;
      from=Math.round((mid-185/2)*100)/100;to=from+185;
      replaceRaw=[Math.floor(Math.min(a,from)*100)/100,Math.ceil(Math.max(b,to)*100)/100];
      // The provincial project includes a concrete median barrier on the
      // 4.4 km four-laning. Resolve its extent from the actual mapped
      // divided section containing the bridge, not a hand-entered station.
      concreteMedian=route.dividedSpans?.find(([a,b])=>a<=from&&b>=to);
      if(!concreteMedian||Math.abs(concreteMedian[1]-concreteMedian[0]-4400)>200)throw Error('Quartz Creek four-laning scope does not match project');
    }
    (result[id]??=[]).push({name,kind,lat,lon,from,to,
      source:ids.length?'OSM '+ids.join('/'):'BC '+records[0].properties.BMIS_STRUCTURE_NUMBER,...(replaceRaw?{replaceRaw}: {}),...(concreteMedian?{concreteMedian}:{})});
  }
  return `// scripts/river-structures.mjs • © OpenStreetMap contributors ODbL 1.0, BC MOT_ROAD_STRUCTURE_SP OGL-BC
export const rivers: Readonly<Record<string, readonly {name:string;kind:string;lat:number;lon:number;from:number;to:number;source:string;replaceRaw?:readonly [number,number];concreteMedian?:readonly [number,number]}[]>> = ${JSON.stringify(result,null,2)};
export const directionalBridges: Readonly<Record<string, readonly {from:number;to:number;east:{way:number;from:number;to:number};west:{way:number;from:number;to:number};material:'steel'|'concrete';outerCapRail?:true;rail:readonly (readonly [number,number,number,number])[]}[]>> = ${JSON.stringify(compileDirectional(ways,sections),null,2)};
`;
}
if(import.meta.url==='file://'+process.argv[1]) writeFileSync(output,compile());
