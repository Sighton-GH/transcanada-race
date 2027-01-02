import {expect,it} from 'vitest';
import {raceWorld,drawnTiles} from './support/ground-tiles';
import {SurfaceSampler} from '../src/world/surface-sampler';
import {PORT_MANN_V11,PORT_MANN_V11_ROWS} from '../src/world/generated/port-mann-v11-geometry';
import {carriagewayLayout,crossSection} from '../src/world/carriageway';
import {westboundProfile} from '../src/world/westbound';
import {sharedCollectorRowAt} from '../src/world/road-links';
import {cableSupportedSpans,signatureBridgesFor} from '../src/world/highway-structures';
import {migrateCanyonSave,migrateCanyonReplay} from '../src/world/canyon-migration';
import {createVehicleState} from '../src/vehicles';
import {createCampaign} from '../src/race';
import {createWorldActors,type WorldGroundActor} from '../src/ai/world-actors';
import {trafficRoad} from '../src/ai/far-traffic';
import {ROAD_GEOMETRY_VERSION,type GameSnapshot} from '../src/storage/save';
import type {VehicleState} from '../src/vehicles/types';
import type {ReplayData,ReplayVehicle} from '../src/race/replay';
import type {Vec3} from '../src/world/geodesy';

it('moves old five-through and displaced collector saves onto the corrected Port Mann road exactly once',async()=>{
 const race=await raceWorld(),r=race.route,sec=race.sections[0]!,local=sec.world.route,transform=local.frame.transformTo(r.frame),misses:unknown[]=[];let n=0;
 for(const s of [45000,45270,45505,45740,46000]){
  const old=PORT_MANN_V11_ROWS[(s-PORT_MANN_V11.first)/PORT_MANN_V11.step]!,p=local.sample(s),at=s+sec.offsetM,c=crossSection(p.width),w=westboundProfile(local.id,s,p.width)!;
  const positions:{kind:string;offset:number;h:number;side?:1|-1}[]=[
   ...carriagewayLayout(old[0]).laneCentresM.map(offset=>({kind:'east',offset,h:.8})),
   ...carriagewayLayout(old[2]).laneCentresM.map(offset=>({kind:'west',offset:old[1]-offset,h:.8+old[3]})),
  ];
  for(const [side,z] of [[-1,old[4]],[1,old[5]]] as const){expect(z).not.toBeNull();if(!z)continue;for(const lane of [-1.8,1.8])positions.push({kind:'collector',side,offset:z[0]+side*lane,h:z[1]+.8+lane*z[6]});}
  for(const {kind,offset,h,side} of positions){
   const point=transform.point({x:p.x+Math.cos(p.heading)*offset,y:p.y+h,z:p.z-Math.sin(p.heading)*offset});
   const car=createVehicleState('atlas-v16',point);car.heading=r.sample(at).heading;const campaign=createCampaign({carId:car.definitionId});campaign.progressM=at;const save:GameSnapshot<VehicleState>={canyonVersion:11,schemaVersion:1,releaseId:'v11',datasetId:r.id,routeHash:'v11',campaign,vehicle:car,globalPosition:r.frame.toGlobal(point),settingsRef:'settings'};save.recovery=structuredClone(save);
   const recorded:ReplayVehicle={id:'player',carId:car.definitionId,...point,heading:car.heading,speedMps:20,steer:0,wheelAngle:0,damage:0};const replay={canyonVersion:11,frames:[{progressM:at,vehicles:[recorded]}]} as ReplayData;
   migrateCanyonSave(r,save);migrateCanyonReplay(r,replay);
   const moved=r.frame.transformTo(local.frame).point(save.vehicle.position),q=local.project(moved.x,moved.z,s,25),d=q.lateral;
   if(kind==='east'&&!(d>=c.leftEdgeM-.05&&d<=c.rightEdgeM+.05)||kind==='west'&&!(d<w.pavedInnerM&&d>w.pavedOuterM))misses.push({s,kind,offset,d});
   if(kind==='collector'){const row=sharedCollectorRowAt(local,s,side!)!;const carLocal=r.frame.transformTo(local.frame).point(save.vehicle.position),l=(carLocal.x-row.x)*row.nx+(carLocal.z-row.z)*row.nz;if(l<row.laneLeft-.05||l>row.laneRight+.05)misses.push({s,kind,offset,d,l});}
   expect(Math.abs(q.chainage-s)).toBeLessThan(.4);expect(save.canyonVersion).toBe(ROAD_GEOMETRY_VERSION);expect(replay.canyonVersion).toBe(ROAD_GEOMETRY_VERSION);expect(save.vehicle.position).toEqual(save.recovery!.vehicle.position);expect(Math.hypot(recorded.x-save.vehicle.position.x,recorded.y-save.vehicle.position.y,recorded.z-save.vehicle.position.z)).toBeLessThan(1e-5);
   const once=structuredClone(save),onceReplay=structuredClone(replay);migrateCanyonSave(r,save);migrateCanyonReplay(r,replay);expect(save).toEqual(once);expect(replay).toEqual(onceReplay);n++;
  }
 }
 console.log({migrated:n,misses});expect(n).toBe(70);expect(misses).toEqual([]);
 const elsewhere=r.sample(52000),recorded:ReplayVehicle={id:'player',carId:'atlas-v16',x:elsewhere.x,y:elsewhere.y+.8,z:elsewhere.z,heading:elsewhere.heading,speedMps:20,steer:0,wheelAngle:0,damage:0};const unchanged={...recorded};migrateCanyonReplay(r,{canyonVersion:11,frames:[{progressM:52000,vehicles:[recorded]}]} as ReplayData);expect(recorded).toEqual(unchanged);
 // An oncoming physical actor's lane target must also follow the relocated
 // pavement. It must not retain old lane constraints, while its relative
 // trailer motion and direction are unchanged.
 const s=45505,at=s+sec.offsetM,p=local.sample(s),old=PORT_MANN_V11_ROWS[(s-PORT_MANN_V11.first)/PORT_MANN_V11.step]!,d=old[1]-carriagewayLayout(old[2]).laneCentresM.at(-1)!;
 const point=transform.point({x:p.x+Math.cos(p.heading)*d,y:p.y+old[3]+.8,z:p.z-Math.sin(p.heading)*d});
 const rig=createVehicleState('traffic-semi',point);rig.heading=r.sample(at).heading+Math.PI;rig.speedMps=12;rig.lateralSpeedMps=3;rig.verticalSpeedMps=.2;rig.angularVelocity={x:.1,y:.2,z:.3};rig.trailerPoses=[0,.2,-8,0,0,0,1,3,0,12,.1,.2,.3,0,0,0,0];
 const campaign=createCampaign({carId:'atlas-v16'});campaign.progressM=52000;const v=createVehicleState('atlas-v16',elsewhere);const save:GameSnapshot<VehicleState>={canyonVersion:11,schemaVersion:1,releaseId:'v11',datasetId:r.id,routeHash:'v11',campaign,vehicle:v,globalPosition:r.frame.toGlobal(v.position),settingsRef:'settings'};
 const world=campaign.worldActors=createWorldActors(1),actor:WorldGroundActor={id:'west-truck',kind:'civilian',model:'semi',status:'cruising',vehicle:rig,progressM:at,laneOffsetM:d,direction:-1,targetSpeedMps:20,active:true,lane:0,bornS:0,emergencyLights:false,lightPhaseS:0,initialTargetSpeedMps:20,damageRecorded:0,lastImpactS:0,history:[],laneLimitsM:[-30,-2]};world.ground=[actor];save.recovery=structuredClone(save);
 const oldRecorded:ReplayVehicle={id:actor.id,actorKind:'civilian',model:'semi',carId:rig.definitionId,...point,heading:rig.heading,speedMps:20,steer:0,wheelAngle:0,damage:0};const distantReplay={canyonVersion:11,frames:[{progressM:at+600,vehicles:[oldRecorded]}]} as ReplayData;
 const original=structuredClone(rig);migrateCanyonSave(r,save);migrateCanyonReplay(r,distantReplay);
 const sample=trafficRoad(r,at,-1),position=actor.vehicle.position;
 expect(actor.laneOffsetM).toBeCloseTo((position.x-sample.x)*Math.cos(sample.heading)-(position.z-sample.z)*Math.sin(sample.heading),6);expect(actor.laneLimitsM).toBeUndefined();expect(actor.vehicle.position).not.toEqual(original.position);expect(actor.direction).toBe(-1);expect(actor.vehicle.trailerPoses).toEqual(original.trailerPoses);expect(actor.vehicle.speedMps).toBe(original.speedMps);expect(actor.vehicle.lateralSpeedMps).toBe(original.lateralSpeedMps);expect(actor.vehicle.verticalSpeedMps).toBe(original.verticalSpeedMps);expect(actor.vehicle.angularVelocity).toEqual(original.angularVelocity);expect(Math.hypot(oldRecorded.x-position.x,oldRecorded.y-position.y,oldRecorded.z-position.z)).toBeLessThan(.02);expect(save.recovery!.campaign.worldActors!.ground[0]!.vehicle.position).toEqual(position);

},60000);

it('streams three through and two collector lanes on both decks without overlapping the traffic pavement',async()=>{
 const race=await raceWorld(),r=race.route,sec=race.sections[0]!,local=sec.world.route,transform=local.frame.transformTo(r.frame);
 const signatures=signatureBridgesFor(local),bridge=signatures.find(b=>b.kind==='cable-stayed')!,[from,to]=cableSupportedSpans(local)[0]!;
 const stations=[45000,45270,45505,45740,46000],range=[Math.min(stations[0]!,from)+sec.offsetM-5,Math.max(stations.at(-1)!,to)+sec.offsetM+5] as const,{tiles}=await drawnTiles([range]);
 const road=tiles.flatMap(t=>t.surfaces.filter(s=>s.kind==='road').map(s=>({anchor:t.anchor,sampler:new SurfaceSampler([s],16)})));
 const misses:unknown[]=[];let n=0;
 const probe=(s:number,v:Vec3,kind:string)=>{const q=transform.point(v);if(!road.some(t=>t.sampler.sampleHeight(q.x-t.anchor.x,q.z-t.anchor.z,q.y-t.anchor.y-1,q.y-t.anchor.y+1)!==undefined))misses.push({s,kind,v});n++;};
 for(const s of stations){const p=local.sample(s),w=westboundProfile(local.id,s,p.width)!;
 for(const l of carriagewayLayout(p.width).laneCentresM){for(const d of [l,w.centreM-l])probe(s,{x:p.x+Math.cos(p.heading)*d,y:p.y,z:p.z-Math.sin(p.heading)*d},'through');}
 for(const side of [-1,1] as const){const row=sharedCollectorRowAt(local,s,side)!;const inner=local.project(row.x+row.nx*row.left,row.z+row.nz*row.left,s,20).lateral;const mainOuter=side===1?crossSection(p.width).pavedRightM:w.pavedOuterM;expect((inner-mainOuter)*side).toBeGreaterThan(.25);for(const l of [-1.8,1.8])probe(s,{x:row.x+row.nx*l,y:row.y+row.tilt*l,z:row.z+row.nz*l},'collector');}
 }
 // Across the central cable-supported span, neither collector has its
 // own row of low concrete piers. Check actual drawn structure vertices.
 // The old literal window extended north of the source-corrected cable unit,
 // accidentally rejecting legitimate approach supports after the tower relocation.
 const under:unknown[]=[];let approachPiers=0;expect(to-from).toBeGreaterThan(800);const joinedToLocal=r.frame.transformTo(local.frame),mid=local.sample((from+to)/2),radius=(to-from)/2+150;
 for(const tile of tiles)for(const surface of tile.surfaces.filter(s=>s.kind==='structure'))for(let i=0;i<surface.positions.length;i+=3){const v=joinedToLocal.point({x:surface.positions[i]!+tile.anchor.x,y:surface.positions[i+1]!+tile.anchor.y,z:surface.positions[i+2]!+tile.anchor.z});if(Math.hypot(v.x-mid.x,v.z-mid.z)>radius)continue;const q=local.project(v.x,v.z,(from+to)/2,radius);if(q.chainage<from-80||q.chainage>to+12||bridge.towersM.some(t=>Math.abs(q.chainage-t)<15))continue;for(const side of [-1,1] as const){const row=sharedCollectorRowAt(local,q.chainage,side);if(!row)continue;const lateral=(v.x-row.x)*row.nx+(v.z-row.z)*row.nz;if(lateral>=row.laneLeft&&lateral<=row.laneRight){if(v.y<q.sample.y-5){if(q.chainage>from+12&&q.chainage<to-12)under.push({s:q.chainage,side,y:v.y});else if(q.chainage<from-4)approachPiers++;}}}}
 const initial=n;for(let s=from+15;s<to-15;s+=25)for(const side of [-1,1] as const){const row=sharedCollectorRowAt(local,s,side)!;expect(row,`shared collector at ${s}/${side}`).toBeDefined();for(const o of [-1.8,1.8])probe(s,{x:row.x+row.nx*o,y:row.y+row.tilt*o,z:row.z+row.nz*o},'cable-unit collector');}
 console.log({n,initial,misses,under,approachPiers,kinds:[...new Set(tiles.flatMap(t=>t.surfaces.map(s=>s.kind)))]});expect(approachPiers).toBeGreaterThan(0);expect(initial).toBe(50);expect(n-initial).toBeGreaterThan(110);expect(misses).toEqual([]);expect(under).toEqual([]);
},240000);
