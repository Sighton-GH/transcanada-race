import {unitHash} from './police-driving';
export function driverProfile(seed:number,id:string){
 const key=seed+'/'+id,care=unitHash(key+'care'),patience=unitHash(key+'wait');
 return {care,patience,headway:.85+care*1.65,pace:.88+.21*unitHash(key+'pace')-.04*care,
  keepRight:unitHash(key+'lane'),park:unitHash(key+'parking')<.12};
}
export function mergeRoom(gap:number,approach:number,care:number){
 return gap>8+care*6+(gap>0?Math.max(0,approach)*3:0);
}
export function mergePreview(speed:number,care:number,mode:'a'|'b'){
 return Math.min(275,Math.max(65,speed*((mode==='a'?4:6)+care*1.5)));
}
/** A following driver opens a slot without stopping for a car alongside. */
export function slotSpeed(speed:number,leader:number,gap:number,care:number){
 if(gap<0||gap>12+speed*1.6)return Infinity;
 return Math.max(2,Math.min(speed,leader)-(1+care*2)*(1-gap/(12+speed*1.6)));
}
