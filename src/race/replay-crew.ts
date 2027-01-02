/** The actual presented roadside crew, expressed around its recorded vehicle.
 * Positions use centimetres, yaw milliradians, animation shares percent.
 * Never reconstruct an unseen crew from authoritative live incident state. */
export type CrewAnchor = [xCm:number,yCm:number,zCm:number,yawMr:number];
export type CrewPerson = [...CrewAnchor,style:number,walkCm:number,swing:number,crouch:number,action:number,wave:number];
export type CrewBed = [...CrewAnchor,folded:number,patient:0|1];
export type CrewHose = [...CrewAnchor,lengthCm:number,directionMr:number];
export interface ReplayCrew {
 role:0|1|2|3|4;
 lead?:CrewPerson;
 mate?:CrewPerson;
 bed?:CrewBed;
 flares?:CrewAnchor;
 hose?:CrewHose;
}
/** Matches the world's active ground actor ceiling. No normal visible team
 * is dropped to meet this cap; the existing 8MiB replay ring remains in force. */
export const MAX_REPLAY_CREW_ACTORS=102;
// Strict tuple shapes and integer ranges below keep even two medics plus
// equipment below this conservative JSON allowance, including the field name.
export const MAX_REPLAY_CREW_ACTOR_BYTES=256;
export const MAX_REPLAY_CREW_FRAME_BYTES=MAX_REPLAY_CREW_ACTORS*MAX_REPLAY_CREW_ACTOR_BYTES;
const integer=(n:unknown,min:number,max:number):n is number=>Number.isInteger(n)&&Number(n)>=min&&Number(n)<=max;
const anchor=(a:unknown,length:number):a is number[]=>Array.isArray(a)&&a.length===length&&[a[0],a[1],a[2]].every(n=>integer(n,-50000,50000))&&integer(a[3],-3142,3142);
const person=(a:unknown)=>anchor(a,10)&&integer(a[4],0,136)&&integer(a[5],0,10000000)&&[a[6],a[7],a[8]].every(n=>integer(n,0,100))&&integer(a[9],-100,100);
export function validReplayCrew(c:unknown):c is ReplayCrew|undefined{
 if(c===undefined)return true;
 if(!c||typeof c!=='object'||Array.isArray(c))return false;
 const v=c as ReplayCrew;
 return Object.keys(v).every(k=>['role','lead','mate','bed','flares','hose'].includes(k))&&integer(v.role,0,4)&&
  (v.lead===undefined||person(v.lead))&&(v.mate===undefined||v.role===1&&person(v.mate))&&
  (v.bed===undefined||v.role===1&&anchor(v.bed,6)&&integer(v.bed[4],0,100)&&integer(v.bed[5],0,1))&&
  (v.flares===undefined||v.role===0&&anchor(v.flares,4))&&
  (v.hose===undefined||v.role===2&&anchor(v.hose,6)&&integer(v.hose[4],0,50000)&&integer(v.hose[5],-3142,3142))&&
  !!(v.lead||v.mate||v.bed||v.flares||v.hose);
}
const lerp=(a:number,b:number,t:number)=>a*(1-t)+b*t;
const yaw=(a:number,b:number,t:number)=>a+Math.atan2(Math.sin((b-a)/1000),Math.cos((b-a)/1000))*1000*t;
/** Mutates only a detached sampled frame. Discrete appearance, identity and
 * equipment presence change at their recorded boundary, not by guessing. */
export function sampleReplayCrew(a:ReplayCrew|undefined,b:ReplayCrew|undefined,t:number){
 if(!a||!b||a.role!==b.role)return;
 for(const key of ['lead','mate','bed','flares','hose'] as const){
  const x=a[key],y=b[key];if(!x||!y)continue;
  if((key==='lead'||key==='mate')&&x[4]!==y[4])continue;
  for(let i=0;i<x.length;i++){
   if((key==='lead'||key==='mate')&&i===4||key==='bed'&&i===5)continue;
   x[i]=i===3||key==='hose'&&i===5?yaw(x[i]!,y[i]!,t):lerp(x[i]!,y[i]!,t);
  }
 }
}

/** A renderer may finish a picture between simulation samples. Record only
 * its latest actually presented cues from the same run and recent clock. */
export interface CrewBase {position:{x:number;y:number;z:number};heading:number}
export interface PresentedCrew {base:CrewBase;cue:ReplayCrew}
export interface PresentedCrewFrame {runId:string;timeS:number;crews:ReadonlyMap<string,PresentedCrew>}
const mr=(yaw:number)=>Math.round(Math.atan2(Math.sin(yaw),Math.cos(yaw))*1000);
/** The vehicle may move between a rendered picture and a 10Hz physics
 * sample. Preserve the actual world-space crew instead of dragging them
 * behind that later vehicle. The captured base itself need not be serialized. */
export function rebasePresentedCrew(p:PresentedCrew,base:CrewBase):ReplayCrew|undefined{
 const from=p.base,d=from.heading-base.heading,c=Math.cos(d),s=Math.sin(d),C=Math.cos(base.heading),S=Math.sin(base.heading);
 const dx=(from.position.x-base.position.x)*100,dy=(from.position.y-base.position.y)*100,dz=(from.position.z-base.position.z)*100;
 if(!dx&&!dy&&!dz&&!d)return p.cue;
 const cue=structuredClone(p.cue);
 for(const key of ['lead','mate','bed','flares','hose'] as const){
  const a=cue[key];if(!a)continue;
  const x=a[0],z=a[2];a[0]=Math.round(dx*C-dz*S+x*c+z*s);a[1]=Math.round(a[1]+dy);a[2]=Math.round(dx*S+dz*C-x*s+z*c);a[3]=mr(a[3]/1000+d);
  if(key==='hose')a[5]=mr(a[5]!/1000+d);
 }
 return validReplayCrew(cue)?cue:undefined;
}
export function freshReplayCrews(frame:PresentedCrewFrame|undefined,runId:string,timeS:number):ReadonlyMap<string,PresentedCrew>|undefined{
 return frame&&frame.runId===runId&&frame.timeS<=timeS&&timeS-frame.timeS<=.25?frame.crews:undefined;
}
