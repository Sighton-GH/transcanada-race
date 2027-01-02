import {cargoKind} from '../world/scene-loads';
import {trafficRoad} from './far-traffic';
import type {WorldRoute} from '../world/route';
import type {WorldGroundActor} from './world-actors';
import type {WeatherState} from '../race/types';
import {weatherGrip} from '../race/weather';
/**
 * Metres of road a driver can pick a reason to slow down from. Fog and spray take it; falling snow takes it too, and by
 * more than the haze it puts in the air: a rival's driver is down to 58 m in heavy snow (driverSight, src/ai/physical-agents.ts),
 * so a civilian that still planned on 226 m was driving to a picture nobody else had.
 */
export const SNOW_SIGHT_M=170;
export function usableSight(fog:number,wet:number,speed:number,delay:number,snow=0){
 return Math.max(12,350-275*fog-80*wet-SNOW_SIGHT_M*Math.min(1,Math.max(0,snow))-speed*delay);
}
interface View {route:WorldRoute; m:number; direction:number; clear:number; time:number}
/** What a driver could see of the road ahead at the last look: good for the next few metres, a twelfth of that distance at most. */
const views=new WeakMap<WorldGroundActor,View>();
export function scanRoad(route:WorldRoute,m:number,d:1|-1,limit:number){
 const road=trafficRoad(route,m,d);
 for(let r=35;r<limit;r+=35){
  const at=m+r*d;
  if(at<0||at>route.length)break;
  const next=trafficRoad(route,at,d);
  if(Math.cos(next.heading-road.heading)<.94||(road.grade-next.grade)*d>.053)return r;
 }
 return limit;
}
export function sightAt(a:WorldGroundActor,route:WorldRoute,limit:number,time:number){
 const m=a.progressM,d=a.direction;
 let view=views.get(a);
 if(view&&view.route===route&&view.direction===d){
  const distance=(m-view.m)*d;
  const refresh=Math.min(15,view.clear*.08);
  if(distance>=0&&distance<refresh&&time>=view.time&&time-view.time<.65)
    return Math.min(limit,view.clear-distance);
 }
 const clear=scanRoad(route,m,d,Math.min(350,limit+16));
 if(!view)views.set(a,view={route,m,direction:d,clear,time});
 else {view.route=route;view.m=m;view.direction=d;view.clear=clear;view.time=time}
 return Math.min(limit,clear);
}
export function restartLimit(time:number,release:number,speed:number,heavy:boolean){
 const since=time-release;
 if(since<0)return Math.max(0,speed);
 if(since>5)return Infinity;
 return Math.max(0,speed)+.55+since*(heavy?.65:1.3);
}
/** Where a vehicle stands across the road: the one that broke down half in a lane is not where it was heading. */
export function standsAt(b:WorldGroundActor,route:WorldRoute){
 const road=trafficRoad(route,b.progressM,b.direction),{x,z}=b.vehicle.position;
 return (x-road.x)*Math.cos(road.heading)-(z-road.z)*Math.sin(road.heading);
}
/**
 * How hard a driver plans to slow down, metres a second squared: the tyres' share of a dry road's braking, which is what the
 * car will actually give (weatherGrip, src/race/weather.ts). Snow used to be missing from this, so a civilian planned a
 * dry-road stop behind a wreck in a snowstorm and slid into it.
 */
export function queueDecel(heavy:boolean,w:Pick<WeatherState,'temperatureC'|'wetness'|'kind'|'intensity'>):number{
 const grip=weatherGrip(w as WeatherState),ice=w.temperatureC<0&&w.wetness>.2;
 return (heavy?3.1:5.4)*(ice?Math.min(grip,.32):grip);
}
export function queueLook(a:WorldGroundActor,all:WorldGroundActor[],route:WorldRoute,w:WeatherState,time:number){
 const v=Math.max(0,a.vehicle.speedMps),d=a.direction,m=a.progressM;
 const id=a.id.charCodeAt(a.id.length-1),delay=.36+(id%7)*.1+((Math.floor(time/3)+id)%17===0?1.25:0);
 const sight=sightAt(a,route,usableSight(w.fog,w.wetness,v,delay,w.kind==='snow'?w.intensity:0),time);
 a.sightM=sight;
 const heavy=a.vehicle.definitionId.startsWith('traffic-tr')||cargoKind(a.vehicle.definitionId)>=0;
 const previous=a.queue;
 let watching=false;
 a.queue=false;
 for(const b of all){
  if(b===a||b.vehicle.carriedBy||(!b.incident&&!b.queue))continue;
  if(b.incident?.clear||b.departS!==undefined)continue;
  const gap=d*(b.progressM-m);
  if(gap<=0||gap>sight)continue;
  if(b.direction!==d){if(gap<85&&b.incident)watching=true;continue}
  const inLane=Math.abs(a.laneOffsetM-(b.incident&&b.vehicle.speedMps<1?standsAt(b,route):b.laneOffsetM))<(b.incident?2.4:2.55);
  if(!inLane&&!b.incident)continue;
  const decel=queueDecel(heavy,w);
  // Behind a crash there is space left to turn out and drive round it.
  const room=Math.max(0,gap-(heavy?15:9)-(b.incident?heavy?9:6:0)-v*delay);
  // Past a scene beside the lane: slowly, as the law asks (about 60% of the usual speed, 70 km/h at most), never at a crawl.
  const past=Math.max(9,Math.min(19.4,a.initialTargetSpeedMps*.6));
  const pace=inLane?Math.sqrt(Math.max(0,b.vehicle.speedMps)**2+2*decel*room):Math.sqrt(past*past+2*decel*Math.max(0,room-20));
  a.targetSpeedMps=Math.min(a.targetSpeedMps,pace);
  if(pace<5||(v<5&&inLane&&gap<25&&b.vehicle.speedMps<4))a.queue=true;
 }
 if(watching)a.targetSpeedMps=Math.min(a.targetSpeedMps,a.initialTargetSpeedMps*.88);
 if(a.queue){delete a.queueReleaseS;return}
 if(previous&&v<4)a.queueReleaseS=time+.28+(id%7)*.11;
 if(a.queueReleaseS!==undefined){
  const limit=restartLimit(time,a.queueReleaseS,v,heavy);
  if(!Number.isFinite(limit)||a.queueReleaseS>time+1.5)delete a.queueReleaseS;
  else a.targetSpeedMps=Math.min(a.targetSpeedMps,limit);
 }
}
