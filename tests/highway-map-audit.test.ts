/**
 * G03. Independent of the offline builders, project the unmodified OSM
 * mainline onto the actual joined race world, including mirrored directions.
 * © OpenStreetMap contributors, ODbL 1.0. BC MOT_ROAD_STRUCTURE_SP, OGL-BC.
 */
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { expect, it } from 'vitest';
import { raceWorld } from './support/ground-tiles';
import { overpassPlans, coveredSpans } from '../src/world/highway-structures';
import { tunnelSpans } from '../src/world/tunnel-lining';
import { canyon, canyonRoute } from '../src/world/generated/canyon-structures';
import { rivers } from '../src/world/generated/river-structures';
import { passRoute, sheds } from '../src/world/generated/pass-structures';
import type { WorldRoute } from '../src/world/route';

interface Way { id: number; tags: Record<string, string>; points: [number, number, number][] }
interface Span { from: number; to: number }
interface Feature extends Span { label: string; type: 'bridge' | 'cover' | 'shed' }
const overlap = (a: Span,b: Span) => Math.min(a.to,b.to) - Math.max(a.from,b.from);
const mid = (a: Span) => (a.from+a.to)/2;
const read = (path:string) => JSON.parse(gunzipSync(readFileSync(path)).toString());
function project(route:WorldRoute, lat:number, lon:number, height?:number) {
  // A zero-height point high in the mountains can project tens of metres
  // along the tilted joined frame. Recover the local elevation first.
  if(height===undefined){
    const q=route.frame.toLocal({lat,lon,height:0});
    height=route.frame.toGlobal(route.project(q.x,q.z).sample).height;
  }
  const p=route.frame.toLocal({lat,lon,height});
  return route.project(p.x,p.z);
}

// OSM way IDs, never chainage. A changed map must prompt review of the exception.
const exceptions = new Map<number,string>();
function allow(ids:number[],reason:string) {
  for(const id of ids) exceptions.set(id,reason);
}
allow([583770676,583770677], 'Beyond the joined road end at Banff.');
allow([202486162], 'Terminal approach before the existing Horseshoe Bay deck, adjacent to a mapped crossing. Deck start unresolved.');
allow([686685979], 'Short tunnel on the parallel carriageway at Horseshoe Bay. No verified eastbound bore.');
allow([1436947779,1436947780,1436947781,1436947782], 'Nearly 4 continuous km tagged as a bridge at Tank Hill. BC identifies separate rail crossings and Nicomen, not a single highway deck.');
allow([656570042,1546104743,888263488,1469475603,1469475601,1469475599,1469475597,
  1469475595,1469475593,1469475591,1469475589,1469475587,1469475585,1469475583,1469475581],
  'Short spans under 15 m with no matching deck stations. Resolve exact endpoints before placing abutments a single station apart.');

// Existing road-package bridge runs without any matching bridge way. Keep the
// geographically pinned crossing until NRN or mapped-road support is resolved.
// Includes the North Shore and Second Narrows approach leads in audit-result.
// The mapped line left three of the package's runs behind: one was the frontage road's bridge in Salmon Arm.
const packageOnly: [number,number][] = [
  [49.371755, -123.273865],
  [49.332329, -123.101722],
  [49.289405, -123.028268],
  [49.227939, -122.823388],
  [49.246598, -121.679008],
  [49.296421, -121.655840],
  [49.310229, -121.635211],
  [50.797081, -121.123365],
  [50.646534, -119.929647],
  [50.867570, -119.381183],
  [50.848905, -119.342592],
  [50.840922, -119.327953],
  [51.435186, -116.387863],
  [51.436953, -116.374465],
  [51.193541, -115.760754],
  [51.183299, -115.601250],
];

function audit(ways: (Span & {id:number; type:Feature['type']})[], details:Feature[], base:Span[]) {
  const errors:string[]=[];
  const ordered=[...details].sort((a,b)=>a.from-b.from);
  for (const [i,d] of ordered.entries()) {
    if(!(d.from<d.to)) errors.push('Invalid span '+d.label);
    if(i && overlap(d,ordered[i-1]!)>0) errors.push('Doubled span '+d.label);
  }
  for(const w of ways) {
    if(exceptions.has(w.id)) continue;
    const candidates=details.filter(d=>d.type===w.type && overlap(w,d)>0);
    if(w.type!=='bridge'){
      // Banff has some short pre-existing twin boxes (the station interval
      // is shorter than OSM), and BC and OSM portal ends differ up to 27 m.
      const tolerance=w.type==='shed'?6:30;
      if(candidates.length!==1 || Math.abs(mid(candidates[0]!)-mid(w))>tolerance)
        errors.push('Missing, doubled or misplaced '+w.type+' for OSM '+w.id);
    } else {
      // Some OSM ways cross several separate decks in the canyon. Single
      // carriageway endpoints can differ too. Require substantial overlap.
      // These two approach tags just clip an existing deck at the end.
      const fraction=[103599895,48288625].includes(w.id) ? .05 : .25;
      if(![...base,...candidates].some(d=>overlap(w,d)>=(w.to-w.from)*fraction))
        errors.push('Missing or misplaced bridge for OSM '+w.id);
    }
  }
  return errors;
}

it('rejects missing, doubled and displaced spans even if the list length is preserved',()=>{
  const w={from:0,to:100,type:'bridge' as const,id:1};
  const d={...w,label:'fixture'};
  expect(audit([w],[d],[])).toEqual([]);
  for(const bad of [[],[d,d],[{...d,from:90,to:190}]])expect(audit([w],bad,[])).not.toEqual([]);
});

it('checks Highway 1 in both directions against every mainline bridge, cover and avalanche way', async()=>{
  const {route,sections}=await raceWorld();
  const details:Feature[]=[], base:Span[]=[];
  for(const {world:{route:r},offsetM:o} of sections) {
    const add=(label:string,type:Feature['type'],from:number,to:number)=>details.push({label,type,from:o+from,to:o+to});
    // A standard deck with a custom girder treatment is a single crossing.
    // Only custom treatments may not overlap each other. The base comes from
    // the same sampled structure flags as corridorRow, including road links.
    let start:number|undefined;
    for(let i=0;i<=r.stationCount;i++){
      const s=i===r.stationCount?r.length:r.stationAt(i);
      if(i<r.stationCount && r.sample(s).structure==='bridge'){start??=s;continue;}
      if(start!==undefined){base.push({from:start+o,to:s+o});start=undefined;}
    }
    for(const d of rivers[r.id]??[]) add(d.name,'bridge',d.from,d.to);
    if(r.id===canyonRoute) for(const d of canyon.decks) add(d.name,'bridge',d.from,d.to);
    if(r.id===passRoute) for(const d of sheds) add(String(d.ids[0]),'shed',d.from,d.to);
    if(r.undivided) for(const [a,b] of tunnelSpans(r)) add('lining','cover',a,b);
    for(const [a,b] of coveredSpans(r)) add('twin','cover',a,b);
    for(const {spec:d} of overpassPlans(r)) {
      if(/wildlife/i.test(d.name)) add(d.name,'cover',d.alongFromM,d.alongToM);
      // BC 01578 is the skew railway overpass over both Langley ways.
      if(d.id==='mot-01578') add(d.id,'cover',d.alongFromM,d.alongToM);
    }
  }
  const source:Way[]=read('tools/road-links/highway-1-roads.json.gz').ways;
  const ways=source.filter(({tags:t})=>(t.bridge||t.tunnel) && /^(motorway|trunk|primary)$/.test(t.highway)
    && (t.ref??'').split(/[;,/]/).some(ref=>/^(TCH |BC |AB )?1$/.test(ref.trim())))
    .map(({id,tags,points})=>{
      const [from,to]=[points[0]!,points.at(-1)!].map(p=>{
        const q=project(route,...p);
        // Convert the two skewed deck crossings to the centreline's crossing
        // station. The two carriageways are about 50 m apart in the map.
        if(id===675082826 || id===658854050) {
          const railway=overpassPlans(sections[0]!.world.route).find(plan=>plan.spec.id==='mot-01578')!;
          return q.chainage-q.lateral*railway.cos/railway.sin;
        }
        return q.chainage;
      }).sort((a,b)=>a-b);
      // The short eastern gallery is tagged tunnel=yes on both ways.
      const type:Feature['type']=tags.tunnel==='avalanche_protector'||[296958324,296958333].includes(id)?'shed':tags.tunnel?'cover':'bridge';
      return {id,from,to,type};
    });
  expect(ways.length).toBeGreaterThanOrEqual(309);
  for(const [id,reason] of exceptions)expect(ways.some(w=>w.id===id),reason+' '+id).toBe(true);
  expect(audit(ways,details,base)).toEqual([]);
  // Opposite directions reach the oblique Langley railway bridge 50 m
  // apart. Require the actual rail overpass independently of the tunnel tags.
  expect(details.filter(d=>d.label==='mot-01578')).toHaveLength(1);
  // Each Phase 4 deck must cover its BC geographic anchor. OSM does not
  // split its long ways at every viaduct, or tag each of these gullies.
  const names=['SHEEP','BIGHORN','FRENCHMANS','BLACKWALL',
    ...['BIGHORN','LYNX','FRENCHMANS','ELK','WOLF','GRIZZLY','HEDGEHOG','MARMOT','CARIBOU'].map(n=>n+' VIADUCT')];
  const bc: {properties:{BMIS_STRUCTURE_NAME:string;BMIS_STRUCTURE_NUMBER:string};geometry:{coordinates:[number,number][]}}[]=
    read('assets/geodata/bc-mot-east-structures.geojson.gz').features;
  const verifiedSurvey:Span[]=[];
  for(const name of names){
    const expected=bc.filter(f=>f.properties.BMIS_STRUCTURE_NAME?.replace(/ (EAST|WEST)$/,'')===name)
      .flatMap(({geometry:{coordinates:c}})=>[c[0]!,c.at(-1)!])
      .map(([lon,lat])=>project(route,lat,lon).chainage);
    expect(expected.length,name).toBeGreaterThan(0);
    const centre=expected.reduce((a,b)=>a+b)/expected.length;
    const matches=details.filter(d=>d.label===name);
    expect(matches,name).toHaveLength(1);
    expect(matches[0]!.from,name).toBeLessThan(centre);
    expect(matches[0]!.to,name).toBeGreaterThan(centre);
    verifiedSurvey.push(matches[0]!);
  }
  // Authored route semantics now expose survey-backed spans in `base`,
  // including viaduct runs the OSM mainline does not individually tag.
  // Verify the numbered provincial records independently before allowing
  // those spans, rather than adding a chainage exception.
  for(const d of Object.values(rivers).flat()){
    if(!d.source.startsWith('BC '))continue;
    const records=bc.filter(f=>String(f.properties.BMIS_STRUCTURE_NUMBER)===d.source.slice(3));
    expect(records.length,d.source).toBeGreaterThan(0);
    const geographic=records.flatMap(f=>[f.geometry.coordinates[0]!,f.geometry.coordinates.at(-1)!]).map(([lon,lat])=>project(route,lat,lon).chainage);
    const centre=geographic.reduce((a,b)=>a+b)/geographic.length;
    const detail=details.find(f=>f.label===d.name);expect(detail,d.source).toBeDefined();
    expect(detail!.from-30,d.source).toBeLessThan(centre);expect(detail!.to+30,d.source).toBeGreaterThan(centre);
    verifiedSurvey.push(detail!);
  }
  const mapped=ways.filter(w=>w.type==='bridge');
  const unpaired=base.filter(d=>!mapped.some(w=>overlap(d,w)>0));
  // The highway also spans the footpaths and small roads that the map leads under it: each such deck needs its mapped way.
  const under=source.filter(({tags:t})=>t.tunnel || Number(t.layer)<0).map(w=>w.points.map(p=>project(route,...p)));
  const passesUnder=(d:Span)=>under.some(points=>points.some((q,i)=>{
    const p=points[i-1]; if(!p || Math.min(Math.abs(p.lateral),Math.abs(q.lateral))>60 || Math.sign(p.lateral)===Math.sign(q.lateral))return false;
    const at=p.chainage+(q.chainage-p.chainage)*p.lateral/(p.lateral-q.lateral); return at>=d.from && at<=d.to;
  }));
  const coveredBySurvey=(d:Span)=>{
    // Base rows are sampled at source stations, so allow one row at only
    // the two outer ends. Any unsupported gap between adjacent surveyed
    // decks still fails.
    let until=d.from+12;
    for(const f of [...verifiedSurvey].sort((a,b)=>a.from-b.from)){
      if(f.to<until)continue;
      if(f.from>until+.001)break;
      until=Math.max(until,f.to);
    }
    return until>=d.to-12&&verifiedSurvey.some(f=>overlap(d,f)>0);
  };
  for(const d of unpaired)expect(coveredBySurvey(d)||packageOnly.some(([lat,lon])=>Math.abs(project(route,lat,lon).chainage-mid(d))<12) || passesUnder(d),String(mid(d))).toBe(true);
  for(const [lat,lon] of packageOnly){
    const s=project(route,lat,lon).chainage;
    expect(base.some(d=>d.from<=s&&s<=d.to),lat+','+lon).toBe(true);
  }
  // Check the independently observed OSM way against its particular
  // detailed span, even when an older road-package deck also exists there.
  const reference:Record<string,number>={
    'Jackass Mountain':1476348744, ALEXANDRA:30689318, 'SPENCES NEW':42047722,
    'Highway 1 · 1469475565':1469475565, 'Highway 1 · 298365612':298365612,
    'Monte Creek':121055191, Clanwilliam:122574742, REVELSTOKE:164835081,
    'R.W. BRUHN':30574904, 'Quartz Creek':1230740028, DONALD:53025856, 'DONALD O/H':135466539,
    'Highway 1 · 208347273':208347273,'Highway 1 · 270272512':270272512,
    Yoho:154714220, 'Kicking Horse cantilever':1364242352, Park:154721986,
    'Highway 1/93 · 269994549':269994549, SAVONA:42432149,
    'Highway 1 · 1028559017':1028559017,
  };
  for(const [name,id] of Object.entries(reference)){
    const matches=details.filter(d=>d.label===name);
    expect(matches,name).toHaveLength(1);
    const source=mapped.find(w=>w.id===id)!;
    expect(Math.abs(mid(matches[0]!)-mid(source)),name).toBeLessThan(16);
    expect(overlap(matches[0]!,source),name).toBeGreaterThan((source.to-source.from)*.8);
  }
  expect(details.filter(d=>d.type==='bridge')).toHaveLength(names.length+Object.keys(reference).length);
},120000);
