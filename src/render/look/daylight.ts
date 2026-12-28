/** Light from the ground, and the mist of a cold morning. */

/** Mist in the low ground when the sun has just come up, per metre: none by day, and thinner the higher the road. `sun` is the sine of its height. */
export const dawnMist=(sun:number,altitudeM:number):number=>.00032*Math.exp(-((sun-.065)**2)/.009-Math.max(0,altitudeM)/550);

/** How much more sun a slope takes than level ground: `dx`, `dz` are its rise over 16 m east and north, the rest the way to the sun. */
export function slopeGain(dx:number,dz:number,sx:number,sy:number,sz:number):number{
 const up=Math.max(0,sy),incidence=Math.max(0,(16*sy-dx*sx-dz*sz)/Math.hypot(16,dx,dz));
 return Math.min(1.85,(.22+incidence)/(.22+up));
}
/** What a surface gives back of the light, from its colour on the map (display value). */
export const diffuseReflectance=(display:number):number=>.025+.72*Math.min(1,Math.max(0,display))**2.2;

interface TintSource {version:number;colourAt(x:number,y:number,z:number):readonly number[]|null}
type Spot={readonly x:number;readonly y:number;readonly z:number};
/** The colour of light that comes up from the ground around the car: from the map's colour there and the slope toward the sun.
 * The ground is looked at again every four metres; the sun counts each time. It changes softly, except after a jump. */
export class GroundReturn {
 private x=Infinity;private z=Infinity;private dx=0;private dz=0;private colourVersion=-1;private readonly tint=[.13,.125,.085];
 readonly rgb:[number,number,number]=[0,0,0];
 update(p:Spot,lat:number,lon:number,land:TintSource|null,height:(lat:number,lon:number)=>number|null,sun:Spot,sky:readonly number[],beam:readonly number[],base:readonly number[],dt:number):[number,number,number]{
  const distance=Math.hypot(this.x-p.x,this.z-p.z);
  if(distance>=4||this.colourVersion!==(land?.version??0)){
   const north=8/111132,east=north/Math.max(.2,Math.cos(lat*Math.PI/180)),a=height(lat,lon-east),b=height(lat,lon+east),c=height(lat-north,lon),d=height(lat+north,lon),colour=land?.colourAt(p.x,p.y,p.z);
   this.dx=a===null||b===null?0:b-a;this.dz=c===null||d===null?0:d-c;this.x=p.x;this.z=p.z;this.colourVersion=land?.version??0;
   for(let i=0;i<3;i++)this.tint[i]=colour?diffuseReflectance(colour[i]!):i===2?.085:.13;
  }
  const gain=slopeGain(this.dx,this.dz,sun.x,sun.y,sun.z),share=distance>45||dt<0?1:1-Math.exp(-dt*6);
  for(let i=0;i<3;i++){const back=this.tint[i]!*(sky[i]!+beam[i]!*Math.max(0,sun.y)*gain);this.rgb[i]!+=share*(base[i]!*.23+back*.77-this.rgb[i]!);}
  return this.rgb;
 }
}
