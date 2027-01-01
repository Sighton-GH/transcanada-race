import {expect,it} from 'vitest';
import {raceWorld,drawnTiles} from './support/ground-tiles';
import {SurfaceSampler} from '../src/world/surface-sampler';
import {placed} from './support/link-clearance';
import {linkPlans,highwaySide,groupIndex,rowsInTheWay,linkPoint} from '../src/world/road-links';
import {COLLECTOR_V13_IDS,collectorV13Rows} from '../src/world/port-collector-v13-rows';

it('fits the directional Port Mann collectors continuously before the restricted emergency service loop',async()=>{
 const r=(await raceWorld()).sections[0]!.world.route,group=linkPlans(r,46500,46850).find(g=>g.spec.id==='44-45279')!,index=groupIndex(group);
 const service=group.links.find(l=>l.spec.id==='c565')!;
 expect(service.spec).toMatchObject({restrictedAccess:true,startsOn:'r303',endsOn:'r310'});
 expect(group.links.some(l=>['r320','r311'].includes(l.spec.id))).toBe(false);
 expect(COLLECTOR_V13_IDS).toHaveLength(54);expect(COLLECTOR_V13_IDS.reduce((n,id)=>n+collectorV13Rows(id).length,0)).toBe(7007);
 for(const id of ['r303','r310']){
  const link=group.links.find(l=>l.spec.id===id)!;
  expect(link.spec.sharedDeck).toHaveLength(1);
  expect(link.rows.length).toBeGreaterThan(900);
  let grade=0,shared=0,junction=0;
  for(let i=1;i<link.rows.length;i++){
   const row=link.rows[i]!,prior=link.rows[i-1]!;
   if(row.s>=46590&&row.s<=46740)grade=Math.max(grade,Math.abs(row.y-prior.y)/Math.max(.1,Math.hypot(row.x-prior.x,row.z-prior.z)));
   if(link.spec.sharedDeck!.some(([a,b])=>row.s>=a&&row.s<=b)){
    const f=r.sample(row.s),side=(row.x-f.x)*Math.cos(f.heading)-(row.z-f.z)*Math.sin(f.heading)>=0?1:-1;
    expect(Math.abs(row.y-highwaySide(r,row.s,side).height)).toBeLessThan(.035);shared++;
   }
   if(id==='r310'&&row.s>=46650&&row.s<=46735)for(const o of [row.left,row.laneLeft+.05,0,row.laneRight-.05,row.right]){
    for(const hit of index.at(row.x+row.nx*o,row.z+row.nz*o,.3,link).filter(h=>h.plan===service)){
     expect(Math.abs(row.y+row.tilt*o-hit.y)).toBeLessThan(.09);junction++;
    }
   }
  }
  expect(grade).toBeLessThan(.055);expect(shared).toBeGreaterThan(300);
  if(id==='r310')expect(junction).toBeGreaterThan(15);
  expect(rowsInTheWay(r,link)).toHaveLength(0);
 }
 expect(service.grade).toBeLessThan(.14);expect(rowsInTheWay(r,service)).toHaveLength(0);
},90000);

it('keeps the corrected collector approaches and restricted service road supported by the streamed terrain',async()=>{
 const race=await raceWorld(),section=race.sections[0]!,r=section.world.route,transform=r.frame.transformTo(race.route.frame),group=linkPlans(r,46540,46920).find(g=>g.spec.id==='44-45279')!;
 const {tiles}=await drawnTiles([[46540+section.offsetM,46920+section.offsetM]]);
 const sampler=(kind:string)=>new SurfaceSampler(tiles.flatMap(t=>t.surfaces.filter(s=>s.kind===kind).map(s=>({positions:placed(s.positions,t.anchor),indices:s.indices}))),8);
 const terrain=sampler('terrain'),road=sampler('road');let n=0;
 for(const id of ['r303','r310','c565']){
  const l=group.links.find(l=>l.spec.id===id)!;
  for(const row of l.rows.filter(row=>row.s>=46590&&row.s<=46850&&!row.bridge&&!row.beside&&row.u>.1&&row.u<l.rows.at(-1)!.u-.1&&!row.hideAll)){
   const point=(o:number)=>{const [x,y,z]=linkPoint(row,o);return transform.point({x,y,z});};
   const p=point((row.laneLeft+row.laneRight)/2),h=road.sampleHeight(p.x,p.z,p.y-.5,p.y+.5);expect(h,`${id} pavement at ${row.s}`).toBeDefined();expect(Math.abs(h!-p.y)).toBeLessThan(.25);
   const ground=[row.left-1,row.right+1].map(o=>{const p=point(o),h=terrain.sampleHeight(p.x,p.z,p.y-30,p.y+10);return h===undefined?Infinity:Math.abs(h-p.y);});
   // The raised westbound approach has a real slope on the outside, so
   // demand a supported inner shoulder, not a fictitious flat embankment.
   expect(Math.min(...ground),`${id} inner terrain support at ${row.s}`).toBeLessThan(1.6);
   if(id==='c565')expect(Math.max(...ground),`service shoulder terrain at ${row.s}`).toBeLessThan(3);
   // The coarse terrain below paved surfaces may be lower (for example
   // under the service underpass). The road mesh and edge support, plus
   // the separate real physics drive, are the relevant visible continuity.
   const beneath=terrain.sampleHeight(p.x,p.z,p.y-30,p.y+10);expect(beneath).toBeDefined();expect(beneath!-p.y).toBeLessThan(.15);expect(beneath!-p.y).toBeGreaterThan(-2.1);
   n++;
  }
 }
 expect(n).toBeGreaterThan(150);
},120000);
