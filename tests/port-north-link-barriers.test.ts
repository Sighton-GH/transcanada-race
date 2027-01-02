import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {gunzipSync} from 'node:zlib';
import {expect,it} from 'vitest';
import {PORT_NORTH_LINK_BARRIER_RECORDS,PORT_NORTH_LINK_BARRIER_RUNS,northLinkBarrierRuns} from '../src/world/port-north-link-barriers';
import {loadWorld} from '../src/world/load-world';
import {linkPlans,type LinkRow} from '../src/world/road-links';

interface SourceRecord {properties:{GUARDRAIL_ID:number;CHRIS_GUARDRAIL_ID:string;CHRIS_ANCHOR_SECTION_ID:number;CROSS_SECTION_POSITION:string;GUARDRAIL_TYPE:string;FEATURE_LENGTH_M:number;HIGHWAY_NUMBER:string|null};geometry:{type:'LineString';coordinates:readonly (readonly [number,number])[]}}
const source=()=>{
 const compressed=readFileSync('assets/geodata/bc-mot-port-mann-north-link-guardrails-source.geojson.gz');
 expect(createHash('sha256').update(compressed).digest('hex')).toBe('ac517bc01ab0f374d417f0d1d0c748064a65755ac0e4dd1f22fe46723a3b284f');
 const raw=gunzipSync(compressed);expect(createHash('sha256').update(raw).digest('hex')).toBe('9b30bcfb5bc63514168df5198654ba7ff86b7a6d063e99adc269e882a06455f2');
 return JSON.parse(raw.toString('utf8')) as {totalFeatures:number;features:SourceRecord[]};
};
it('retains only positive source inventory records, directions and actual interruptions',()=>{
 const inventory=source();expect(inventory.totalFeatures).toBe(115);expect(inventory.features).toHaveLength(115);expect(PORT_NORTH_LINK_BARRIER_RECORDS).toHaveLength(8);
 for(const r of PORT_NORTH_LINK_BARRIER_RECORDS){
  const f=inventory.features.find(f=>f.properties.GUARDRAIL_ID===r.id);expect(f,`${r.id}`).toBeDefined();const p=f!.properties;
  expect(p.CHRIS_GUARDRAIL_ID).toBe(r.source);expect(p.CHRIS_ANCHOR_SECTION_ID).toBe(r.anchor);expect(p.GUARDRAIL_TYPE).toBe('690mm NP New Style');expect(p.HIGHWAY_NUMBER).toBeNull();
  expect(p.CROSS_SECTION_POSITION).toBe(r.side===1?'Shoulder - Right':'Shoulder - Left');expect(p.FEATURE_LENGTH_M).toBeCloseTo(r.lengthM,3);
 }
 const runs=PORT_NORTH_LINK_BARRIER_RUNS;
 expect(runs).toHaveLength(5);expect(northLinkBarrierRuns([...PORT_NORTH_LINK_BARRIER_RECORDS].reverse())).toEqual(runs);
 const covers=(link:string,side:1|-1,s:number)=>runs.some(r=>r.link===link&&r.side===side&&s>=r.fromM&&s<=r.toM);
 expect(covers('r309',1,43697.28)).toBe(true);expect(covers('r310',1,43697.28)).toBe(false);expect(covers('r309',-1,43697.28)).toBe(false);
 expect(covers('r310',1,44090)).toBe(true);expect(covers('r310',1,44094)).toBe(false);expect(covers('r310',1,44098)).toBe(true);
 // The overlapping inventory records describe one physical barrier strip.
 expect(runs.filter(r=>r.link==='r310'&&r.side===1&&r.fromM<43950&&r.toM>43950)).toHaveLength(1);
});

type Point={x:number;z:number;u:number;s:number};
function nearest(p:{x:number;z:number},rows:readonly Point[],center:(q:Point)=>{x:number;z:number}){
 let result={d:Infinity,u:0,s:0,heading:0};
 for(let i=1;i<rows.length;i++){const a=rows[i-1]!,b=rows[i]!,q=center(a),r=center(b),dx=r.x-q.x,dz=r.z-q.z,t=Math.max(0,Math.min(1,((p.x-q.x)*dx+(p.z-q.z)*dz)/Math.max(.001,dx*dx+dz*dz))),d=Math.hypot(p.x-q.x-t*dx,p.z-q.z-t*dz);if(d<result.d)result={d,u:a.u+(b.u-a.u)*t,s:a.s+(b.s-a.s)*t,heading:Math.atan2(dx,dz)};}
 return result;
}
const laneCentre=(q:Point)=>{const r=q as LinkRow,o=(r.laneLeft+r.laneRight)/2;return{x:r.x+r.nx*o,z:r.z+r.nz*o};};
it('maps the authentic inventory to the directional r309 and r310 link geometry, not the adjacent highway',async()=>{
 const folder='assets/geodata/hope-drive/world',fetcher:typeof fetch=async input=>{const path=String(input);if(!/^\/world\/[a-zA-Z0-9_./-]+$/.test(path)||path.includes('..'))throw Error('Unexpected world URL');return new Response(Uint8Array.from(readFileSync(join(folder,path.slice('/world/'.length)))));};
 const {route}=await loadWorld(fetcher,'hope-preview'),links=linkPlans(route,43000,45000).flatMap(g=>g.links).filter(l=>l.spec.oneway&&l.spec.kind!=='path');
 const specs=links.map(l=>{let u=0;const rows=l.spec.points.map(([lat,lon],i)=>{const p=route.frame.toLocal({lat,lon,height:0});if(i){const [a,b]=l.spec.points[i-1]!,v=route.frame.toLocal({lat:a,lon:b,height:0});u+=Math.hypot(p.x-v.x,p.z-v.z);}return{...p,u,s:0};});return{l,rows};});
 const inventory=source();
 for(const r of PORT_NORTH_LINK_BARRIER_RECORDS){
  const f=inventory.features.find(f=>f.properties.GUARDRAIL_ID===r.id)!,l=links.find(l=>l.spec.id===r.link)!;expect(l.spec.oneway).toBe(true);
  const points=f.geometry.coordinates.map(([lon,lat])=>route.frame.toLocal({lat,lon,height:0}));
  const ranked=specs.map(({l,rows})=>({id:l.spec.id,distances:points.map(p=>nearest(p,rows,r=>r).d)})).map(v=>({...v,mean:v.distances.reduce((s,d)=>s+d,0)/v.distances.length})).sort((a,b)=>a.mean-b.mean);
  expect(ranked[0]!.id,`${r.id} nearest directed link source`).toBe(r.link);
  expect(ranked[0]!.mean).toBeLessThan(1.5);expect(Math.max(...ranked[0]!.distances)).toBeLessThan(3.0);
  // The source centreline fits the selected generated lane block within the
  // modelling allowance; the closest highway projection is not used for the
  // shoulder offset. The original source points are all retained.
  const projected=points.map(p=>nearest(p,l.rows,laneCentre)),a=projected[0]!,b=projected.at(-1)!;
  expect(Math.max(...projected.map(p=>p.d)),`${r.id} fitted lane centre`).toBeLessThan(4.2);
  expect(a.s).toBeCloseTo(r.fromM,1);expect(b.s).toBeCloseTo(r.toM,1);expect(a.u).toBeCloseTo(r.fromU,1);expect(b.u).toBeCloseTo(r.toU,1);
  expect(b.u).toBeGreaterThan(a.u);expect(b.s).toBeGreaterThan(a.s);
 }
 },90000);

import {drawnTiles,raceWorld} from './support/ground-tiles';
import {linkPoint,linkPavementAt} from '../src/world/road-links';
import {mappedLinkBarrierParts} from '../src/world/port-collector-barrier';
import {SurfaceSampler} from '../src/world/surface-sampler';
it('streams positive north connector shoulders without adding concrete to the traversable lane split',async()=>{
 const world=await raceWorld(),sec=world.sections[0]!,route=sec.world.route,links=linkPlans(route,43000,45000).flatMap(g=>g.links);
 const {race,tiles}=await drawnTiles([[43540+sec.offsetM,44345+sec.offsetM]]),toRace=route.frame.transformTo(race.route.frame);
 const samplers=tiles.map(t=>({at:t.anchor,sampler:new SurfaceSampler(t.surfaces.filter(s=>s.kind==='structure'||s.kind==='barrier'),8)}));
 const heights=(row:LinkRow,o:number)=>{const [x,y,z]=linkPoint(row,o),p=toRace.point({x,y,z});return Math.max(-Infinity,...samplers.map(({at,sampler})=>(sampler.sampleHeight(p.x-at.x,p.z-at.z,p.y-at.y+.4,p.y-at.y+1.4)??-Infinity)+at.y-p.y));};
 const missing:unknown[]=[],laneHits:unknown[]=[],covered:Record<string,number>={};
 for(const run of PORT_NORTH_LINK_BARRIER_RUNS.filter(run=>run.link==='r309')){const l=links.find(l=>l.spec.id===run.link)!;const key=run.link+':'+run.side;
  for(let i=1;i<l.rows.length-1;i++){const a=l.rows[i-1]!,r=l.rows[i]!,b=l.rows[i+1]!;
   if(r.s<=run.fromM+3||r.s>=run.toM-3)continue;
   if(!mappedLinkBarrierParts(route.id,l,a,r,run.side).length||!mappedLinkBarrierParts(route.id,l,r,b,run.side).length)continue;
   const edge=run.side>0?r.right:r.left,[x,y,z]=linkPoint(r,edge+run.side*.225);
   // Where an adjoining link continues at the same level, entry must remain open.
   if(linkPavementAt(route,x,z,r.s,.3).some(h=>h.plan!==l&&Math.abs(h.y-y)<1.5))continue;
   const h=heights(r,edge+run.side*.225);if(!Number.isFinite(h)||h<.6)missing.push({s:r.s,key,h});else covered[key]=(covered[key]??0)+1;
   for(const o of [r.laneLeft+.2,(r.laneLeft+r.laneRight)/2,r.laneRight-.2])if(Number.isFinite(heights(r,o)))laneHits.push({s:r.s,key,o});
  }
 }
 console.log({covered,missing,laneHits});expect(covered['r309:1']).toBeGreaterThan(45);expect(covered['r309:-1']).toBeGreaterThan(5);expect(missing).toEqual([]);expect(laneHits).toEqual([]);
 const held=links.find(l=>l.spec.id==='r310')!;for(let i=1;i<held.rows.length;i++)for(const side of [-1,1] as const){const a=held.rows[i-1]!,b=held.rows[i]!;if(a.s>=43766&&b.s<=44329)expect(mappedLinkBarrierParts(route.id,held,a,b,side)).toEqual([]);}
},180000);
