/** A crew at work keeps its warning lights on without sounding a siren. */
export function responseSirenAllowed(crew:boolean,speedMps:number):boolean{return !(crew&&Math.abs(speedMps)<2);}
export const responders=['police-sedan','aid-ambulance','aid-fire','aid-tow'] as const;
export function arrivalDelay(slot:number,damage:number){
 return slot===0?2:slot===1&&damage>.08?9:slot===2&&damage>.23?15:slot===3&&damage>DRIVES_ON?22:Infinity;
}
/** A car hurt no more than this needs no tow truck: its driver waits for the police and then drives on. */
export const DRIVES_ON=.12;
export function responseSpeed(distance:number){
 return Math.min(32,Math.sqrt(6*Math.max(0,distance-2)));
}
export interface Incident {crewUntilS?:number;recovery?:Recovery;/** Seconds that a crew has stood at the scene. */ worked?:number;time:number; station:number; sent:number; next:number; clear?:boolean; anchor?:{x:number;y:number;z:number}}
export interface Crew {boarded?:boolean; route?:import('./crew-motion').Assignment; pickup?:Pickup; job?:string; hooked?:boolean;time:number; station:number; slot:number}

/** A car that still drives rolls on to the shoulder, at most this fast and for this long, and waits there with its hazard lights on. */
export const PULL_OVER={speedMps:7,seconds:20,mostDamage:.45} as const;
export function pullsOver(age:number,damage:number,space:number){ return age<PULL_OVER.seconds&&damage<PULL_OVER.mostDamage&&space<0; }
/** The crews stay this long, longer after a bad crash; when none can get there the scene ends after a while all the same. */
export const NOBODY_CAME_S=240;
export function sceneOver(incident:Incident,age:number,damage:number){ return (incident.worked??0)>=20+Math.min(1,damage)*40||age>NOBODY_CAME_S; }

// A tension-only winch. Do not push a wreck downhill when the cable is slack.
export function cableForce(distance:number,slack:number,closing:number,mass:number){
 return Math.min(65000,mass*Math.max(0,Math.min(7,(distance-slack)*4)-closing*2.5));
}

/** The whole wreck, including a spun trailer, must clear the traffic lane. */
export function clearance(offset:number,direction:number,width:number,length:number,angle:number,lane:number){
 const extent=.5*(Math.abs(Math.cos(angle))*width+Math.abs(Math.sin(angle))*length);
 return offset*direction-extent-Math.abs(lane)-1.5;
}
export function approachStation(s:number,direction:number,radius:number,attempt:number){
 return s-direction*radius*(1+(attempt%5)*.27);
}

/** Start across the shoulder, then probe along it in both directions. */
export function recoveryAngle(index:number){
 if(index===0)return 0;
 return (index%2?1:-1)*Math.min(Math.PI/2,Math.ceil(index/2)*Math.PI/8);
}

export interface Recovery {
 best:number; stalled:number; effort:number; work:number
}
export const SCREEN_SECONDS=3, SALVAGE_SECONDS=18;
/** Measure net clearance, not odometer distance. Sliding back and forth
 * against the same guardrail cannot continuously reset the escalation. */
export function recoveryStep(incident:Incident,space:number,dt:number){
 const r=incident.recovery??={best:space,stalled:0,effort:0,work:0};
 if(r.work>0)r.work+=dt;
 else{
  r.effort+=dt;
  if(space>r.best+.25){r.best=space;r.stalled=0;}else r.stalled+=dt;
  if(r.stalled>=18||r.effort>=60)r.work=dt;
 }
 return r.work;
}
export function validWork(w:unknown){return w===undefined||typeof w==='number'&&Number.isFinite(w)&&w>=0;}
export function validRecovery(r:unknown){
 if(r===undefined)return true;
 if(!r||typeof r!=='object')return false;
 const v=r as Recovery;
 return Number.isFinite(v.best)&&[v.stalled,v.effort,v.work].every(n=>Number.isFinite(n)&&n>=0);
}

/** The tow truck: how high its bed is, how far behind its middle a load rests, the longest car it takes, how far in front of the wreck it stops, past what it pulls over, and its winch. */
export const TOW={bedM:1.23,restM:1.24,longestM:5.8,aheadM:27,clearM:5,cableM:30,winchMps:1.6} as const;

export interface Pickup {x:number;z:number;heading:number;side:number}
/** Seconds to get a wreck on to the bed from where it stands beside or behind the truck. */
export function loadSeconds(start:Pickup):number{return 14+Math.max(0,Math.hypot(start.x,start.z)-9)/TOW.winchMps;}
export function towPath(start:Pickup,progress:number,length:number,width:number,out:{x:number;z:number}){
 const rear=-5.1-length/2;
 const clear=start.side*(1.65+width/2);
 const slide=(a:number,b:number,t:number)=>a+(b-a)*t*t*(3-2*t);
 // Begin behind the tail when already lined up. Otherwise clear the cab before
 // pulling parallel. A parked vehicle must never be dragged through the cab.
 const t=Math.max(0,Math.min(1,progress));
 if(start.z<rear+.25){
  out.x=slide(start.x,0,Math.min(1,t/.6));
  out.z=t<.72?slide(start.z,rear,t/.72):slide(rear,-TOW.restM,(t-.72)/.28);
 }else if(t<.2){out.x=slide(start.x,clear,5*t);out.z=start.z}
 else if(t<.55){out.x=clear;out.z=slide(start.z,rear,(t-.2)/.35)}
 else if(t<.72){out.x=slide(clear,0,(t-.55)/.17);out.z=rear}
 else {out.x=0;out.z=slide(rear,-TOW.restM,(t-.72)/.28)}
}
export function loadGrade(q:{x:number;y:number;z:number;w:number}|undefined){
 return q?Math.asin(Math.max(-1,Math.min(1,2*(q.y*q.z-q.w*q.x)))):0;
}
