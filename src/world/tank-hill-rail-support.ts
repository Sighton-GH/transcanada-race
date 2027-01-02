import {TANK_HILL} from './generated/tank-hill';
import type {WorldRoute} from './route';
import type {Vec3} from './geodesy';
import {FACE,type ThingBuilder,type Rgb} from './land-things';
import {CAR_REACH_M} from './solid-land';
import type {Ground} from './land-wires';
const rows=TANK_HILL.railBed,from=TANK_HILL.railSupportFromM;
const bounds=[Math.min(...rows.map(p=>p[0]))-2,Math.max(...rows.map(p=>p[0]))+2,Math.min(...rows.map(p=>p[1]))-2,Math.max(...rows.map(p=>p[1]))+2] as const;
export function tankHillRailProfile(route:WorldRoute|undefined,x:number,z:number):{offsetM:number;y:number}|undefined{
 if(route?.id!==TANK_HILL.routeId||!route.data.tankHillModel||x<bounds[0]||x>bounds[1]||z<bounds[2]||z>bounds[3])return;
 let best=1.2,result:ReturnType<typeof tankHillRailProfile>=undefined;
 for(let i=1;i<rows.length;i++){
  const a=rows[i-1]!,b=rows[i]!,dx=b[0]-a[0],dz=b[1]-a[1],t=Math.max(0,Math.min(1,((x-a[0])*dx+(z-a[1])*dz)/(dx*dx+dz*dz||1))),d=Math.hypot(x-a[0]-dx*t,z-a[1]-dz*t);
  if(d<best){best=d;result={offsetM:from+4*(i-1+t),y:a[2]+(b[2]-a[2])*t};}
 }
 return result;
}
export const tankHillRailOpening=(d:number)=>TANK_HILL.railCulverts.some(c=>d>=c.opening[0]-.15&&d<=c.opening[1]+.15);
function at(d:number):Vec3&{dx:number;dz:number}{
 const t=Math.max(0,Math.min(rows.length-1,(d-from)/4)),i=Math.min(rows.length-2,Math.floor(t)),a=rows[i]!,b=rows[i+1]!,u=t-i,dx=b[0]-a[0],dz=b[1]-a[1],l=Math.hypot(dx,dz)||1;
 return {x:a[0]+dx*u,y:a[2]+(b[2]-a[2])*u,z:a[1]+dz*u,dx:dx/l,dz:dz/l};
}
const CONCRETE:Rgb=[156,154,144],HALF=2.05,DEPTH=.65;
type Corner=readonly [number,number,number];
/** The packed brook geometry and actual water cut are retained. Where that
 * cut drops below the fitted railway, a short modelled ballast-bearing
 * concrete deck spans the source opening. This is not a surveyed culvert
 * detail; the exact source channel and measured approach grade are retained. */
export function drawTankHillRailCulverts(route:WorldRoute|undefined,interval:readonly [number,number]|undefined,anchor:Readonly<Vec3>,ground:Ground,beyondVerge:(x:number,z:number)=>number,out:ThingBuilder):void{
 if(route?.id!==TANK_HILL.routeId||!route.data.tankHillModel||interval&&(interval[1]<TANK_HILL.scope[0]-500||interval[0]>TANK_HILL.scope[1]+500))return;
 for(const culvert of TANK_HILL.railCulverts){
  const [lo,hi]=culvert.opening,m=at((lo+hi)/2),s=route.project(m.x,m.z,TANK_HILL.railCrossingM,1500).chainage;
  if(interval&&(s<interval[0]||s>=interval[1]))continue;
  // A source stream already supported beneath retained ground is not dug
  // out merely to make a decorative bridge. Only bridge real mesh gaps.
  let gap=0;
  for(let d=lo;d<=hi;d+=.5){const p=at(d),g=ground(p.x,p.z);if(g!==undefined)gap=Math.max(gap,p.y-anchor.y-g);}
  if(gap<.55)continue;
  const firm=beyondVerge(m.x,m.z)<CAR_REACH_M;
  out.begin(m.x-anchor.x,m.z-anchor.z,false,firm);
  const finishDeck=out.overhang();
  const edge=(p:ReturnType<typeof at>,side:number,drop:number):Corner=>[p.x-anchor.x+p.dz*side*HALF,p.y-anchor.y+.1-drop,p.z-anchor.z-p.dx*side*HALF];
  const count=Math.max(1,Math.ceil((hi-lo)/2));
  for(let i=0;i<count;i++){
   const a=at(lo+(hi-lo)*i/count),b=at(lo+(hi-lo)*(i+1)/count),al=edge(a,-1,0),ar=edge(a,1,0),bl=edge(b,-1,0),br=edge(b,1,0),adl=edge(a,-1,DEPTH),adr=edge(a,1,DEPTH),bdl=edge(b,-1,DEPTH),bdr=edge(b,1,DEPTH);
   out.face([al,bl,br,ar],CONCRETE);out.face([adl,adr,bdr,bdl],CONCRETE);
   out.face([adl,bdl,bl,al],CONCRETE);out.face([adr,ar,br,bdr],CONCRETE);
   if(i===0)out.face([al,ar,adr,adl],CONCRETE);if(i===count-1)out.face([bl,bdl,bdr,br],CONCRETE);
   if(firm){const x=(a.x+b.x)/2-anchor.x,z=(a.z+b.z)/2-anchor.z,y=Math.min(a.y,b.y)-anchor.y+.1-DEPTH,d=Math.hypot(b.x-a.x,b.z-a.z);out.solid(x,y,z,d/2,HALF,DEPTH+Math.abs(a.y-b.y),.025,Math.atan2(b.z-a.z,b.x-a.x));}
  }
  finishDeck();
  // Put abutments outside the channel. A slab ending into a grounded
  // formation already has its footing; no unnecessary barrier in water.
  for(const d of [lo,hi]){
   const p=at(d+(d===lo?-.45:.45)),g=ground(p.x,p.z);if(g===undefined)continue;
   const h=p.y-anchor.y+.1-g;if(h<=.12)continue;
   const x=p.x-anchor.x,z=p.z-anchor.z,angle=Math.atan2(p.dz,p.dx);
   out.box(x,g,z,.9,2*HALF,h,angle,CONCRETE,CONCRETE,FACE.plain,0,0,.45);
   if(firm)out.solid(x,g,z,.45,HALF,h,.45,angle);
  }
 }
}
