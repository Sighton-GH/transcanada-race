export const responders=['police-sedan','aid-ambulance','aid-fire','aid-tow'] as const;
export function arrivalDelay(slot:number,damage:number){
 return slot===0?2:slot===1&&damage>.08?9:slot===2&&damage>.23?15:slot===3?22:Infinity;
}
export function responseSpeed(distance:number,age:number){
 return Math.min(32,Math.sqrt(6*Math.max(0,distance-2)));
}
export interface Incident {time:number; station:number; sent:number; next:number; clear?:boolean; anchor?:{x:number;y:number;z:number}}
export interface Crew { job?:string; hooked?:boolean;time:number; station:number; slot:number}

// A tension-only winch. Do not push a wreck downhill when the cable is slack.
export function cableForce(distance:number,slack:number,closing:number,mass:number){
 return Math.min(65000,mass*Math.max(0,Math.min(7,(distance-slack)*4)-closing*2.5));
}

/** The whole wreck, including a spun trailer, must clear the traffic lane. */
export function clearance(offset:number,direction:number,width:number,length:number,angle:number,lane:number){
 const extent=.5*(Math.abs(Math.cos(angle))*width+Math.abs(Math.sin(angle))*length);
 return offset*direction-extent-Math.abs(lane)-1.65;
}
export function approachStation(s:number,direction:number,radius:number,attempt:number){
 return s-direction*radius*(1+(attempt%5)*.27);
}

/** Start across the shoulder, then probe along it in both directions. */
export function recoveryAngle(index:number){
 if(index===0)return 0;
 return (index%2?1:-1)*Math.min(Math.PI/2,Math.ceil(index/2)*Math.PI/8);
}
