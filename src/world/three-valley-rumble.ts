/** Positive BC MOT centreline inventory evidence, not an inference about
 * unlisted highway. See DATA-PROVENANCE.md for source and projection. */
import { roadLinkGroups } from './road-links';
import type { WorldRoute } from './route';
const ID='hwy1-salmon-arm-revelstoke-dev-v1';
export const THREE_VALLEY_RUMBLE_RUNS=[
 {from:70428.576,to:72578.368,id:'3348781'},
 {from:72584.381,to:73689.971,id:'3348782'},
 {from:73854.446,to:75843.990,id:'3348783'},
 {from:76681.108,to:77584.847,id:'3348784'},
 {from:77593.816,to:78171.559,id:'3348785'},
] as const;
export type RumbleSpan=readonly [number,number];
/** Open intervals cut from source-positive spans; an exact end belongs to
 * both adjoining ribbons, not a second overlapping segment. */
export function cutRumbleSpans(spans:readonly RumbleSpan[],gaps:readonly RumbleSpan[]):RumbleSpan[]{
 let result=[...spans];
 for(const [a,b] of gaps)result=result.flatMap(([from,to])=>b<=from||a>=to?[[from,to]]:[...(a>from?[[from,a] as const]:[]),...(b<to?[[b,to] as const]:[])]);
 return result;
}
/** The model's actual bridges, carriageway transitions and mapped level
 * accesses take precedence over inventory line segments, in local chainage. */
export function threeValleyRumbleSpans(route:WorldRoute):RumbleSpan[]{
 const section=route.sections.find(s=>s.route.id===ID);
 const local=section?.route??route;
 if(local.id!==ID||!local.undivided)return [];
 const from=THREE_VALLEY_RUMBLE_RUNS[0].from,to=THREE_VALLEY_RUMBLE_RUNS.at(-1)!.to;
 const gaps:RumbleSpan[]=[...(local.data.dividedSpans??[])];
 // Source route knots define stretches until the next knot, including
 // the exact deck endpoints; exclude the BC 5 m approach allowance.
 const points=local.data.points;
 for(let i=1;i<points.length;i++){
  const a=points[i-1]!,b=points[i]!;
  if(b.chainage<from-5||a.chainage>to+5)continue;
  if(a.structure==='bridge'||a.structure==='tunnel')gaps.push([a.chainage-5,b.chainage+5]);
 }
 for(const [a,b] of local.addedBridges)gaps.push([a-5,b+5]);
 for(const group of roadLinkGroups(local)){
  if(group.toM<from-60||group.fromM>to+60)continue;
  for(const link of group.links){
   if(link.kind!=='road'&&link.kind!=='ramp')continue;
   for(const end of ['start','end'] as const){
    if(link.meets!==end&&(end==='start'?!link.leaves:!link.joins))continue;
    const p=end==='start'?link.points[0]:link.points.at(-1);
    if(!p)continue;
    const [lat,lon,height]=p,q=local.frame.toLocal({lat,lon,height});
    const s=local.project(q.x,q.z,(group.fromM+group.toM)/2,(group.toM-group.fromM)/2+100).chainage;
    gaps.push([s-60,s+60]);
   }
  }
 }
 const offset=section?.offsetM??0;
 const start=section?.startM??0,end=section?.endM??route.length;
 return cutRumbleSpans(THREE_VALLEY_RUMBLE_RUNS.map(r=>[r.from,r.to]),gaps)
  .map(([a,b])=>[Math.max(start,a+offset),Math.min(end,b+offset)] as const).filter(([a,b])=>b>a);
}
