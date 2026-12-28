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
