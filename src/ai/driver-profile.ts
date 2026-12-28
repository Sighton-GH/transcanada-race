import {unitHash} from './police-driving';
export function driverProfile(seed:number,id:string){
 const key=seed+'/'+id,care=unitHash(key+'care'),patience=unitHash(key+'wait');
 return {care,patience,headway:.85+care*1.65,pace:.88+.21*unitHash(key+'pace')-.04*care,
  keepRight:unitHash(key+'lane'),park:unitHash(key+'parking')<.12};
}
export function mergeRoom(gap:number,approach:number,care:number){
 return gap>8+care*6+(gap>0?Math.max(0,approach)*3:0);
}
