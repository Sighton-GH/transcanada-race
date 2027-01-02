/** Published BC12 Lytton Railway Underpass clearance, CVRT location 436.
 * The two mapped rails cross Main Street (BC LKI structure 2177).
 * Use the fitted road surface and the existing modeled girder thickness to
 * reconstruct the clearance, not an invented surveyed absolute rail height.
 */
import type { WorldRoute } from './route';
import { linkPavementAt } from './road-links';

export const LYTTON_CLEARANCE = { westM:5.25, eastM:5.16, widthM:10.37, girderDepthM:2.3 } as const;
const ROUTE='hwy1-hope-cache-creek-dev-v1', CHAINAGE=107944;
const BRIDGES=[
  [[50.2270364,-121.5806893],[50.2273813,-121.5806792]], // OSM 62209438 v10
  [[50.2270327,-121.5806257],[50.2273839,-121.5806151]], // OSM 1347252583 v1
] as const;
const APPROACH_GRADE=.025, APPROACH_FULL=145, APPROACH_END=215;
const smooth=(v:number)=>{const t=Math.max(0,Math.min(1,v));return t*t*(3-2*t);};

export interface LyttonRailClearance {
  height(x:number,z:number,base:number):number;
  bridge(x:number,z:number):boolean;
  opening(x:number,z:number):boolean;
  abutment(x:number,z:number):boolean;
}
export function lyttonRailClearance(route:WorldRoute,terrainHeight:(x:number,z:number)=>number|undefined):LyttonRailClearance|undefined {
  if(route.id!==ROUTE)return;
  const frame=route.frame,height=route.sample(CHAINAGE).height;
  const tracks=BRIDGES.map(([a,b])=>[frame.toLocal({lat:a[0],lon:a[1],height}),frame.toLocal({lat:b[0],lon:b[1],height})] as const);
  const [a,b]=tracks[0]!,dx=b.x-a.x,dz=b.z-a.z,length=Math.hypot(dx,dz),ux=dx/length,uz=dz/length;
  const cx=(a.x+b.x)/2,cz=(a.z+b.z)/2;
  const place=(x:number,z:number)=>({along:(x-cx)*ux+(z-cz)*uz,cross:Math.abs((x-cx)*uz-(z-cz)*ux)});
  const road=(x:number,z:number,margin=0)=>linkPavementAt(route,x,z,CHAINAGE,margin).filter(h=>h.plan.spec.id==='c174.0'&&h.plan.spec.name==='Main Street');
  // Sample across both mapped bridge footprints. Main Street's fitted grade
  // and crossfall remain unchanged. The east/west values are not guessed.
  let level=-Infinity;
  for(const [p,q] of tracks){
    const reach=Math.hypot(q.x-p.x,q.z-p.z),n=Math.ceil(reach/.5);
    for(let i=0;i<=n;i++)for(const offset of [-1.3,0,1.3]){
      const t=i/n,x=p.x+(q.x-p.x)*t+uz*offset,z=p.z+(q.z-p.z)*t-ux*offset;
      const hits=linkPavementAt(route,x,z,CHAINAGE);
      if(hits.some(hit=>hit.plan.spec.kind==='rail'))return; // A future modeled rail-deck link owns its own geometry.
      for(const hit of hits)if(hit.plan.spec.id==='c174.0'&&hit.plan.spec.name==='Main Street')level=Math.max(level,hit.y+(hit.o>=0?LYTTON_CLEARANCE.westM:LYTTON_CLEARANCE.eastM)+LYTTON_CLEARANCE.girderDepthM+.08);
    }
  }
  if(!Number.isFinite(level))return; // Do not place a speculative deck if the named road has changed.
  const half=length/2+1;
  const bridge=(x:number,z:number)=>{const p=place(x,z);return p.cross<7.2&&Math.abs(p.along)<=half+2;};
  // Fit gentle modeled approaches to the existing ground at the far ends.
  // Neither this grade nor the existing girder depth is a surveyed rail profile.
  const approachSlope=(side:number)=>{
    const reach=half+APPROACH_END,ends=tracks.map(([p,q])=>{
      const center=side<0?p:q,off=reach-half;
      return terrainHeight(center.x+ux*off*side,center.z+uz*off*side);
    }).filter((h):h is number=>h!==undefined&&Number.isFinite(h));
    const end=ends.length?ends.reduce((sum,h)=>sum+h,0)/ends.length:level;
    return Math.max(-APPROACH_GRADE,Math.min(APPROACH_GRADE,(end-level)/APPROACH_END));
  };
  const south=approachSlope(-1),north=approachSlope(1);
  return {
    height(x,z,base){
      const p=place(x,z),distance=Math.max(0,Math.abs(p.along)-half);
      if(p.cross>=7.2||distance>=APPROACH_END)return base;
      const aim=level+(p.along<0?south:north)*distance;
      return base+(aim-base)*smooth((APPROACH_END-distance)/(APPROACH_END-APPROACH_FULL));
    },
    bridge,
    // A generic pier has up to 2.1 m half-width; keep the entire base outside
    // the measured opening, not merely its centre off the fitted pavement.
    opening(x,z){return bridge(x,z)&&road(x,z,3.2).length>0;},
    // Source endpoints (not a tile or run boundary) anchor the modeled deck.
    // Retain the published road opening if a mapped endpoint falls within it.
    abutment(x,z){return tracks.some(line=>line.some(p=>Math.hypot(x-p.x,z-p.z)<1.25))&&road(x,z,3.2).length===0;},
  };
}
