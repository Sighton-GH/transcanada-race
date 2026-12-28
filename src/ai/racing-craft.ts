import type {RivalState} from '../race/types';
import {repairVehicle} from '../vehicles/damage';
import {unitHash} from './police-driving';
export function wakeShare(gap:number,offset:number,speed:number){
 return gap<4||gap>45?0:.17*(1-(gap-4)/41)*Math.max(0,1-Math.abs(offset)/1.7)*Math.min(1,Math.max(0,speed-15)/20);
}
import {strategy} from '../trials/pack-5';

export function repairNeed(r:Readonly<RivalState>,remaining:number,mode:typeof strategy=strategy){
 const v=r.vehicle,d=v.damage;
 if(mode==='now')return d.structure>=.34;
 if(v.destroyed)return false;
 if((v.collapse?.coolant??1)<.28||d.powertrain>.52||d.structure>.64||v.temperatureC>=124)return true;
 const gamble=mode==='b'?Math.max(0,1-remaining/12000)*.18+(1-r.traits.caution)*.16:0;
 return Math.max(d.structure,d.powertrain*.94,d.cooling*.82,(v.collapse?.front??0)*.7)>=.34+gamble;
}
/** Continuous at sector boundaries. No RNG consumption or frame-rate dependency. */
export function lapse(progress:number,identity:number,consistency:number,grip:number){
 const sector=Math.floor(progress/4200);
 const wave=Math.sin((sector+identity)*147.41)*237.22;
 const seed=wave-Math.floor(wave);
 if(seed<consistency*.6)return 0;
 const delta=Math.abs(progress-sector*4200-250-3500*seed);
 const duration=52+Math.max(0,1-grip)*90;
 if(delta>=duration)return 0;
 return (1+Math.cos(Math.PI*delta/duration))*.35*Math.max(0,1-consistency);
}
export function raceForm(r:Readonly<RivalState>,grip:number,grade:number){
 const t=r.traits;
 const rain=Math.max(0,1-grip)*Math.max(0,t.caution-.78);
 const hill=Math.min(1,Math.max(0,grade)*20)*(r.id==='ari-bell'?0:1-t.efficiency)*.37;
 const phase=(r.progressM+unitHash(r.id)*5400)%5400;
 const mistake=strategy!=='now'?lapse(r.progressM,unitHash(r.id),t.consistency,grip):phase<90?Math.sin(Math.PI*phase/90)*(1-t.consistency)*.7:0;
 return Math.max(.42,1-rain-hill-mistake-.32*r.vehicle.damage.structure);
}
export function repairStop(r:RivalState,dt:number){
 if(r.status==='servicing'||r.vehicle.destroyed)return false;
 if(r.serviceRemainingS<=0&&!repairNeed(r,Infinity))return false;
 if(r.nextServiceM===null||Math.abs(r.nextServiceM-r.progressM)>.85||Math.abs(r.vehicle.speedMps)>.5)return false;
 if(Math.abs(r.vehicle.lateralSpeedMps)>.5)return false;
 if(r.serviceRemainingS<=0){
  const damage=r.vehicle.damage;
  const extra=strategy==='now'?0:12*damage.powertrain+8*damage.cooling+6*(1-(r.vehicle.collapse?.coolant??1));
  r.serviceRemainingS=12+52*damage.structure+extra;
 }
 r.serviceRemainingS=Math.max(0,r.serviceRemainingS-dt);
 if(!r.serviceRemainingS&&repairVehicle(r.vehicle,true)){
  r.damage=0;
  if(r.energy>.65)r.nextServiceM=null;
 }
 return true;
}
