import type {RivalState} from '../race/types';
import {repairVehicle} from '../vehicles/damage';
import {unitHash} from './police-driving';
export function wakeShare(gap:number,offset:number,speed:number){
 return gap<4||gap>45?0:.17*(1-(gap-4)/41)*Math.max(0,1-Math.abs(offset)/1.7)*Math.min(1,Math.max(0,speed-15)/20);
}
export function raceForm(r:Readonly<RivalState>,grip:number,grade:number){
 const t=r.traits;
 const rain=Math.max(0,1-grip)*Math.max(0,t.caution-.78);
 const hill=Math.min(1,Math.max(0,grade)*20)*(r.id==='ari-bell'?0:1-t.efficiency)*.37;
 const phase=(r.progressM+unitHash(r.id)*5400)%5400;
 const mistake=phase<90?Math.sin(Math.PI*phase/90)*(1-t.consistency)*.7:0;
 return Math.max(.42,1-rain-hill-mistake-.32*r.vehicle.damage.structure);
}
export function repairStop(r:RivalState,dt:number){
 if(r.vehicle.damage.structure<.34&&r.serviceRemainingS<=0)return false;
 if(r.nextServiceM===null||Math.abs(r.nextServiceM-r.progressM)>.85||Math.abs(r.vehicle.speedMps)>.5)return false;
 if(r.serviceRemainingS<=0)r.serviceRemainingS=12+52*r.vehicle.damage.structure;
 r.serviceRemainingS=Math.max(0,r.serviceRemainingS-dt);
 if(!r.serviceRemainingS&&repairVehicle(r.vehicle,true)){
  r.damage=0;
  if(r.energy>.65)r.nextServiceM=null;
 }
 return true;
}
