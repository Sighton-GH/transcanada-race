export const responders=['police-sedan','aid-ambulance','aid-fire','aid-tow'] as const;
export function arrivalDelay(slot:number,damage:number){
 return slot===0?2:slot===1&&damage>.08?9:slot===2&&damage>.23?15:slot===3?22:Infinity;
}
export function responseSpeed(distance:number,age:number){
 return age>=105?24:Math.min(32,Math.sqrt(6*Math.max(0,distance-2)));
}
export interface Incident {time:number; station:number; sent:number; next:number}
export interface Crew {time:number; station:number; slot:number}
