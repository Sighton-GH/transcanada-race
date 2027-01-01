import {expect,it} from 'vitest';
import {raceWorld} from './support/ground-tiles';
import {crossSection,INSIDE_SHOULDER_M,OUTSIDE_SHOULDER_M} from '../src/world/carriageway';
import {oppositeAt} from '../src/world/medians';
import {buildStructureTile,cableSupportedSpanAt,signatureBridgesFor} from '../src/world/highway-structures';
import {linkPlans,linkPavementAt,linkPoint,sharedCollectorOuterPoint,sharedCollectorRowAt} from '../src/world/road-links';
import {THIN_LINE_U} from '../src/world/thin-members';
import {ROAD_SURFACE_RISE_M} from '../src/world/road-surface';

it('draws three through lanes and two collectors on each Port Mann deck, with outer stays at the collector edge',async()=>{
 const world=await raceWorld(),r=world.sections[0]!.world.route,bridge=signatureBridgesFor(r).find(b=>b.kind==='cable-stayed')!;
 const links=linkPlans(r,bridge.fromM,bridge.toM).flatMap(g=>g.links).filter(l=>l.spec.sharedDeck?.length&&l.spec.kind!=='path');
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
 let cables=0,outer=0,lowest=Infinity,worst:unknown;const pathConflicts:unknown[]=[];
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
    if(y-q.sample.y<5&&q.lateral<west.pavedOuterM){
     for(const hit of linkPavementAt(r,x,z,q.chainage,.25))if(hit.plan.spec.sharedDeckPath&&hit.o>=hit.row.laneLeft-.12&&hit.o<=hit.row.laneRight+.12&&y-hit.y<2.5)pathConflicts.push({s:q.chainage,l:hit.o,clearance:y-hit.y});
    }
    // The exact fitted collector row includes its local crossfall; compare
    // only at the matching station, including both painted lane edges.
    if(y-q.sample.y<9)for(const side of [-1,1] as const){const row=sharedCollectorRowAt(r,q.chainage,side);if(!row||!row.bridge)continue;const l=(x-row.x)*row.nx+(z-row.z)*row.nz,roadY=row.y+row.tilt*l;if(l>=row.laneLeft&&l<=row.laneRight&&y-roadY-.12<lowest){lowest=y-roadY-.12;worst={kind:'collector',side,tower,t,at:at.chainage,s:q.chainage,l,lo:row.laneLeft,hi:row.laneRight,relY:y-roadY,lowest};}}
   }
   cables++;
  }
 }
 console.log({lanes,cables,outer,lowest,worst,errors});expect(errors).toEqual([]);expect(cables).toBe(288);expect(outer).toBe(144);expect(lowest).toBeGreaterThan(4.8);expect(pathConflicts).toEqual([]);
 expect(cableSupportedSpanAt(r,(bridge.towersM[0]!+bridge.towersM[1]!)/2)).toBe(true);
},60000);


it('keeps the mapped barrier-separated Port Mann path continuous, with 3m free between the cable zone and outer side',async()=>{
 const world=await raceWorld(),r=world.sections[0]!.world.route,bridge=signatureBridgesFor(r).find(b=>b.kind==='cable-stayed')!;
 const links=linkPlans(r,bridge.fromM-300,bridge.toM+800).flatMap(g=>g.links),paths=links.filter(l=>l.spec.sharedDeckPath);
 expect(paths).toHaveLength(1);const path=paths[0]!;
 expect(path.spec.name).toBe('Port Mann Bridge Multi-use path');const span=path.spec.sharedDeck?.[0];expect(span).toBeDefined();expect(span![1]-span![0]).toBeGreaterThan(2000);
 const deck=path.rows.filter(row=>row.s>=bridge.fromM+40&&row.s<=bridge.toM-40);
 expect(deck.length).toBeGreaterThan(380);expect(path.grade).toBeLessThanOrEqual(.1);
 const problems:unknown[]=[];
 for(const row of deck){
  if(!row.bridge||row.hideAll||row.sharedPathInner===undefined){problems.push({s:row.s,why:'missing deck or separator'});continue;}
  const host=sharedCollectorRowAt(r,row.s,-1);if(!host){problems.push({s:row.s,why:'missing adjacent roadway'});continue;}
  const f=r.sample(row.s),side=(x:number,z:number)=>(x-f.x)*Math.cos(f.heading)-(z-f.z)*Math.sin(f.heading);
  const roadOuter=Math.min(side(host.x+host.nx*host.left,host.z+host.nz*host.left),side(host.x+host.nx*host.right,host.z+host.nz*host.right));
  const laneInner=Math.max(...[row.laneLeft,row.laneRight].map(o=>side(row.x+row.nx*o,row.z+row.nz*o))),outer=Math.min(...[row.left,row.right].map(o=>side(row.x+row.nx*o,row.z+row.nz*o)));
  if(roadOuter-laneInner<1.45||Math.abs(roadOuter-outer-5)>.25||Math.abs(row.laneRight-row.laneLeft-3)>.001||Math.abs(row.y-host.y)>.12)problems.push({s:row.s,why:'cross-section',laneClear:roadOuter-laneInner,total:roadOuter-outer,dy:row.y-host.y});
 }
 for(const [i,row] of path.rows.entries()){
  if(row.hideAll&&i===path.rows.length-1)continue; // shared access kerb at the final source node
  for(const o of [row.laneLeft,0,row.laneRight]){const [x,y,z]=linkPoint(row,o);
   for(const hit of linkPavementAt(r,x,z,row.s,.04))if((hit.plan.spec.kind==='road'||hit.plan.spec.kind==='ramp')&&Math.abs(hit.y-y)<2.1)problems.push({s:row.s,why:'vehicle pavement in path',host:hit.plan.spec.id});
  }
 }
 const access=links.find(l=>l.spec.id===path.spec.endsOn&&l.spec.kind==='path');expect(access).toBeDefined();const end=path.rows.at(-1)!,tip=access!.rows.at(-1)!;expect(Math.hypot(end.x-tip.x,end.z-tip.z)).toBeLessThan(.05);expect(Math.abs(end.y-tip.y)).toBeLessThan(.1);
 console.log({rows:path.rows.length,deck:deck.length,grade:path.grade,problems});expect(problems).toEqual([]);
},60000);
