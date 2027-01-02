// @vitest-environment happy-dom
/* eslint-disable @typescript-eslint/no-explicit-any -- actual game import fixture */
import {readFileSync,writeFileSync} from 'node:fs';
import {expect,it,vi} from 'vitest';
import {realGame,rendererStub,driver,drive} from './support/real-game';
import {decodeSave,encodeSave,ROAD_GEOMETRY_VERSION} from '../src/storage/save';
import {decodeReplayFile,encodeReplayFile} from '../src/race/replay-file';
import {prepareTankHillContextFor,migrateTankHillSavedPoses,migrateTankHillReplayPoses,type TankHillReceipt} from '../src/world/tank-hill-pose-migration';
import {SurfaceSampler} from '../src/world/surface-sampler';
import {twoWayLaneCentres} from '../src/world/carriageway';
import {eastHasExtra} from '../src/world/lane-survey';
import type {VehicleState} from '../src/vehicles/types';
const mocks=vi.hoisted(()=>({create:vi.fn()}));
vi.mock('../src/render/renderer',()=>({GameRenderer:{create:mocks.create}}));
vi.mock('../src/audio/engine',()=>({GameAudio:class{nodeCount=0;unlock=async()=>undefined;pause=async()=>undefined;setPlaybackHold(){}update(){}playUI(){return false;}playImpact(){return false;}diagnostics(){return {};}updateSettings(){}async dispose(){}}}));
/** Before the coordinated geometry version is finalized, this gate verifies
 * the exact helper on an authentic prior game save, then drives and plays the
 * migrated files through the real importer. A later test must exercise the
 * actual version dispatcher without pre-transforming the file. */
it.skipIf(!process.env.TANK_HILL_RESTORE||ROAD_GEOMETRY_VERSION!==17)('restores exact old pavement or hillside altitude and drives the real imported pose',async()=>{
 mocks.create.mockImplementation(async(_canvas:unknown,route:unknown)=>rendererStub(route));
 vi.spyOn(globalThis.crypto,'getRandomValues').mockImplementation((a:any)=>a.fill(20261226));
 localStorage.clear();const made=await realGame(),game=made.game;
 try{
  const fixture=process.env.TANK_HILL_RESTORE!,offroad=!!process.env.TANK_HILL_RESTORE_OFFROAD,old:TankHillReceipt=JSON.parse(readFileSync(process.env.TANK_HILL_OLD_RECEIPT!,'utf8')),
   next:TankHillReceipt=JSON.parse(readFileSync(process.env.TANK_HILL_NEW_RECEIPT!,'utf8'));
  const before=await decodeSave<VehicleState>(readFileSync(fixture+'.save.json','utf8')),ctx=await prepareTankHillContextFor(game.route,[before.vehicle.position]);
  expect(ctx).toBeDefined();if(!ctx)throw Error('Tank Hill source context is not exact');
  expect(before.sourceRevision).toBe('e1c9185c4619b16c0b46c9059da9fca11ee487bc');expect(before.canyonVersion).toBe(17);
  const save=structuredClone(before),orig=structuredClone(save.vehicle.position),native=game.route.sectionAt(save.campaign.progressM).route,
   transform=game.route.frame.transformTo(native.frame),oldSurf=new SurfaceSampler([old.surfaces.terrain,old.surfaces.road,old.surfaces.shoulder],8),
   newSurf=new SurfaceSampler([next.surfaces.terrain,next.surfaces.road,next.surfaces.shoulder],8);
  const above=(p:any,surf:SurfaceSampler)=>{const q=transform.point(p),h=surf.sample(q.x,q.z,-Infinity,q.y+.35);expect(h).toBeDefined();return q.y-h!.height;};
  expect(migrateTankHillSavedPoses(game.route,ctx,save)).toBeGreaterThanOrEqual(2);
  expect(save.campaign.validatedProgressM).toBe(before.campaign.validatedProgressM);expect(save.campaign.elapsedS).toBe(before.campaign.elapsedS);expect(save.campaign.stats.distanceM).toBe(before.campaign.stats.distanceM);
  expect(save.recovery!.campaign.validatedProgressM).toBe(before.recovery!.campaign.validatedProgressM);
  expect(above(orig,oldSurf)).toBeCloseTo(above(save.vehicle.position,newSurf),3);
  if(offroad){const a=transform.point(orig),b=transform.point(save.vehicle.position);expect(b.x).toBeCloseTo(a.x,3);expect(b.z).toBeCloseTo(a.z,3);expect(oldSurf.sample(a.x,a.z,-Infinity,a.y+.35)?.surfaceIndex).toBe(0);expect(newSurf.sample(b.x,b.z,-Infinity,b.y+.35)?.surfaceIndex).toBe(0);expect(Math.abs(b.y-a.y)).toBeGreaterThan(.5);}
  const choose=async(id:string,content:string|Uint8Array,name:string)=>{const field=document.querySelector<HTMLInputElement>(`#${id}`)!;Object.defineProperty(field,'files',{value:[new File([content as BlobPart],name)],configurable:true});await game.change({target:field});};
  document.querySelector<HTMLElement>('[data-action="saves"]')!.click();await choose('import-save',await encodeSave(save),'tank-hill-save.json');
  expect(game.mode,game.pauseReason).toBe('driving');expect(game.vehicle.position.y).toBeCloseTo(save.vehicle.position.y,3);
  expect(game.checkpoint.vehicle.position).toEqual(save.recovery!.vehicle.position);
  const projection=game.route.project(game.vehicle.position.x,game.vehicle.position.z,save.campaign.progressM,50);
  if(!offroad){expect(projection.lateral).toBeGreaterThan(2.75);expect(projection.lateral).toBeLessThan(4.65);}
  game.campaign.traffic.nextSpawnS=1e9;game.input.sample=()=>({throttle:0,brake:1,steer:0,nitro:false});
  await drive(game,10);expect(Object.values(game.vehicle.wheels).filter((w:any)=>w.grounded).length).toBeGreaterThanOrEqual(2);
  await drive(game,110);expect(Object.values(game.vehicle.wheels).filter((w:any)=>w.grounded).length).toBe(4);expect(game.vehicle.damage.body).toBeLessThan(.01);
  if(!offroad){
   driver(game,12,(s)=>twoWayLaneCentres(game.route.sample(s).width,eastHasExtra(game.route,s)).ours[0]!,undefined,true);
   await drive(game,120*30);
   expect(game.mode,game.pauseReason).toBe('driving');expect(game.campaign.progressM).toBeGreaterThan(projection.chainage+260);expect(game.vehicle.damage.body).toBeLessThan(.05);
  }else{await drive(game,120);expect(game.mode,game.pauseReason).toBe('driving');expect(Object.values(game.vehicle.wheels).filter((w:any)=>w.grounded).length).toBe(4);expect(game.vehicle.damage.body).toBeLessThan(.01);}
  const drivenProgress=game.campaign.progressM,bodyDamage=game.vehicle.damage.body,groundedWheels=Object.values(game.vehicle.wheels).filter((w:any)=>w.grounded).length;
  await game.action('pause');
  const oldReplay=await decodeReplayFile(Uint8Array.from(readFileSync(fixture+'.tcrreplay')),game.route.id,game.manifest.route.sha256),replay=structuredClone(oldReplay);
  const moved=migrateTankHillReplayPoses(ctx,replay);
  for(let i=0;i<replay.frames.length;i++)for(let j=0;j<replay.frames[i]!.vehicles.length;j++){
   const car=replay.frames[i]!.vehicles[j]!,oldCar=oldReplay.frames[i]!.vehicles[j]!;
   if(car.id==='player'&&Math.hypot(car.x-oldCar.x,car.y-oldCar.y,car.z-oldCar.z)>.01)expect(above(oldCar,oldSurf)).toBeCloseTo(above(car,newSurf),3);
  }
  expect(moved).toBeGreaterThan(5);
  await choose('import-replay',await encodeReplayFile(replay),'tank-hill-replay.tcrreplay');
  expect(game.mode).toBe('replay');expect(game.replay.frames[0].vehicles[0].y).toBeCloseTo(replay.frames[0]!.vehicles[0]!.y,4);
  const metrics={oldSource:before.sourceRevision,offroad,projection,restoredY:save.vehicle.position.y,beforeY:orig.y,oldNative:transform.point(orig),newNative:transform.point(save.vehicle.position),oldPhysicalProgress:before.campaign.progressM,newPhysicalProgress:save.campaign.progressM,oldValidatedProgress:before.campaign.validatedProgressM,newValidatedProgress:save.campaign.validatedProgressM,movedReplayPoses:moved,drivenProgress,bodyDamage,groundedWheels};
  if(process.env.TANK_HILL_RESTORE_METRICS)writeFileSync(process.env.TANK_HILL_RESTORE_METRICS,JSON.stringify(metrics,null,2));console.log(metrics);
  await game.action('replay-exit');expect(made.errors).toEqual([]);
 }finally{await game.dispose();}
},240000);
