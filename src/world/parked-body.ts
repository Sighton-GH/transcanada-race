import type {LandThingPart,ParkedRange} from './land-things';
/** Prepare once when the crash owner takes a parked vehicle out of its batch.
 * A rigid transform always uses the resting vertices so boosts never accumulate
 * roundoff. pivot and translation are relative to the part's installed frame. */
export function parkedBody(part:LandThingPart,range:ParkedRange,x:number,y:number,z:number){
 const {start,end}=range,p=part.positions,n=part.normals;
 const rest=p.slice(start,end),normal=n.slice(start,end);
 return (tx:number,ty:number,tz:number,yaw:number)=>{
   const c=Math.cos(yaw),s=Math.sin(yaw);
   for(let i=0;i<rest.length;i+=3){
     const j=i+start,u=rest[i]-x,v=rest[i+2]-z;
     p[j]=x+tx+u*c-v*s;p[j+1]=rest[i+1]+ty;p[j+2]=z+tz+u*s+v*c;
     n[j]=Math.round(normal[i]*c-normal[i+2]*s);n[j+2]=Math.round(normal[i+2]*c+normal[i]*s);
   }
 };
}
