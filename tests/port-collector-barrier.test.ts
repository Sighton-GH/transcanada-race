import {expect,it} from 'vitest';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {drawnTiles,raceWorld} from './support/ground-tiles';
import {linkPlans,linkPoint,linkPavementAt} from '../src/world/road-links';
import {collectorBarrierPart,PORT_COLLECTOR_BARRIER as spec} from '../src/world/port-collector-barrier';
import {SurfaceSampler} from '../src/world/surface-sampler';

it('uses the positive non-highway-numbered collector source, clips its endpoint rows and leaves the merge lane clear',async()=>{
 const raw=JSON.parse(gunzipSync(readFileSync('assets/geodata/bc-mot-port-mann-collector-guardrails-source.geojson.gz')).toString()) as {features:{properties:{CHRIS_GUARDRAIL_ID:string;HIGHWAY_NUMBER:string|null;CHRIS_ANCHOR_SECTION_ID:number;CROSS_SECTION_POSITION:string;GUARDRAIL_TYPE:string};geometry:{coordinates:[number,number][]}}[]};
 expect(raw.features).toHaveLength(46);
 const f=raw.features.find(x=>x.properties.CHRIS_GUARDRAIL_ID===spec.source)!;
 expect(f.properties.HIGHWAY_NUMBER).toBeNull();expect(f.properties.CHRIS_ANCHOR_SECTION_ID).toBe(spec.anchor);
 expect(f.properties.CROSS_SECTION_POSITION).toBe('Shoulder - Right');expect(Number(f.properties.GUARDRAIL_TYPE.slice(0,3))/1000).toBe(spec.height);
 const race=await raceWorld(),route=race.sections[0]!.world.route,links=linkPlans(route,47500,49000).flatMap(g=>g.links),link=links.find(l=>l.spec.id===spec.link)!;
 const stations=f.geometry.coordinates.map(([lon,lat]:[number,number])=>{const p=route.frame.toLocal({lat,lon,height:0});return route.project(p.x,p.z,48000,2000).chainage;});
 expect(Math.min(...stations)).toBeCloseTo(spec.fromM,1);expect(Math.max(...stations)).toBeCloseTo(spec.toM,1);
 let count=0,start=Infinity,end=-Infinity;
 for(let i=1;i<link.rows.length;i++){
  const a=link.rows[i-1]!,b=link.rows[i]!,part=collectorBarrierPart(route.id,link,a,b,1);if(!part)continue;
  count++;start=Math.min(start,a.s+(b.s-a.s)*part[0]);end=Math.max(end,a.s+(b.s-a.s)*part[1]);
  expect(collectorBarrierPart(route.id,link,a,b,-1)).toBeUndefined();
  for(const r of [a,b]){expect(r.right-r.laneRight).toBeGreaterThan(2);const [x,y,z]=linkPoint(r,r.right+.225);expect(linkPavementAt(route,x,z,r.s,.1).filter(h=>h.plan!==link&&h.lane&&Math.abs(h.y-y)<1.5)).toEqual([]);}
 }
 expect(count).toBeGreaterThan(50);expect(start).toBeCloseTo(spec.fromM,6);expect(end).toBeCloseTo(spec.toM,6);
},60000);

it('streams concrete outside the Port collector including the former missing merge barrier, without faces above its usable lanes',async()=>{
 const world=await raceWorld(),sec=world.sections[0]!,route=sec.world.route,link=linkPlans(route,47500,49000).flatMap(g=>g.links).find(l=>l.spec.id===spec.link)!;
 const {race,tiles}=await drawnTiles([[47980+sec.offsetM,48300+sec.offsetM]]),toRace=route.frame.transformTo(race.route.frame);
 const samplers=tiles.map(t=>({at:t.anchor,sampler:new SurfaceSampler(t.surfaces.filter(s=>s.kind==='structure'||s.kind==='barrier'),8)}));
 const heights:number[]=[],missing:number[]=[],laneObstructions:unknown[]=[];
 for(const row of link.rows.filter(r=>r.s>spec.fromM+3&&r.s<spec.toM-3)){
  const height=(o:number)=>{const [x,y,z]=linkPoint(row,o),p=toRace.point({x,y,z});return Math.max(-Infinity,...samplers.map(({at,sampler})=>(sampler.sampleHeight(p.x-at.x,p.z-at.z,p.y-at.y+.4,p.y-at.y+1.4)??-Infinity)+at.y-p.y));};
  const h=height(row.right+.225);if(!Number.isFinite(h))missing.push(row.s);else heights.push(h);
  for(const o of [row.laneLeft+.2,(row.laneLeft+row.laneRight)/2,row.laneRight-.2])if(Number.isFinite(height(o)))laneObstructions.push({s:row.s,o});
 }
 console.log({found:heights.length,missing,min:Math.min(...heights),max:Math.max(...heights),laneObstructions});
 expect(missing).toEqual([]);expect(heights.length).toBeGreaterThan(50);expect(Math.min(...heights)).toBeGreaterThan(.6);expect(laneObstructions).toEqual([]);
},180000);
