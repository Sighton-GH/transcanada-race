import {expect,it} from 'vitest';
import {raceWorld} from './support/ground-tiles';
import {carriagewayLayout,carriagewayWidthForLanes} from '../src/world/carriageway';
import {westboundProfile} from '../src/world/westbound';
import {sharedCollectorRowAt} from '../src/world/road-links';

it('G02/G03/G23 keeps three through lanes where mapped Port Mann collectors run separately',async()=>{
 const race=await raceWorld(),r=race.sections[0]!.world.route;
 // Pinned source OSM 85633591 and 1310964599 (eastbound), 287723319
 // (westbound north) and the known three-lane bridge through ways.
 // These points are clear of the actual merge transitions.
 for(const s of [43850,44000,44400,45100,46000,46700,47000,47700]){
  const p=r.sample(s),west=westboundProfile(r.id,s,p.width)!;
  expect(carriagewayLayout(p.width).lanes,`east ${s}`).toBe(3);
  expect(carriagewayLayout(west.width).lanes,`west ${s}`).toBe(s>=46700&&s<=47000?4:3);
 }
 expect(carriagewayLayout(r.sample(48500).width).lanes).toBe(4);
 for(const s of [45000,45600,46000])for(const side of [-1,1] as const){
  const row=sharedCollectorRowAt(r,s,side)!;
  expect(row.laneRight-row.laneLeft).toBeCloseTo(7.2,1);
 }
},60000);

import {LINK_LANE_M,linkPlans,innerEdge} from '../src/world/road-links';
import {SURVEY} from '../src/world/generated/lane-survey';
import {HOPE_ROUTE_ID} from '../src/world/highway-lanes';
it('keeps the connected Cape Horn and Port Mann through and auxiliary widths continuous at each source junction',async()=>{
 const race=await raceWorld(),route=race.sections[0]!.world.route;
 for(const [s,n] of [[40400,4],[40700,5],[41800,5],[42200,3],[42800,3],[43200,5],[43500,5],[43697,3],[47800,3],[48222,4],[48334,5],[48400,4]] as const){
  expect(carriagewayLayout(route.sample(s).width).lanes,`mapped through lane count at ${s}`).toBe(n);
 }
 const all=linkPlans(route,39800,49000).flatMap(g=>g.links),transfers=SURVEY[HOPE_ROUTE_ID]!.eastTransfers!,seen:string[]=[];
 for(const [from,to,before,after,connection,way] of transfers){
  expect(route.sample(from).width,`exact sampled start of way ${way}`).toBeCloseTo(carriagewayWidthForLanes(before),6);
  expect(route.sample(to).width,`exact sampled end of way ${way}`).toBeCloseTo(carriagewayWidthForLanes(after),6);
  if(connection==='through')continue;
  const link=all.find(l=>{const end=connection==='leaves'?l.spec.sourceLeaves:l.spec.sourceJoins;return end?.[0]===from&&end[1]===to;});
  expect(link,`source way ${way}`).toBeDefined();
  const l=link!,end=connection==='leaves'?l.leaves:l.joins;expect(end,`built ${l.spec.id}`).toBeDefined();
  const tolerance=.02; // keep every mapped transfer endpoint, including median
  expect(Math.abs(end!.taperM-(connection==='leaves'?from:to))).toBeLessThan(tolerance);
  expect(Math.abs(end!.parallelM-(connection==='leaves'?to:from))).toBeLessThan(tolerance);
  const rows=l.rows.filter(q=>q.beside&&q.s>from+1&&q.s<to-1);
  expect(rows.length,`real transfer rows ${l.spec.id}`).toBeGreaterThanOrEqual(3);
  for(const row of rows){
   // A lane is transferred from one surface to the other, never doubled or
   // dropped. The road's lane-width convention is the fixed 1.8 m allowance.
   const sum=route.sample(row.s).width-1.8+row.laneRight-row.laneLeft;
   expect(Math.abs(sum-Math.max(before,after)*LINK_LANE_M),`${l.spec.id} at ${row.s}`).toBeLessThan(.12);
   if(l.spec.median){
    // The physical outer ramp edge must not consume the protected separator or
    // approach the opposing carriageway. The inside margin uses existing paved
    // shoulder, exactly as the grade/collision surface does.
    const east=innerEdge(route,row.s,1),west=innerEdge(route,row.s,-1);
    const reserve=(east.paved-west.paved)/2-.7+Math.abs(east.paved-east.line);
    expect(-row.left,`median reserve ${l.spec.id} at ${row.s}`).toBeLessThanOrEqual(Math.max(Math.abs(east.paved-east.line),reserve)+1e-6);
   }
  }
  seen.push(l.spec.id+':'+connection);
 }
 expect(seen.sort()).toEqual(['r157:joins','r310:joins','r310:leaves','r323:leaves','r328:joins','r330:leaves'].sort());
},90000);
