import {expect,it} from 'vitest';
import {raceWorld} from './support/ground-tiles';
import {crossSection,INSIDE_SHOULDER_M,OUTSIDE_SHOULDER_M} from '../src/world/carriageway';
import {oppositeAt} from '../src/world/medians';
import {buildStructureTile,cableSupportedSpanAt,signatureBridgesFor} from '../src/world/highway-structures';
import {linkPlans,sharedCollectorOuterPoint,sharedCollectorRowAt} from '../src/world/road-links';
import {THIN_LINE_U} from '../src/world/thin-members';
import {ROAD_SURFACE_RISE_M} from '../src/world/road-surface';

it('draws three through lanes and two collectors on each Port Mann deck, with outer stays at the collector edge',async()=>{
 const world=await raceWorld(),r=world.sections[0]!.world.route,bridge=signatureBridgesFor(r).find(b=>b.kind==='cable-stayed')!;
 const links=linkPlans(r,bridge.fromM,bridge.toM).flatMap(g=>g.links).filter(l=>l.spec.sharedDeck?.length);
 expect(links.length).toBe(2);
 const source=links.map(l=>l.spec.sharedDeck);expect(source.every(a=>a?.length===1)).toBe(true);
 const errors:unknown[]=[];let lanes=0;
 for(let s=bridge.towersM[0]!;s<=bridge.towersM[1]!;s+=10){
  const p=r.sample(s),c=crossSection(p.width),w=oppositeAt(r,s,p.width);expect(c.lanes).toBe(3);
  for(const side of [-1,1] as const){
   const edge=sharedCollectorOuterPoint(r,s,side);if(!edge){errors.push({s,side,why:'missing collector'});continue;}
   const q=r.project(edge[0],edge[2],s,30),expected=side===1?c.vergeRightM:w.vergeOuterM;
   expect((q.lateral-expected)*side).toBeGreaterThan(8);expect((q.lateral-expected)*side).toBeLessThan(13);
   lanes+=5;
  }
 }
 let cables=0,outer=0,lowest=Infinity,worst:unknown;
 for(const tower of bridge.towersM){
  const mesh=buildStructureTile({route:r,anchor:{x:0,y:0,z:0},interval:[tower-1,tower+1]}).steel,p=mesh.positions;
  const ends=Array.from({length:p.length/12},(_,i)=>4*i).filter(i=>mesh.uvs[2*i]!<THIN_LINE_U);
  const centre=(i:number)=>({x:(p[3*i]!+p[3*i+3]!+p[3*i+6]!+p[3*i+9]!)/4,y:(p[3*i+1]!+p[3*i+4]!+p[3*i+7]!+p[3*i+10]!)/4,z:(p[3*i+2]!+p[3*i+5]!+p[3*i+8]!+p[3*i+11]!)/4});
  for(let i=0;i<ends.length;i+=2){
   const a=centre(ends[i]!),b=centre(ends[i+1]!),at=r.project(b.x,b.z,tower,300),c=crossSection(at.sample.width),w=oppositeAt(r,at.chainage,at.sample.width);
   if(at.lateral>c.vergeRightM+2||at.lateral<w.vergeOuterM-2){
    const edge=sharedCollectorOuterPoint(r,at.chainage,at.lateral>0?1:-1);
    if(!edge||Math.hypot(edge[0]-b.x,edge[1]-b.y,edge[2]-b.z)>.8)errors.push({s:at.chainage,why:'anchor misses collector edge',b,edge});
    outer++;
   }
   for(let k=0;k<=100;k++){
    const t=k/100,x=a.x+(b.x-a.x)*t,z=a.z+(b.z-a.z)*t,y=a.y+(b.y-a.y)*t,q=r.project(x,z,tower+(at.chainage-tower)*t,40),east=crossSection(q.sample.width),west=oppositeAt(r,q.chainage,q.sample.width);
    const inMain=q.lateral>=east.leftEdgeM&&q.lateral<=east.rightEdgeM||q.lateral>=west.pavedOuterM+OUTSIDE_SHOULDER_M&&q.lateral<=west.pavedInnerM-INSIDE_SHOULDER_M;
    if(inMain&&y-q.sample.y-ROAD_SURFACE_RISE_M-.12<lowest){lowest=y-q.sample.y-ROAD_SURFACE_RISE_M-.12;worst={kind:"main",tower,t,at:at.chainage,by:b.y,ay:a.y,s:q.chainage,l:q.lateral,lowest};}
    // The exact fitted collector row includes its local crossfall; compare
    // only at the matching station, including both painted lane edges.
    if(y-q.sample.y<9)for(const side of [-1,1] as const){const row=sharedCollectorRowAt(r,q.chainage,side);if(!row||!row.bridge)continue;const l=(x-row.x)*row.nx+(z-row.z)*row.nz,roadY=row.y+row.tilt*l;if(l>=row.laneLeft&&l<=row.laneRight&&y-roadY-.12<lowest){lowest=y-roadY-.12;worst={kind:'collector',side,tower,t,at:at.chainage,s:q.chainage,l,lo:row.laneLeft,hi:row.laneRight,relY:y-roadY,lowest};}}
   }
   cables++;
  }
 }
 console.log({lanes,cables,outer,lowest,worst,errors});expect(errors).toEqual([]);expect(cables).toBe(288);expect(outer).toBe(144);expect(lowest).toBeGreaterThan(4.8);
 expect(cableSupportedSpanAt(r,(bridge.towersM[0]!+bridge.towersM[1]!)/2)).toBe(true);
},60000);
