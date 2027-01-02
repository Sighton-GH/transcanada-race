import {expect,it} from 'vitest';
import {raceWorld} from './support/ground-tiles';
import {portV15Main,portV15Rows} from '../src/world/port-lanes-v15-history';
import {migrateCanyonSave,migrateCanyonReplay} from '../src/world/canyon-migration';
import {carriagewayLayout,crossSection} from '../src/world/carriageway';
import {westboundProfile,westboundAt} from '../src/world/westbound';
import {createVehicleState} from '../src/vehicles';
import {createCampaign} from '../src/race';
import {linkPlans,groupIndex} from '../src/world/road-links';
import {ROAD_GEOMETRY_VERSION,type GameSnapshot} from '../src/storage/save';
import type {ReplayData,ReplayVehicle} from '../src/race/replay';

it('maps pre-fix lane and collector poses exactly once, for saves, recovery and replays',async()=>{
 const race=await raceWorld(),r=race.sections[0]!.world.route,sec=race.sections[0]!,route=race.route,tr=r.frame.transformTo(route.frame);
 let count=0;
 for(const s of [40500,40600,41000,42050,42200,43050,43300,43550,43600,43850,44000,44400,46620,46700,47000,47400,47700,47950,48100,48300]){
  const p=r.sample(s),old=portV15Main(s)!;
  for(const side of [1,-1] as const)for(const lane of carriagewayLayout(old[side===1?0:1]).laneCentresM){
   const d=(side===1?0:old[2])+lane*side,from=tr.point({x:p.x+Math.cos(p.heading)*d,y:p.y+(side===1?0:old[3])+.8,z:p.z-Math.sin(p.heading)*d});
   const vehicle=createVehicleState('atlas-v16',from),campaign=createCampaign({carId:vehicle.definitionId});campaign.progressM=s+sec.offsetM;
   const save:GameSnapshot<typeof vehicle>={schemaVersion:1,canyonVersion:15,sourceRevision:'9afa5471b72a83fd920c2422b980bc071eba961c',releaseId:'v15',datasetId:route.id,routeHash:'v15',campaign,vehicle,globalPosition:route.frame.toGlobal(from),settingsRef:'settings'};save.recovery=structuredClone(save);
   const recorded:ReplayVehicle={id:'player',carId:vehicle.definitionId,...from,heading:vehicle.heading,speedMps:12,steer:0,wheelAngle:0,damage:0},replay={canyonVersion:15,frames:[{progressM:campaign.progressM,vehicles:[recorded]}]} as ReplayData;
   migrateCanyonSave(route,save);migrateCanyonReplay(route,replay);
   const t=save.vehicle.position,local=route.frame.transformTo(r.frame).point(t),q=r.project(local.x,local.z,s,70);
   // A formerly fourth lane may no longer exist, but the restored car must be on its carriageway.
   if(side===1){const c=crossSection(r.sample(q.chainage).width);expect(q.lateral).toBeGreaterThanOrEqual(c.pavedLeftM-.1);expect(q.lateral).toBeLessThanOrEqual(c.pavedRightM+.1);}else{const p=r.sample(q.chainage),w=westboundProfile(r.id,q.chainage,p.width)!;expect(q.lateral).toBeGreaterThanOrEqual(w.pavedOuterM-.1);expect(q.lateral).toBeLessThanOrEqual(w.pavedInnerM+.1);const height=westboundAt(r,q.chainage)!.y;expect(Math.abs(local.y-height-.8)).toBeLessThan(.25);}
   expect(t).toEqual(save.recovery!.vehicle.position);expect(Math.hypot(t.x-recorded.x,t.y-recorded.y,t.z-recorded.z)).toBeLessThan(.02);expect(save.canyonVersion).toBe(ROAD_GEOMETRY_VERSION);
   const once=structuredClone(save);migrateCanyonSave(route,save);expect(save).toEqual(once);count++;
  }
 }
 for(const id of ['r310','r303']){
  const old=portV15Rows(id),g=linkPlans(r,43500,48500).find(g=>g.spec.id==='44-45279')!,indices=groupIndex(g);
  for(const row of old.filter((q,i)=>i%17===0&&q.s>=43850&&q.s<=48050&&q.laneRight-q.laneLeft>3))for(const d of [row.laneLeft+.9,(row.laneLeft+row.laneRight)/2,row.laneRight-.9]){
   const point=tr.point({x:row.x+row.nx*d,y:row.y+row.tilt*d+.8,z:row.z+row.nz*d});
   const car:ReplayVehicle={id:'player',carId:'atlas-v16',...point,heading:Math.atan2(-row.nz,row.nx),speedMps:12,steer:0,wheelAngle:0,damage:0};
   migrateCanyonReplay(route,{canyonVersion:15,frames:[{progressM:row.s+sec.offsetM,vehicles:[car]}]} as ReplayData);
   const q=route.frame.transformTo(r.frame).point(car),hits=indices.at(q.x,q.z,.08).filter(h=>h.plan.spec.id===id);
   expect(hits.some(h=>Math.abs(q.y-h.y-.8)<.18),`${id} at ${row.s}`).toBe(true);count++;
  }
 }
 expect(count).toBeGreaterThan(70);
},90000);

it('keeps old saved collector lane centres on a real eastbound surface at retimed transfer endpoints',async()=>{
 const race=await raceWorld(),sec=race.sections[0]!,r=sec.world.route,route=race.route,tr=r.frame.transformTo(route.frame),inverse=route.frame.transformTo(r.frame);
 const groups=linkPlans(r,39800,49100),failures:string[]=[];let count=0;
 for(const [id,from,to] of [['r157',40400,40700],['r330',41900,42400],['r328',42800,43300],['r310',43400,44000],['r310',48100,48600],['r323',48150,48550]] as const){
  const old=portV15Rows(id),g=groups.find(g=>g.links.some(l=>l.spec.id===id))!,index=groupIndex(g);
  expect(g).toBeDefined();
  for(const row of old.filter((q,i)=>i%3===0&&q.s>=from&&q.s<=to&&q.laneRight-q.laneLeft>=2.8)){
   const lanes=Math.max(1,Math.round((row.laneRight-row.laneLeft)/3.6));
   for(let lane=0;lane<lanes;lane++){
   const d=row.laneLeft+(row.laneRight-row.laneLeft)*(lane+.5)/lanes,point=tr.point({x:row.x+row.nx*d,y:row.y+row.tilt*d+.8,z:row.z+row.nz*d});
   const car:ReplayVehicle={id:'player',carId:'atlas-v16',...point,heading:Math.atan2(-row.nz,row.nx),speedMps:12,steer:0,wheelAngle:0,damage:0};
   const replay={canyonVersion:15,frames:[{progressM:row.s+sec.offsetM,vehicles:[car]}]} as ReplayData;
   migrateCanyonReplay(route,replay);
   const q=inverse.point(car),p=r.project(q.x,q.z,row.s,85),c=crossSection(p.sample.width);
   const onMain=p.lateral>=c.pavedLeftM-.08&&p.lateral<=c.pavedRightM+.08&&Math.abs(q.y-p.sample.y-.8)<.3;
   const onLink=index.at(q.x,q.z,.08).some(h=>h.plan.spec.id===id&&Math.abs(q.y-h.y-.8)<.2);
   if(!onMain&&!onLink)failures.push(`${id}:s=${row.s.toFixed(2)},d=${p.lateral.toFixed(2)},height=${(q.y-p.sample.y).toFixed(2)}`);
   const once=structuredClone(replay);migrateCanyonReplay(route,replay);expect(replay).toEqual(once);count++;
   }
  }
 }
 expect(count).toBeGreaterThan(100);
 expect(failures).toEqual([]);
},90000);
