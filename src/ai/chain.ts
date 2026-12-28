import {cargoKind} from '../world/scene-loads';
import type {WorldRoute} from '../world/route';
import type {WorldGroundActor} from './world-actors';
import type {WeatherState} from '../race/types';
export function usableSight(fog:number,wet:number,speed:number,delay:number){
 return Math.max(12,350-275*fog-80*wet-speed*delay);
}
import {tailbacks} from '../trials/pack-5';
interface View {route:WorldRoute; m:number; direction:number; clear:number; time:number}
/** What a driver could see of the road ahead at the last look: good for the next few metres, a twelfth of that distance at most. */
const views=new WeakMap<WorldGroundActor,View>();
export function scanRoad(route:WorldRoute,m:number,d:number,limit:number){
 const road=route.sample(m);
 for(let r=35;r<limit;r+=35){
  const at=m+r*d;
  if(at<0||at>route.length)break;
  const next=route.sample(at);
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
export function queueLook(a:WorldGroundActor,all:WorldGroundActor[],route:WorldRoute,w:WeatherState,time:number){
 const v=Math.max(0,a.vehicle.speedMps),d=a.direction,m=a.progressM;
 const id=a.id.charCodeAt(a.id.length-1),delay=.36+(id%7)*.1+((Math.floor(time/3)+id)%17===0?1.25:0);
 const sight=sightAt(a,route,usableSight(w.fog,w.wetness,v,delay),time);
 a.sightM=sight;
 const heavy=a.vehicle.definitionId.startsWith('traffic-tr')||(tailbacks!=='now'&&cargoKind(a.vehicle.definitionId)>=0);
 const previous=a.queue;
 let watching=false;
 a.queue=false;
 for(const b of all){
  if(b===a||b.vehicle.carriedBy||(!b.incident&&!b.queue))continue;
  if(tailbacks!=='now'&&(b.incident?.clear||b.departS!==undefined))continue;
  const gap=d*(b.progressM-m);
  if(gap<=0||gap>sight)continue;
  if(b.direction!==d){if(gap<85){
   if(tailbacks==='now')a.targetSpeedMps*=.88;
   else if(b.incident)watching=true;
  }continue}
  const inLane=Math.abs(a.laneOffsetM-b.laneOffsetM)<2.55;
  if(tailbacks!=='now'&&!inLane&&!b.incident)continue;
  const decel=(heavy?3.1:5.4)*(w.temperatureC<0&&w.wetness>.2?.32:1-w.wetness*.35);
  const room=Math.max(0,gap-(tailbacks==="b"&&heavy?15:9)-v*delay);
  const pace=inLane?Math.sqrt(Math.max(0,b.vehicle.speedMps)**2+2*decel*room):gap<32?(tailbacks==="b"?1.55:2.3):Math.sqrt(5+2*decel*room);
  a.targetSpeedMps=Math.min(a.targetSpeedMps,pace);
  if(tailbacks==='now'?v<5||pace<5:pace<5||(v<5&&inLane&&gap<25&&b.vehicle.speedMps<4))a.queue=true;
 }
 if(tailbacks==='now')return;
 if(watching)a.targetSpeedMps=Math.min(a.targetSpeedMps,a.initialTargetSpeedMps*.88);
 if(a.queue){delete a.queueReleaseS;return}
 if(previous&&v<4)a.queueReleaseS=time+(tailbacks==='b'?.28+(id%7)*.11:.22);
 if(a.queueReleaseS!==undefined){
  const limit=restartLimit(time,a.queueReleaseS,v,heavy);
  if(!Number.isFinite(limit)||a.queueReleaseS>time+1.5)delete a.queueReleaseS;
  else a.targetSpeedMps=Math.min(a.targetSpeedMps,limit);
 }
}
