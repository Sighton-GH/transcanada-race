export function excursion(t:number,length:number){
  const duration=length/1.22;
  return Math.max(0,Math.min(1,(t-1)/duration,(2*duration+19-t)/duration));
}
export function springPose(current:number,target:number,dt:number){
  return current+(target-current)*(1-Math.exp(-9*Math.max(0,dt)));
}
export function threatened(x:number,z:number,cars:readonly {x:number;z:number;heading:number;speedMps:number;halfWidthM:number;halfLengthM:number}[]){
 for(const car of cars){
  const dx=x-car.x,dz=z-car.z,s=Math.sin(car.heading),c=Math.cos(car.heading);
  const along=dx*s+dz*c,cross=dx*c-dz*s;
  if(Math.abs(cross)>car.halfWidthM+.46)continue;
  if(Math.abs(along-Math.min(1.8,Math.max(0,along/(car.speedMps||.001)))*car.speedMps)<car.halfLengthM+.55)return true;
 }
 return false;
}
export function doorSwing(t:number,length:number){
 const end=2*length/1.22+19;
 const phase=Math.min(t,end+1-t);
 return Math.max(0,Math.min(1,(phase-.18)*2.2,(2.3-phase)*1.6));
}
export function stretcherSlide(t:number,length:number){
 return Math.max(0,Math.min(1,(t-length/1.22-12)/4));
}

/** Where the driver's door is, from the vehicle's middle toward its nose: behind the front wheel of a car, in the nose of a van or truck. */
export function doorAt(length:number){return length>6?length/2-1.34:length*.12;}
/** How far from its side a person stands who has just got out. */
export const EXIT_M=.62;

// Distances and clock are captured at the stop so a second impact cannot
// teleport a crew or restart a return trip.
export interface Assignment {along:number;across:number;rise:number;length:number}
export function assignment(dx:number,dy:number,dz:number,heading:number,width:number,length:number):Assignment{
 const c=Math.cos(heading),s=Math.sin(heading),along=dx*s+dz*c,across=dx*c-dz*s;
 const end=along-Math.sign(along)*2.7;
 return {along:end,across:Math.min(-width/2-1.05,across-2.1),rise:dy,
  length:Math.hypot(end-doorAt(length),Math.min(0,across-2.1+width/2+1.05))+length+2};
}
export interface Walk {x:number;z:number;height:number;distance:number;working:boolean;load:number;patient:boolean;back:boolean}
export function crewWalk(out:Walk,path:Assignment,t:number,width:number,length:number){
 const side=-width/2-1.05,door=doorAt(length),tail=-length/2-1.75;
 const outward=Math.hypot(path.across-side,path.along-door),inward=Math.hypot(path.across-side,path.along-tail);
 const at=(t-1)*1.22,work=9*1.22;
 const back=at-outward-work,loading=back-inward,home=loading-4*1.22;
 out.working=at>=outward&&back<=0;out.back=back>0;
 out.load=Math.max(0,Math.min(1,loading/(4*1.22)));
 out.patient=back>=-1&&out.load<1;
 const u=Math.max(0,Math.min(1,at/Math.max(.01,outward))),v=Math.max(0,Math.min(1,back/Math.max(.01,inward)));
 out.x=side+(path.across-side)*u*(1-v);
 out.z=door+(path.along-door)*u+(tail-path.along)*v+Math.max(0,Math.min(door-tail,home));
 out.height=path.rise*u*(1-v);
 out.distance=out.working||loading>=0&&home<0?0:outward*u+inward*v+Math.max(0,home);
 return 1+(outward+work+inward+4*1.22+door-tail)/1.22;
}
export const emptyWalk=():Walk=>({x:0,z:0,height:0,distance:0,working:false,load:0,patient:false,back:false});

/** Clearance measured from exit. The rear doors stay available while the stretcher is being secured. */
export function clearanceTime(path:Assignment,width:number,length:number){
 const side=-width/2-1.05,door=doorAt(length),tail=-length/2-1.75;
 const out=Math.hypot(path.across-side,path.along-door);
 const back=Math.hypot(path.across-side,path.along-tail);
 return 1+out/1.22+9+back/1.22+4;
}
