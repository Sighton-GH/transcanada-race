/**
 * Where the tunnels are, for the light: short straight pieces of every bore, with its lining. SceneLight keeps the sun
 * and the sky out of them and lights them with their own lamps (TUNNEL_LAMPS); surface-look.ts faces their walls.
 *
 * The places are the route's own tunnel stations. What hangs in each is modelled: tiles, two unbroken rows and way-out
 * signs in the Cassiar Tunnel, sodium lamps every 14 m in the Fraser Canyon, sparse ones in the mountain snow sheds.
 */
import {passRoute,sheds} from '../../world/generated/pass-structures';
import {closedSnowShed,slattedSnowShed} from '../../world/snow-shed-design';
import {crossSection,UNDIVIDED_SHOULDER_M} from '../../world/carriageway';
import {coveredSpans,TUNNEL_CEILING_M} from '../../world/highway-structures';
import {oppositeAt} from '../../world/medians';
import {ROAD_SURFACE_RISE_M} from '../../world/road-surface';
import {tunnelSpans,TUNNEL_CROWN_M} from '../../world/tunnel-lining';
import type {WorldRoute} from '../../world/route';
import {TUNNEL_CAPACITY,TUNNEL_LAMPS,type TunnelLining,type TunnelPiece} from './scene-light';

/** The snow sheds stand east of this meridian (Rogers Pass and beyond), the road tunnels west of it. */
const SHEDS_EAST_OF=-119;
/** A shorter roof over a divided road (the wildlife overpasses near Banff) has daylight from end to end. */
const LAMPS_FROM_M=100;
/** A bend is followed to within this, metres; no piece is longer than LONGEST_M. */
const OFF_LINE_M=.12,STEP_M=5,LONGEST_M=60;
interface Point {readonly x:number;readonly y:number;readonly z:number;readonly s:number}
/** The bend between two points of a line, drawn as few straight pieces as stay on it. */
function straighten(line:readonly Point[]):Point[]{
 const out=[line[0]!];let from=0;
 for(let to=2;to<line.length;to++){
  const a=line[from]!,b=line[to]!,dx=b.x-a.x,dy=b.y-a.y,dz=b.z-a.z,long=Math.hypot(dx,dz)||1;let off=0;
  for(let i=from+1;i<to;i++){const p=line[i]!,t=((p.x-a.x)*dx+(p.z-a.z)*dz)/(long*long);off=Math.max(off,Math.hypot(p.x-a.x-dx*t,p.z-a.z-dz*t),Math.abs(p.y-a.y-dy*t));}
  if(off>OFF_LINE_M||long>LONGEST_M){from=to-1;out.push(line[from]!);}
 }
 out.push(line.at(-1)!);return out;
}
/** The snow gallery that starts at `from`, on the pass's own leg or on the joined route. */
function galleryAt(route:WorldRoute,from:number){
 const section=route.sections?.length?route.sectionAt(from):undefined;
 return (section?.route.id??route.id)===passRoute?sheds.find(d=>Math.abs(d.from+(section?.offsetM??0)-from)<.5):undefined;
}
export function tunnelPieces(route:WorldRoute):TunnelPiece[]{
 const pieces:TunnelPiece[]=[];
 // The lined two-way tunnels, and a covered stretch of divided road long enough to need lamps: the joined race route lists the two apart.
 const lined=route.id===passRoute?sheds.map(d=>[d.from,d.to] as const):tunnelSpans(route),covered=coveredSpans(route).filter(([a,b])=>b-a>LAMPS_FROM_M&&!lined.some(([c,d])=>a<d&&b>c));
 for(const [a,b] of [...lined,...covered].sort((p,q)=>p[0]-q[0])){
  // Where the highway keeps both directions through a tunnel it is the twin box of the Cassiar Tunnel (highway-structures.ts).
  if(b-a<8)continue;const divided=route.hasOppositeCarriageway((a+b)/2),gallery=galleryAt(route,a),twin=divided&&!gallery,lining:TunnelLining=twin?'tiled':route.sample((a+b)/2).lon>SHEDS_EAST_OF?'shed':'canyon';
  // The bores: from the wall on the left to the one on the right, metres from the route's line.
  const bores=(s:number):(readonly [number,number])[]=>{const p=route.sample(s);
   // One gallery roof covers both directions of a divided road (snow-sheds.ts).
   if(gallery&&divided)return [[oppositeAt(route,s,p.width).vergeOuterM-1,crossSection(p.width).vergeRightM+1]];
   if(!twin){const half=p.width/2+UNDIVIDED_SHOULDER_M;return [[-half,half]];}const c=crossSection(p.width),o=oppositeAt(route,s,p.width);return [[c.pavedLeftM-.1,c.vergeRightM+.2],[o.vergeOuterM-.2,o.pavedInnerM+.1]];};
  bores(a).forEach((_,k)=>{
   const steps=Math.max(1,Math.round((b-a)/STEP_M)),line:Point[]=[];let half=0;
   for(let i=0;i<=steps;i++){const s=a+(b-a)*i/steps,p=route.sample(s),[l,r]=bores(s)[k]!,mid=(l+r)/2;half=Math.max(half,Math.abs(r-l)/2);line.push({x:p.x+Math.cos(p.heading)*mid,y:p.y+ROAD_SURFACE_RISE_M,z:p.z-Math.sin(p.heading)*mid,s:s-a});}
   const kept=straighten(line);
   for(let i=1;i<kept.length;i++){const p=kept[i-1]!,q=kept[i]!;pieces.push({ax:p.x,ay:p.y,az:p.z,bx:q.x,by:q.y,bz:q.z,halfWidthM:half,heightM:gallery?6.35:twin?TUNNEL_CEILING_M:TUNNEL_CROWN_M,from:p.s,to:q.s,length:b-a,lining,...(gallery?{openSide:closedSnowShed(gallery.ids)?0:gallery.open,slatted:slattedSnowShed(gallery.ids)}:{})});}
  });
 }
 return pieces;
}
export class Tunnels {
 private readonly all:readonly TunnelPiece[];
 constructor(route:WorldRoute){this.all=tunnelPieces(route);}
 /** The pieces nearest a point of the route's frame, moved into the scene (which stands `origin` away from it). */
 near(at:{readonly x:number;readonly z:number},origin:{readonly x:number;readonly y:number;readonly z:number},withinM=900):TunnelPiece[]{
  const list:{p:TunnelPiece;d:number}[]=[];
  for(const p of this.all){const d=Math.hypot((p.ax+p.bx)/2-at.x,(p.az+p.bz)/2-at.z);if(d<withinM)list.push({p,d});}
  if(!list.length)return [];
  return list.sort((a,b)=>a.d-b.d).slice(0,TUNNEL_CAPACITY).map(({p})=>({...p,ax:p.ax-origin.x,ay:p.ay-origin.y,az:p.az-origin.z,bx:p.bx-origin.x,by:p.by-origin.y,bz:p.bz-origin.z}));
 }
}
/** How open to the sky a point is (1 outside), and the light of a tunnel's lamps on the road there. What the shader works out (scene-light.ts), for the eye. */
export function tunnelLightAt(pieces:readonly TunnelPiece[],x:number,y:number,z:number):{open:number;lamps:number}{
 let open=1,lamps=0;
 for(const p of pieces){
  const dx=p.bx-p.ax,dz=p.bz-p.az,t=((x-p.ax)*dx+(z-p.az)*dz)/Math.max(.01,dx*dx+dz*dz);if(t<0||t>1)continue;
  const up=y-(p.ay+(p.by-p.ay)*t),side=Math.hypot(x-p.ax-dx*t,z-p.az-dz*t);if(side>p.halfWidthM||up<-1.5||up>p.heightM)continue;
  const along=p.from+(p.to-p.from)*t,inside=Math.max(0,Math.min(along,p.length-along)),row=TUNNEL_LAMPS[p.lining];
  let sky=Math.exp(-inside*.11);
  if(p.lining==='shed'&&p.openSide!==0){
   const across=((x-p.ax)*dz-(z-p.az)*dx)*(p.openSide??-1)/Math.hypot(dx,p.by-p.ay,dz);
   const phase=(along-.4)*Math.ceil(p.length/8)/p.length;
   const smooth=(v:number)=>{const u=Math.min(1,Math.max(0,v));return u*u*(3-2*u);};
   const aperture=smooth((Math.abs(phase-Math.round(phase))-.05)/.14);
   sky=Math.max(sky,smooth((across/p.halfWidthM-.06)/.92)*(.18+.56*aperture)*(p.slatted?.55:1));
  }
  open=Math.min(open,sky);lamps=Math.max(lamps,row.power*(3.2/(row.heightM*row.gapM)+.021));
 }
 return {open,lamps};
}
