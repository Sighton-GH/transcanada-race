/** Actual NRCan native 1m ground observations at this mapped, at-grade road.
 * Keep the highway junction's existing height constraints: this changes the
 * surveyed ground targets used by the link fitter, not the drawn pavement.
 */
import source from './generated/ir17-road-ground.json';
import type { WorldRoute } from './route';
import type { RoadLinkSpec } from './road-links';
export function ir17RoadGround(route:WorldRoute,spec:RoadLinkSpec,points:readonly {x:number;z:number;ground:number}[]):number[]|undefined {
  if(route.id!==source.routeId||spec.id!==source.linkId||spec.name!==source.linkName||spec.kind!=='road'||spec.meets!=='start'||spec.startsOn!=='c124'||spec.points.length!==4||points.length!==source.samples.length)return;
  const first=spec.points[0]!,last=spec.points.at(-1)!;
  if(Math.abs(first[0]-50.228347)>1e-6||Math.abs(first[1]+121.578431)>1e-6||Math.abs(last[0]-50.228495)>1e-6||Math.abs(last[1]+121.577255)>1e-6)return;
  const fitted=source.samples.map(([lat,lon,height])=>route.frame.toLocal({lat:lat!,lon:lon!,height:height!}));
  // Any new alignment or resampling invalidates these source observations.
  if(fitted.some((p,i)=>Math.hypot(p.x-points[i]!.x,p.z-points[i]!.z)>.16))return;
  return fitted.map(p=>p.y);
}
