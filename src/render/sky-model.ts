/**
 * Analytic clear-sky model (single scattering, Rayleigh plus Mie) used for the sky dome,
 * the horizon haze, the sun and sky light colours and the reflection cube. Linear RGB,
 * scaled so the noon zenith is about 0.3 and the sunlit horizon haze about 0.9.
 *
 * Directions are unit vectors with y up. Pure functions: no Babylon types, so they can be
 * tested and reused by the CPU sky colours on WebGL and WebGPU alike.
 */
export interface Vec3Like {x:number;y:number;z:number}
export type Rgb=[number,number,number];

// Scattering coefficients per unit air mass (relative): Rayleigh is blue-heavy, Mie grey.
const RAYLEIGH:Rgb=[0.058,0.135,0.331];
const MIE=0.011;
const MIE_G=0.76;

/** Relative air mass along a ray at elevation sine `mu` (Kasten and Young), capped at the horizon. */
export function airMass(mu:number):number{
 const e=Math.max(-0.02,mu),deg=Math.asin(Math.min(1,Math.max(0,e)))*180/Math.PI;
 return Math.min(38,1/(Math.max(0,e)+0.50572*Math.pow(deg+6.07995,-1.6364)));
}
/** Sunlight colour after passing through the atmosphere at the sun's elevation sine. */
export function sunTransmittance(sunY:number,turbidity=1):Rgb{
 const m=airMass(sunY),k=MIE*turbidity;
 return [Math.exp(-(RAYLEIGH[0]+k)*m*0.75),Math.exp(-(RAYLEIGH[1]+k)*m*0.75),Math.exp(-(RAYLEIGH[2]+k)*m*0.75)];
}
const rayleighPhase=(c:number)=>0.0597*(1+c*c);
const miePhase=(c:number,g=MIE_G)=>{const g2=g*g;return 0.0796*(1-g2)/Math.pow(Math.max(1e-4,1+g2-2*g*c),1.5);};

/** How bright the day is, 0 (night) to 1 (sun well up), from the sun's elevation sine. */
export function daylight(sunY:number):number{return Math.min(1,Math.max(0,(sunY+0.1)/0.35));}

/**
 * Sky radiance in direction `dir` with the sun in direction `sun` (both unit, y up).
 * Below the horizon the sky keeps its horizon colour, darkened toward the ground.
 */
export function skyRadiance(dir:Vec3Like,sun:Vec3Like,turbidity=1,overcast=0):Rgb{
 return skySampler(sun,turbidity,overcast)(dir);
}

const TINT:Rgb=[.92,1,1.12],OZONE:Rgb=[.25,.12,0],ZENITH:Rgb=[.012,.028,.07];
const TWILIGHT:Rgb=[.02,.025,.05],NIGHT:Rgb=[.00065,.001,.0022],OVERCAST:Rgb=[.98,.99,1.02];
/** How much of the sun's own light the sky gives up away from it, by channel: most of the red, little of the blue. */
const SUNSIDE:Rgb=[.68,.32,.06];
/** How much the twilight band is lifted away from a low sun. */
const TWILIGHT_LIFT=2.1;

/**
 * Many rays through one sky. Solar transmission, daylight and the scattering coefficients are
 * common to every ray. A whole row of the sky table also shares one elevation and optical depth.
 * Keep the order of the products and sums so the reflection cube rounds to the same half floats.
 */
export function skySampler(sun:Vec3Like,turbidity=1,overcast=0){
 const {x,y,z}=sun,light=sunTransmittance(y,turbidity),k=MIE*turbidity,day=daylight(y);
 // Multiple scattering whitens the light that lights the sky while the sun is up; the
 // single-scattering colour is kept for the glow around the sun and for low suns.
 const luma=light[0]*.3+light[1]*.55+light[2]*.15,white=Math.min(1,Math.max(0,(y-.05)/.3))*.85;
 const lowSun=Math.min(1,Math.max(0,(y+.08)/.12))*(1-Math.min(1,Math.max(0,(y-.15)/.25)));
 const twilight=Math.max(0,Math.min(1,(y+.18)/.18))*(1-day),clear=(1-overcast)**2.5;
 const beta:Rgb=[0,0,0],ray:Rgb=[0,0,0],mie:Rgb=[0,0,0],optical:Rgb=[0,0,0];
 for(let i=0;i<3;i++){
  beta[i]=RAYLEIGH[i]!+k;
  ray[i]=(light[i]!+(luma-light[i]!)*white)*RAYLEIGH[i]!;
  mie[i]=light[i]!*k;
 }
 let height=-1,root=0,grey=0;
 return (dir:Vec3Like,out:Rgb=[0,0,0]):Rgb=>{
  const up=Math.max(.002,dir.y),cos=dir.x*x+dir.y*y+dir.z*z;
  if(up!==height){
   height=up;root=Math.sqrt(up);const mass=airMass(up);
   for(let i=0;i<3;i++)optical[i]=1-Math.exp(-beta[i]!*mass*1.6);
   grey=(.32+.28*up)*Math.max(.0025,day)*(.9+.1*light[0]);
  }
  const pr=rayleighPhase(cos),pm=miePhase(cos);
  // A low sun lights the sky round itself warmly, but Rayleigh scatters its reddened light the same way in every
  // direction. What the rest of the sky shows is the cool light of many scatterings: the sun's red is kept near it,
  // and the blue of the twilight band is lifted away from it.
  const aside=lowSun*(1-Math.max(0,cos)**2);
  for(let i=0;i<3;i++){
   const scattered=(ray[i]!*pr+mie[i]!*pm)/beta[i]!*optical[i]!*9*TINT[i]!*(1-aside*SUNSIDE[i]!);
   // Ozone and multiple scattering keep the zenith blue at sunset, above a twilight band.
   const blue=scattered*(1-lowSun*OZONE[i]!)+lowSun*ZENITH[i]!*root;
   let c=blue*day+NIGHT[i]!+twilight*TWILIGHT[i]!*(1-up)*(1+aside*TWILIGHT_LIFT);
   if(dir.y<0)c*=1-Math.min(1,-dir.y*6)*.55;
   if(overcast>0)c=c*clear+grey*OVERCAST[i]!*(1-clear);
   out[i]=c;
  }
  return out;
 };
}

/** Average horizon colour all around (the colour distant land fades into). */
export function horizonHaze(sun:Vec3Like,turbidity=1,overcast=0):Rgb{
 const out:Rgb=[0,0,0],c:Rgb=[0,0,0],sample=skySampler(sun,turbidity,overcast),n=12;
 for(let i=0;i<n;i++){const a=i/n*Math.PI*2;sample({x:Math.cos(a)*.9995,y:.03,z:Math.sin(a)*.9995},c);for(let j=0;j<3;j++)out[j]=out[j]!+c[j]!/n;}
 return out;
}

/** Where the moon stands: full, and so across the sky from the sun, though never lower than 14 degrees. */
export function moonDirection(sun:Vec3Like):Vec3Like{
 const x=-sun.x*.94,y=Math.max(.25,-sun.y),z=-sun.z*.94+.1,length=Math.hypot(x,y,z);return {x:x/length,y:y/length,z:z/length};
}
/** Height of the sun (sine) under which the moon lights the land. */
export const MOONRISE=-.02;
/** Colour and strength of the direct sun on the ground. */
export function sunLight(sun:Vec3Like,turbidity=1,overcast=0):{colour:Rgb;intensity:number}{
 const t=sunTransmittance(sun.y,turbidity),peak=Math.max(t[0],t[1],t[2],1e-4);
 const above=Math.min(1,Math.max(0,(sun.y+0.02)/0.12));
 // Light scattered once more on its long way keeps a setting sun a warm gold: the path straight through alone would leave pure red.
 const warm=(v:number,least:number)=>least+(1-least)*v/peak;
 return {colour:[1,warm(t[1],.4),warm(t[2],.155)],intensity:2.6*above*Math.pow(peak,0.6)*Math.pow(1-Math.min(1,overcast),1.4)};
}

/** Linear to display (sRGB-like gamma) after a simple filmic shoulder; used where no post-processing runs. */
export function toDisplay(c:Rgb,exposure=1):Rgb{
 return c.map(v=>{const x=Math.max(0,v*exposure),y=(x*(2.51*x+0.03))/(x*(2.43*x+0.59)+0.14);return Math.pow(Math.min(1,y),1/2.2);}) as Rgb;
}
