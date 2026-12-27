export interface Strip {
 station:number; offset:number; x:number;y:number;z:number;heading:number;expires:number;
}
export function reinforcement(heat:number){
 return heat>=95?'police-armoured':heat>=85?'police-swat':heat>=75?'police-van':undefined;
}
export function stripMask(offset:number,track:number){
 return (Math.abs(offset-track*.5)<1.35?1:0)|(Math.abs(offset+track*.5)<1.35?2:0);
}
