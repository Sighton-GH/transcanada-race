import {expect,it} from 'vitest';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {PORT_MANN_BARRIER_RUNS,portMannBarrierHeight} from '../src/world/port-mann-guardrails';
import {raceWorld,drawnTiles} from './support/ground-tiles';
import {westboundAt,westboundProfile} from '../src/world/westbound';
import {crossSection} from '../src/world/carriageway';
import {HOPE_ROUTE_ID} from '../src/world/highway-lanes';
import {linkPavementAt} from '../src/world/road-links';

it('retains only the positive directional, typed right-shoulder records at their projected source locations',async()=>{
 const src=JSON.parse(gunzipSync(readFileSync('assets/geodata/bc-mot-port-mann-guardrails-source.geojson.gz')).toString()) as {features:{properties:{CHRIS_GUARDRAIL_ID:string;CROSS_SECTION_POSITION:string;GUARDRAIL_TYPE:string};geometry:{coordinates:[number,number][]}}[]};
 expect(src.features).toHaveLength(19);
 const race=await raceWorld(),r=race.sections[0]!.world.route;
 for(const run of PORT_MANN_BARRIER_RUNS){
  const stations:number[]=[];
  for(const f of src.features.filter(f=>run.source.includes(f.properties.CHRIS_GUARDRAIL_ID))){
   expect(f.properties.CROSS_SECTION_POSITION).toBe('Shoulder - Right');
   expect(Number(f.properties.GUARDRAIL_TYPE.slice(0,3))/1000).toBe(run.height);
   for(const [lon,lat] of f.geometry.coordinates){
    const p=r.frame.toLocal({lat,lon,height:0}),q=r.project(p.x,p.z,lat>49.22?44000:48000,7000),w=westboundAt(r,q.chainage)!;
    expect(Math.abs(q.lateral)<Math.hypot(p.x-w.x,p.z-w.z)?1:-1).toBe(run.direction);stations.push(q.chainage);
   }
  }
  expect(stations.length).toBeGreaterThan(1);
  expect(Math.min(...stations)).toBeCloseTo(run.fromM,1);expect(Math.max(...stations)).toBeCloseTo(run.toM,1);
 }
 expect(portMannBarrierHeight(HOPE_ROUTE_ID,48500,1)).toBe(.81);
 expect(portMannBarrierHeight(HOPE_ROUTE_ID,47800,-1)).toBe(.69);
 expect(portMannBarrierHeight(HOPE_ROUTE_ID,48222,1)).toBeUndefined(); // source gap is not evidence
 expect(portMannBarrierHeight(HOPE_ROUTE_ID,48500,-1)).toBeUndefined();
 expect(portMannBarrierHeight('other',48500,1)).toBeUndefined();
},60000);

it('streams physical concrete outside shoulders and does not put barrier faces in mapped adjacent lanes',async()=>{
 const race0=await raceWorld(),sec=race0.sections[0]!,from=47650+sec.offsetM,to=48992+sec.offsetM,{race,tiles}=await drawnTiles([[from,to]]);
 const r=sec.world.route,tr=race.route.frame.transformTo(r.frame),hits:Record<string,number>={},conflicts:unknown[]=[];
 for(const tile of tiles)for(const surface of tile.surfaces.filter(s=>s.kind==='barrier'))for(let i=0;i<surface.positions.length;i+=3){
  const p=tr.point({x:surface.positions[i]!+tile.anchor.x,y:surface.positions[i+1]!+tile.anchor.y,z:surface.positions[i+2]!+tile.anchor.z}),q=r.project(p.x,p.z,48000,2300),w=westboundProfile(r.id,q.chainage,q.sample.width)!;
  if(q.chainage<47650||q.chainage>48992)continue;
  for(const direction of [1,-1] as const){
   const h=portMannBarrierHeight(r.id,q.chainage,direction);if(h===undefined)continue;
   const edge=direction===1?crossSection(q.sample.width).vergeRightM:w.vergeOuterM;
   if((p.y-q.sample.y)<.35||Math.abs(q.lateral-edge)>1.5)continue;
   const key=direction===1&&q.chainage>48392?'east810':direction===1?'east690':'west690';hits[key]=(hits[key]??0)+1;
   for(const hit of linkPavementAt(r,p.x,p.z,q.chainage,.025))if(hit.lane&&Math.abs(p.y-hit.y)<1.15)conflicts.push({s:q.chainage,direction,id:hit.plan.spec.id});
  }
 }
 console.log({hits,conflicts});expect(hits.east810??0).toBeGreaterThan(5);expect(hits.east690??0).toBeGreaterThan(5);expect(hits.west690??0).toBeGreaterThan(5);expect(conflicts).toEqual([]);
},180000);
