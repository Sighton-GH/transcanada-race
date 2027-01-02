import {readFileSync} from 'node:fs';
import {expect,it} from 'vitest';
import {decodeTankHillReceipt,decodeTankHillSurface} from '../src/world/tank-hill-receipt-codec';
import {TANK_HILL_OBSTACLE_RECEIPTS} from '../src/world/generated/tank-hill-obstacle-receipts';
import {TANK_HILL_OLD_RECEIPT,TANK_HILL_NEW_RECEIPT} from '../src/world/generated/tank-hill-receipts';
import {prepareTankHillContextFor,migrateTankHillReceiptPose,tankHillContext,migrateTankHillSavedPoses,migrateTankHillReplayPoses,tankHillPhysicalProgress} from '../src/world/tank-hill-pose-migration';
import {WorldRoute,easeCorridor} from '../src/world/route';
import {TANK_HILL} from '../src/world/generated/tank-hill';
import {SurfaceSampler} from '../src/world/surface-sampler';
it('preserves every actual installed receipt vertex/index and historical car altitude after packing',async()=>{
 const old=decodeTankHillReceipt(TANK_HILL_OLD_RECEIPT),next=decodeTankHillReceipt(TANK_HILL_NEW_RECEIPT);
 expect(TANK_HILL_OLD_RECEIPT.rawSha256).toBe('15f5a0878ff4acf6145c7ea869c002ce5528b8a6d9b3fd6428fb276c5c4e8ad2');expect(TANK_HILL_NEW_RECEIPT.rawSha256).toBe('dc894fc3bb529c1777da64b42ef64653c30f667b0f20115fc5efe6ce136459d2');
 for(const [decoded,path] of [[old,process.env.TANK_HILL_OLD_RECEIPT],[next,process.env.TANK_HILL_NEW_RECEIPT]] as const){if(!path)continue;
  const raw=JSON.parse(readFileSync(path,'utf8'));expect(decoded.rows).toEqual(raw.rows);let worst=0;
  for(const kind of ['terrain','road','shoulder'] as const){
   const a=decoded.surfaces[kind],b=raw.surfaces[kind];
   expect(a.positions.length).toBe(b.positions.length);expect(Array.from(a.indices)).toEqual(b.indices);
   for(let i=0;i<a.positions.length;i++)worst=Math.max(worst,Math.abs(a.positions[i]!-b.positions[i]!));
  }
  expect(worst).toBeLessThan(1e-9);
 }
 const raw=JSON.parse(readFileSync('assets/geodata/hwy1-hope-cache-creek/world/route-7a93ebd7e113db98.json','utf8'));easeCorridor(raw);
 const route=new WorldRoute(raw,undefined,[],TANK_HILL.sourceSha256),save=JSON.parse(readFileSync((process.env.TANK_HILL_RESTORE??'tests/fixtures/tank-hill-v17/tank-hill-v17')+'.save.json','utf8')).snapshot;
 const p=route.frame.toLocal(save.globalPosition),before={...p},pose=structuredClone(save.vehicle);
 expect(await prepareTankHillContextFor(route,[{x:0,y:0,z:0}])).toBeUndefined();
 const context=await prepareTankHillContextFor(route,[p]);expect(context).toBeDefined();if(!context)throw Error('Missing Tank Hill native migration context');
 expect(migrateTankHillReceiptPose(context,p,pose)).toBe(true);
 const a=new SurfaceSampler([old.surfaces.terrain,old.surfaces.road,old.surfaces.shoulder],8).sampleHeight(before.x,before.z,-Infinity,before.y+.35)!,
  b=new SurfaceSampler([next.surfaces.terrain,next.surfaces.road,next.surfaces.shoulder],8).sampleHeight(p.x,p.z,-Infinity,p.y+.35)!;
 expect(before.y-a).toBeCloseTo(p.y-b,6);expect(route.project(p.x,p.z,TANK_HILL.railCrossingM,100).lateral).toBeGreaterThan(2.75);
 // Actual terrain outside the first narrow source receipt also changed.
 // Preserve its own old/new terrain support instead of moving it to road.
 expect(TANK_HILL_OLD_RECEIPT.metadata.fullReceipt.outerUnchanged).toEqual(['hwy1-hope-cache-creek-053','hwy1-hope-cache-creek-056']);
 expect(TANK_HILL_OLD_RECEIPT.metadata.activeCells.length).toBe(2555);
 expect(TANK_HILL_OLD_RECEIPT.metadata.fullReceipt.addedObstructionCells).toBe(276);
 expect(TANK_HILL_OLD_RECEIPT.metadata.fullReceipt.obstructionOuterUnchanged).toEqual(['hwy1-hope-cache-creek-053','hwy1-hope-cache-creek-056']);
 expect(TANK_HILL_OLD_RECEIPT.metadata.fullReceipt.obstructionChanges.trunks).toEqual({removed:355,added:375});
 const offroad={x:8198.5,y:63.91229481132075+.45,z:13808.5},offBefore={...offroad};
 const oldGround=new SurfaceSampler([old.surfaces.terrain],8).sampleHeight(offroad.x,offroad.z)!,
  newGround=new SurfaceSampler([next.surfaces.terrain],8).sampleHeight(offroad.x,offroad.z)!;
 const terrainContext=tankHillContext(route,old,next)!;
 expect(migrateTankHillReceiptPose(terrainContext,offroad,{heading:1})).toBe(true);
 // Actual forest/structure/water obstruction witnesses conservatively reject this
 // synthetic steep hillside pose; do not treat height arithmetic as drivability.
 expect(()=>migrateTankHillReceiptPose(context,{...offBefore},{heading:1})).toThrow('no verified continuing support');
 expect(offroad.x).toBeCloseTo(offBefore.x,6);expect(offroad.z).toBeCloseTo(offBefore.z,6);
 expect(offroad.y-newGround).toBeCloseTo(offBefore.y-oldGround,6);
 expect(offroad.y-offBefore.y).toBeCloseTo(-.8647759433962179,5);
 // Same-xz terrain may project onto a physically different road station.
 // The old raw source projection was 120886.3957m, new ~120860.7142m.
 const corrected=tankHillPhysicalProgress(route,terrainContext,offBefore,offroad,120886.3957461913);
 expect(corrected).toBeCloseTo(120860.71418038747,4);
 expect(()=>tankHillPhysicalProgress(route,terrainContext,offBefore,offroad,120940)).toThrow('does not match either verified source station');
 // A real prior elevated structure has no safe successor (43.65m drop).
 const removed={x:8111.281333333332,y:-24.40433333333331,z:14104.050333333333},prior=structuredClone(removed);
 expect(context.old.sample(removed.x,removed.z,-Infinity,removed.y+.35)?.surfaceIndex).toBe(3);
 expect(context.next.sampleHeight(removed.x,removed.z)!).toBeLessThan(removed.y-40);
 expect(()=>migrateTankHillReceiptPose(context,removed,{heading:1})).toThrow('no verified continuing support');expect(removed).toEqual(prior);
 const wet={x:7629.692666666667,y:-64.88621516641663,z:14223.026},wetPrior=structuredClone(wet);
 expect(context.waterNext!.sampleHeight(wet.x,wet.z)!-context.groundNext.sampleHeight(wet.x,wet.z)!).toBeGreaterThan(.8);
 expect(()=>migrateTankHillReceiptPose(context,wet,{heading:1})).toThrow('no verified continuing support');expect(wet).toEqual(wetPrior);

});

it('does not mutate any historical pose when an affected support cannot be verified',()=>{
 const raw=JSON.parse(readFileSync('assets/geodata/hwy1-hope-cache-creek/world/route-7a93ebd7e113db98.json','utf8'));easeCorridor(raw);
 const route=new WorldRoute(raw,undefined,[],TANK_HILL.sourceSha256),save=JSON.parse(readFileSync('tests/fixtures/tank-hill-v17/tank-hill-v17.save.json','utf8')).snapshot;
 const p=route.frame.toLocal(save.globalPosition),activeCellM=16,activeCells=[Math.floor(p.x/16)+','+Math.floor(p.z/16)],
  old={...decodeTankHillReceipt(TANK_HILL_OLD_RECEIPT),activeCellM,activeCells},next={...decodeTankHillReceipt(TANK_HILL_NEW_RECEIPT),activeCellM,activeCells},ctx=tankHillContext(route,old,next);
 expect(ctx).toBeDefined();if(!ctx)throw Error('Missing actual source context');
 save.vehicle.position={...p};save.recovery.vehicle.position={...p,y:p.y-50};
 save.campaign.progressM=route.project(p.x,p.z,TANK_HILL.railCrossingM,100).chainage;save.recovery.campaign.progressM=save.campaign.progressM;
 save.recovery.globalPosition=route.frame.toGlobal(save.recovery.vehicle.position);
 const before=structuredClone(save);expect(()=>migrateTankHillSavedPoses(route,ctx,save)).toThrow('no verified continuing support');expect(save).toEqual(before);
 const car={id:'player',carId:save.vehicle.definitionId,...p,heading:save.vehicle.heading,speedMps:0,steer:0,wheelAngle:0,damage:0},
  replay={frames:[{vehicles:[{...car}]},{vehicles:[{...car,y:p.y-50}]}]} as unknown as import('../src/race/replay').ReplayData;
 const copy=structuredClone(replay);expect(()=>migrateTankHillReplayPoses(ctx,replay)).toThrow('no verified continuing support');expect(replay).toEqual(copy);
});

it('covers every changed actual elevated structure cell inside the proven sparse migration envelope',()=>{
 const a=decodeTankHillSurface(TANK_HILL_OBSTACLE_RECEIPTS.oldStructure,TANK_HILL_OBSTACLE_RECEIPTS.offset),b=decodeTankHillSurface(TANK_HILL_OBSTACLE_RECEIPTS.newStructure,TANK_HILL_OBSTACLE_RECEIPTS.offset),active=new Set<string>(TANK_HILL_OLD_RECEIPT.metadata.activeCells);
 const counts=new Map<string,number>();
 function scan(s:typeof a,f:(sig:string,p:number[][])=>void){for(let i=0;i<s.indices.length;i+=3){const p=[0,1,2].map(j=>Array.from(s.positions.slice(s.indices[i+j]!*3,s.indices[i+j]!*3+3)));f(p.map(q=>q.map(v=>Math.round(v*1000)).join(',')).sort().join(';'),p);}}
 scan(a,sg=>counts.set(sg,(counts.get(sg)??0)+1));scan(b,sg=>counts.set(sg,(counts.get(sg)??0)-1));
 let changed=0;
 const check=(p:number[][])=>{changed++;const xs=p.map(q=>q[0]!),zs=p.map(q=>q[2]!);for(let i=Math.floor(Math.min(...xs)/16);i<=Math.floor(Math.max(...xs)/16);i++)for(let j=Math.floor(Math.min(...zs)/16);j<=Math.floor(Math.max(...zs)/16);j++)expect(active.has(i+','+j)).toBe(true);};
 scan(a,(sg,p)=>{if((counts.get(sg)??0)>0)check(p);});scan(b,(sg,p)=>{if((counts.get(sg)??0)<0)check(p);});expect(changed).toBe(8236);
});

it('migrates physically separate mobile support-truck wheel plane and rejects new lane overlap atomically',async()=>{
 const {placeSupportTruck}=await import('../src/app/support-truck'),{twoWayLaneCentres}=await import('../src/world/carriageway'),{eastHasExtra}=await import('../src/world/lane-survey');
 const raw=JSON.parse(readFileSync('assets/geodata/hwy1-hope-cache-creek/world/route-7a93ebd7e113db98.json','utf8')),prior=structuredClone(raw);easeCorridor(raw);easeCorridor(prior,'tank-hill-v17');
 const route=new WorldRoute(raw,undefined,[],TANK_HILL.sourceSha256),oldRoute=new WorldRoute(prior),context=(await prepareTankHillContextFor(route,[{x:8114,y:-23,z:13934}]))!;
 const oldVehicle=JSON.parse(readFileSync('tests/fixtures/tank-hill-v17/tank-hill-v17.save.json','utf8')).snapshot.vehicle as import('../src/vehicles/types').VehicleState;
 function scenario(gap:number){
  const s=120827.16,p=oldRoute.sample(s),l=twoWayLaneCentres(p.width,eastHasExtra(oldRoute,s)).ours[1]!,t=oldRoute.sample(s+gap),tl=twoWayLaneCentres(t.width,eastHasExtra(oldRoute,s+gap)).ours[0]!;
  const position={x:p.x+Math.cos(p.heading)*l,y:0,z:p.z-Math.sin(p.heading)*l};position.y=context.old.sampleHeight(position.x,position.z,p.y-1,p.y+1)!+.394;
  const v=structuredClone(oldVehicle);v.position=position;v.heading=p.heading;
  v.service={...v.service,mode:'mobile',phase:'approaching',truck:{gapM:gap,speedMps:15,side:1,lateralM:tl,x:0,y:0,z:0,heading:0,boom:0}};
  let wheels=0;placeSupportTruck(v,oldRoute,s,(x,z,y)=>{const h=context.old.sample(x,z,y-1,y+1);if(h&&h.surfaceIndex>0&&h.surfaceIndex<3){wheels++;return h.height;}});expect(wheels).toBe(6);return v;
 }
 const v=scenario(-40),before=structuredClone(v);expect(migrateTankHillReceiptPose(context,v.position,v)).toBe(true);
 expect(v.position.y-before.position.y).toBeCloseTo(14.78653,4);expect(v.service.truck!.y-before.service.truck!.y).toBeCloseTo(12.29232,4);
 expect(v.service.truck!.gapM).toBeCloseTo(-40.02231,4);expect(v.service.truck!.lateralM).toBeCloseTo(4.19994,4);
 expect(v.service.phase).toBe(before.service.phase);expect(v.service.truck!.speedMps).toBe(before.service.truck!.speedMps);expect(v.service.truck!.wheels).toHaveLength(6);
 expect(v.service.truck!.wheels!.every(y=>Math.abs(y)<.01)).toBe(true);
 const clip=scenario(0),unchanged=structuredClone(clip);expect(()=>migrateTankHillReceiptPose(context,clip.position,clip)).toThrow('would overlap the migrated player');expect(clip).toEqual(unchanged);
 const unknown=scenario(-40),unchangedUnknown=structuredClone(unknown);unknown.service.truck!.y-=40;unchangedUnknown.service.truck!.y-=40;
 expect(()=>migrateTankHillReceiptPose(context,unknown.position,unknown)).toThrow('service truck has no verified continuing support');expect(unknown).toEqual(unchangedUnknown);
});

it('preselects original mixed save/recovery source identities and skips exact inactive cells',async()=>{
 const {TANK_HILL_RECEIPT_ACTIVE,TANK_HILL_RECEIPT_BOUNDS}=await import('../src/world/generated/tank-hill-receipt-bounds'),{selectTankHillSaveStage,prepareTankHillSaveStage,migrateTankHillSaveStage}=await import('../src/world/tank-hill-pose-migration');
 const {cell,nx,nz,bits}=TANK_HILL_RECEIPT_ACTIVE,[x0,,z0]=TANK_HILL_RECEIPT_BOUNDS,decoded=atob(bits),actual=new Set<string>();
 for(let z=0;z<nz;z++)for(let x=0;x<nx;x++){const i=z*nx+x;if(decoded.charCodeAt(i>>3)&(1<<(i&7)))actual.add((x0/cell+x)+','+(z0/cell+z));}
 expect([...actual].sort()).toEqual([...TANK_HILL_OLD_RECEIPT.metadata.activeCells].sort());
 const raw=JSON.parse(readFileSync('assets/geodata/hwy1-hope-cache-creek/world/route-7a93ebd7e113db98.json','utf8'));easeCorridor(raw);
 const route=new WorldRoute(raw,undefined,[],TANK_HILL.sourceSha256),save=JSON.parse(readFileSync('tests/fixtures/tank-hill-v17/tank-hill-v17.save.json','utf8')).snapshot;
 const local=route.frame.toLocal(save.globalPosition);save.vehicle.position={...local};save.campaign.progressM=route.project(local.x,local.z,TANK_HILL.railCrossingM,100).chainage;
 save.campaign.rivals=[];delete save.campaign.worldActors;save.recovery=structuredClone(save);delete save.recovery.recovery;save.recovery.sourceRevision='current-source';
 const classify=(_v:number|undefined,r:string|undefined)=> r==='e1c9185c4619b16c0b46c9059da9fca11ee487bc'?'prior' as const:r==='current-source'?'corrected' as const:'unknown' as const;
 const plan=selectTankHillSaveStage(route,save,classify);expect(plan).toEqual({primary:true,recovery:false});const recovery=structuredClone(save.recovery);
 await prepareTankHillSaveStage(route,save,plan);expect(migrateTankHillSaveStage(route,save,plan)).toBe(1);expect(save.recovery).toEqual(recovery);
 save.recovery.sourceRevision='unverified-source';const before=structuredClone(save);expect(()=>selectTankHillSaveStage(route,save,classify)).toThrow('geometry for the recovery could not be identified');expect(save).toEqual(before);
 // This point is within the broad rectangle but in a proven unchanged cell.
 let inactive:{x:number,y:number,z:number}|undefined;for(let z=0;z<nz&&!inactive;z++)for(let x=0;x<nx&&!inactive;x++)if(!actual.has((x0/cell+x)+','+(z0/cell+z)))inactive={x:x0+x*cell+8,y:0,z:z0+z*cell+8};
 expect(inactive).toBeDefined();save.vehicle.position={...inactive!};save.sourceRevision='unverified-source';delete save.recovery;
 expect(selectTankHillSaveStage(route,save,classify)).toEqual({primary:false,recovery:false});
});

it('keeps actual terrain and deck supports distinct at the same XY beneath the eastern modeled viaduct',async()=>{
 const {getVehicleDefinition}=await import('../src/vehicles/definitions');
 const raw=JSON.parse(readFileSync('assets/geodata/hwy1-hope-cache-creek/world/route-7a93ebd7e113db98.json','utf8'));easeCorridor(raw);
 const route=new WorldRoute(raw,undefined,[],TANK_HILL.sourceSha256),context=(await prepareTankHillContextFor(route,[{x:8114,y:-23,z:13934}]))!;
 const d=getVehicleDefinition(JSON.parse(readFileSync('tests/fixtures/tank-hill-v17/tank-hill-v17.save.json','utf8')).snapshot.vehicle.definitionId);
 // Actual native road/terrain witness near the official eastern end access
 // lead; this is not a surveyed parking-lot polygon or parking claim.
 const road={x:8274.610095365542,y:-35.96442353186844,z:13971.037261857988},oldRoad={...road},terrain={x:8273.2280164071,y:-39.15361462916841,z:13981.464182007361},oldTerrain={...terrain};
 const oldRoadSupport=context.old.sample(road.x,road.z,-Infinity,road.y+.35)!,oldGroundSupport=context.old.sample(terrain.x,terrain.z,-Infinity,terrain.y+.35)!;
 expect(oldRoadSupport.surfaceIndex).toBe(1);expect(oldGroundSupport.surfaceIndex).toBe(0);
 expect(migrateTankHillReceiptPose(context,road,{definitionId:d.id,heading:Math.PI/2})).toBe(true);expect(migrateTankHillReceiptPose(context,terrain,{definitionId:d.id,heading:Math.PI/2})).toBe(true);
 expect(Math.hypot(road.x-terrain.x,road.z-terrain.z)).toBeLessThan(.001);expect(terrain.x).toBeCloseTo(oldTerrain.x,6);expect(terrain.z).toBeCloseTo(oldTerrain.z,6);
 expect(road.y-oldRoad.y).toBeCloseTo(18.8127234,5);expect(terrain.y-oldTerrain.y).toBeCloseTo(-5.4489521,5);
 const deck=context.next.sample(road.x,road.z,-Infinity,road.y+.35)!,ground=context.next.sample(terrain.x,terrain.z,-Infinity,terrain.y+.35)!;
 expect(deck.surfaceIndex).toBe(1);expect(ground.surfaceIndex).toBe(0);expect(deck.height-ground.height).toBeCloseTo(27.4508666,5);
 expect(road.y-deck.height).toBeCloseTo(oldRoad.y-oldRoadSupport.height,6);expect(terrain.y-ground.height).toBeCloseTo(oldTerrain.y-oldGroundSupport.height,6);
});

it('classifies exact original own source/hash and preflights absolute incident/debris/strip support without mutating the original',async()=>{
 const {isPriorOwnTankHillSource,TANK_HILL_OWN_PRIOR_SOURCE}=await import('../src/world/tank-hill-historical-sources'),{selectTankHillSaveStage,selectTankHillReplayStage}=await import('../src/world/tank-hill-pose-migration');
 const hash=TANK_HILL_OWN_PRIOR_SOURCE.joinedRouteSha256;
 for(const revision of TANK_HILL_OWN_PRIOR_SOURCE.revisions){expect(isPriorOwnTankHillSource(17,revision,hash)).toBe(true);expect(isPriorOwnTankHillSource(16,revision,hash)).toBe(false);expect(isPriorOwnTankHillSource(17,revision,'f'.repeat(64))).toBe(false);}
 expect(isPriorOwnTankHillSource(17,undefined,hash)).toBe(false);expect(isPriorOwnTankHillSource(17,'f'.repeat(40),hash)).toBe(false);
 const classify=(v:number|undefined,r:string|undefined,h:string)=>isPriorOwnTankHillSource(v,r,h)?'prior' as const:'unknown' as const;
 const raw=JSON.parse(readFileSync('assets/geodata/hwy1-hope-cache-creek/world/route-7a93ebd7e113db98.json','utf8'));easeCorridor(raw);
 const route=new WorldRoute(raw,undefined,[],TANK_HILL.sourceSha256),save=JSON.parse(readFileSync('tests/fixtures/tank-hill-v17/tank-hill-v17.save.json','utf8')).snapshot;
 const p=route.frame.toLocal(save.globalPosition),context=(await prepareTankHillContextFor(route,[p]))!;save.vehicle.position={...p};save.campaign.progressM=route.project(p.x,p.z,TANK_HILL.railCrossingM,100).chainage;save.campaign.rivals=[];delete save.campaign.worldActors;delete save.recovery;
 const absolute={...p,y:p.y-1,nx:1,nz:0,dv:5};save.campaign.surroundings={at:0,walls:[absolute],trees:[],land:[],props:[]};
 const before=structuredClone(save);expect(()=>selectTankHillSaveStage(route,save,classify)).toThrow('absolute incident/debris surroundings');expect(()=>migrateTankHillSavedPoses(route,context,save)).toThrow('absolute incident/debris surroundings');expect(save).toEqual(before);
 const unaffected={x:0,y:0,z:0,nx:1,nz:0,dv:5};save.campaign.surroundings.walls=[unaffected];expect(selectTankHillSaveStage(route,save,classify)).toEqual({primary:true,recovery:false});expect(migrateTankHillSavedPoses(route,context,save)).toBe(1);expect(save.campaign.surroundings.walls).toEqual([unaffected]);
 const replay={canyonVersion:17,sourceRevision:TANK_HILL_OWN_PRIOR_SOURCE.revisions[0],routeHash:hash,frames:[{vehicles:[],strip:{...p,heading:1}}]} as unknown as import('../src/race/replay').ReplayData,copy=structuredClone(replay);
 expect(()=>selectTankHillReplayStage(route,replay,classify)).toThrow('absolute debris/strip replay anchors');expect(()=>migrateTankHillReplayPoses(context,replay)).toThrow('absolute debris/strip replay anchors');expect(replay).toEqual(copy);
 // Legacy unpositioned falls in changed tile lists have no identity proof,
 // even if the car itself is now outside the source region.
 save.vehicle.position={x:0,y:0,z:0};save.campaign.surroundings.trees=[['hwy1-hope-cache-creek-054',3,{dx:0,dz:1,seconds:1,angle:.2}]];
 expect(()=>selectTankHillSaveStage(route,save,classify)).toThrow('absolute incident/debris surroundings');
 save.campaign.surroundings.trees=[];save.sourceRevision='f'.repeat(40);expect(selectTankHillSaveStage(route,save,classify)).toEqual({primary:false,recovery:false});
});
