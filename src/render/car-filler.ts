import {Vector3} from '@babylonjs/core/Maths/math.vector';
import type {DamageState,VehicleDefinition} from '../vehicles/types';
import {axlePositions,bodyWidthAt,carDesign} from './car-design';
import {BODY_FINE,carShape} from './car-body';
import {damageZones,deformBody,type BodyFrame} from './damage-shape';

/** Where fuel or charge goes in: on top of the haunch over a rear wheel, one on each side of every car. In the car's own frame (its root). */
export interface CarFiller{/** The middle of the opening, on the painted skin. */position:Vector3;/** Out of the car, the way the nozzle comes. */axis:Vector3;}
/** Radius of the opening, metres. */
export const FILLER_RADIUS_M=.05;
interface Fillers{sides:Record<-1|1,CarFiller>;frame:BodyFrame;}
const cache=new Map<string,Fillers>();

function fillers(def:VehicleDefinition):Fillers{
 const known=cache.get(def.id);if(known)return known;
 const design=carDesign(def),{positions:p,indices}=carShape(def,design).build(BODY_FINE),z=axlePositions(def)[1]!;
 const frame:BodyFrame={lengthM:def.lengthM,widthM:def.widthM,minY:Infinity,maxY:-Infinity,minZ:Infinity,maxZ:-Infinity};
 for(let i=0;i<p.length;i+=3){frame.minY=Math.min(frame.minY,p[i+1]!);frame.maxY=Math.max(frame.maxY,p[i+1]!);frame.minZ=Math.min(frame.minZ,p[i+2]!);frame.maxZ=Math.max(frame.maxZ,p[i+2]!);}
 /** The highest skin at a place, from the body's own triangles. */
 const skin=(x:number,at:number)=>{
  let top=-Infinity;
  for(let i=0;i<indices.length;i+=3){
   const a=indices[i]!*3,b=indices[i+1]!*3,c=indices[i+2]!*3,ax=p[a]!,az=p[a+2]!,bx=p[b]!-ax,bz=p[b+2]!-az,cx=p[c]!-ax,cz=p[c+2]!-az,area=bx*cz-bz*cx;
   if(Math.abs(area)<1e-12)continue;
   const u=((x-ax)*cz-(at-az)*cx)/area,v=(bx*(at-az)-bz*(x-ax))/area;
   if(u>=-1e-9&&v>=-1e-9&&u+v<=1+1e-9)top=Math.max(top,p[a+1]!+u*(p[b+1]!-p[a+1]!)+v*(p[c+1]!-p[a+1]!));
  }
  if(!Number.isFinite(top))throw new Error(`No bodywork for the filler of ${def.id}`);
  return top;
 };
 const place=(side:-1|1):CarFiller=>{
  const x=side*bodyWidthAt(def,design,z)*.84,r=FILLER_RADIUS_M,y=skin(x,z),acrossRise=(skin(x+r,z)-skin(x-r,z))/(2*r),aheadRise=(skin(x,z+r)-skin(x,z-r))/(2*r);
  // Square to the skin, leaning a little toward the truck beside it.
  return {position:new Vector3(x,y,z),axis:new Vector3(-acrossRise,1,-aheadRise).normalize().add(new Vector3(side*.3,0,0)).normalize()};
 };
 const result={sides:{[-1]:place(-1),1:place(1)} as Fillers['sides'],frame};cache.set(def.id,result);return result;
}
/** The filler on the car's left (-1) or right (1), moved with the bodywork around it after a crash. */
export function carFiller(def:VehicleDefinition,side:-1|1,damage?:DamageState):CarFiller{
 const {sides,frame}=fillers(def),{position,axis}=sides[side];
 if(!damage)return{position:position.clone(),axis:axis.clone()};
 const p=deformBody([position.x,position.y,position.z],[],frame,damageZones(damage));
 return{position:new Vector3(p[0]!,p[1]!,p[2]!),axis:axis.clone()};
}
