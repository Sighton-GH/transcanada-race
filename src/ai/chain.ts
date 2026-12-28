import type {WorldRoute} from '../world/route';
import type {WorldGroundActor} from './world-actors';
import type {WeatherState} from '../race/types';
export function usableSight(fog:number,wet:number,speed:number,delay:number){
 return Math.max(12,350-275*fog-80*wet-speed*delay);
}
import {sight as policy} from '../trials/pack-5';
interface View {route:WorldRoute; m:number; direction:number; clear:number; time:number}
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
 if(policy==='now')return scanRoad(route,m,d,limit);
 let view=views.get(a);
 if(view&&view.route===route&&view.direction===d){
  const distance=(m-view.m)*d;
  const refresh=policy==='a'?4:Math.min(15,view.clear*.08);
  if(distance>=0&&distance<refresh&&time>=view.time&&time-view.time<.65)
    return Math.min(limit,view.clear-distance);
 }
 const clear=scanRoad(route,m,d,Math.min(350,limit+16));
 if(!view)views.set(a,view={route,m,direction:d,clear,time});
 else {view.route=route;view.m=m;view.direction=d;view.clear=clear;view.time=time}
 return Math.min(limit,clear);
}
export function queueLook(a:WorldGroundActor,all:WorldGroundActor[],route:WorldRoute,w:WeatherState,time:number){
 const v=Math.max(0,a.vehicle.speedMps),d=a.direction,m=a.progressM;
 const id=a.id.charCodeAt(a.id.length-1),delay=.36+(id%7)*.1+((Math.floor(time/3)+id)%17===0?1.25:0);
 const sight=sightAt(a,route,usableSight(w.fog,w.wetness,v,delay),time);
 a.sightM=sight;
 a.queue=false;
 for(const b of all){
  if(b===a||b.vehicle.carriedBy||(!b.incident&&!b.queue))continue;
  const gap=d*(b.progressM-m);
  if(gap<=0||gap>sight)continue;
  if(b.direction!==d){if(gap<85)a.targetSpeedMps*=.88;continue}
  const inLane=Math.abs(a.laneOffsetM-b.laneOffsetM)<2.55;
  const decel=(a.vehicle.definitionId.startsWith('traffic-tr')?3.1:5.4)*(w.temperatureC<0&&w.wetness>.2?.32:1-w.wetness*.35);
  const room=Math.max(0,gap-9-v*delay);
  const pace=inLane?Math.sqrt(Math.max(0,b.vehicle.speedMps)**2+2*decel*room):gap<32?2.3:Math.sqrt(5+2*decel*room);
  a.targetSpeedMps=Math.min(a.targetSpeedMps,pace);
  if(v<5||pace<5)a.queue=true;
 }
}
