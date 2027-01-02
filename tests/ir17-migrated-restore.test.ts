// @vitest-environment happy-dom
/* eslint-disable @typescript-eslint/no-explicit-any -- exercises the real private game importer */
import {readFileSync} from 'node:fs';
import {expect,it,vi} from 'vitest';
import {realGame,rendererStub,drive} from './support/real-game';
import {decodeSave,ROAD_GEOMETRY_VERSION} from '../src/storage/save';
import {decodeReplayFile} from '../src/race/replay-file';
import type {VehicleState} from '../src/vehicles/types';
import {migrateCanyonSave,migrateCanyonReplay} from '../src/world/canyon-migration';
const mocks=vi.hoisted(()=>({create:vi.fn()}));
vi.mock('../src/render/renderer',()=>({GameRenderer:{create:mocks.create}}));
vi.mock('../src/audio/engine',()=>({GameAudio:class{nodeCount=0;unlock=async()=>undefined;pause=async()=>undefined;setPlaybackHold(){}update(){}playUI(){}playImpact(){return false;}diagnostics(){return {};}updateSettings(){}async dispose(){}}}));
it('imports raw pre-fix v15/v16 and live v2 IR17 saves and replays through the real current dispatcher',async()=>{
 mocks.create.mockImplementation(async(_canvas:unknown,route:unknown)=>rendererStub(route));
 vi.spyOn(globalThis.crypto,'getRandomValues').mockImplementation((into:any)=>into.fill(20261226));
 localStorage.clear();const made=await realGame(),game=made.game as any;
 const choose=async(id:string,content:string|Uint8Array,name:string)=>{const field=document.querySelector<HTMLInputElement>(`#${id}`)!;Object.defineProperty(field,'files',{value:[new File([content as BlobPart],name)],configurable:true});await game.change({target:field});};
 const folder='tests/fixtures/ir17-pose/';
 try{
 for(const name of ['pre-fix-v15','published-v15','pre-fix-v16','live-v2-crop']){
  const raw=readFileSync(folder+name+'.save.json','utf8'), expected=await decodeSave<VehicleState>(raw);
  // Calculate expected transformed pose independently of the actual import;
  // the page receives the unchanged original file, not a reseeded snapshot.
  migrateCanyonSave(game.route,expected);
  expect(expected.canyonVersion).toBe(ROAD_GEOMETRY_VERSION);
  document.querySelector<HTMLElement>('[data-action="saves"]')!.click();await choose('import-save',raw,'save.json');
  expect(game.mode,game.pauseReason).toBe('driving');
  const wheelCount=()=>Object.values(game.vehicle.wheels).filter((w:any)=>w.grounded).length;
  expect(game.vehicle.position.y).toBeCloseTo(expected.vehicle.position.y,3);
  expect(Math.hypot(game.vehicle.position.x-expected.vehicle.position.x,game.vehicle.position.z-expected.vehicle.position.z)).toBeLessThan(.02);
  if(expected.recovery){expect(game.checkpoint.canyonVersion).toBe(ROAD_GEOMETRY_VERSION);expect(game.checkpoint.vehicle.position).toEqual(expected.recovery.vehicle.position);}
  game.input.sample=()=>({throttle:0,brake:1,steer:0,nitro:false});
  await drive(game,10);expect(wheelCount(),name).toBeGreaterThanOrEqual(2);
  await drive(game,110);expect(wheelCount(),name).toBe(4);expect(game.vehicle.damage.body,name).toBe(0);
  // The stock car settles normally on this grade (old-world control ~1.017m).
  const settled=Math.hypot(game.vehicle.position.x-expected.vehicle.position.x,game.vehicle.position.z-expected.vehicle.position.z);
  console.log({name,settledM:settled,wheels:wheelCount(),bodyDamage:game.vehicle.damage.body});
  expect(settled,name).toBeLessThan(1.5);
  await game.action('pause');
  const rawReplay=readFileSync(folder+name+'.tcrreplay'),replay=await decodeReplayFile(rawReplay,game.route.id,game.manifest.route.sha256);
  migrateCanyonReplay(game.route,replay);expect(replay.canyonVersion).toBe(ROAD_GEOMETRY_VERSION);
  await choose('import-replay',rawReplay,'replay.tcrreplay');
  expect(game.mode,name).toBe('replay');expect(game.replay.canyonVersion).toBe(ROAD_GEOMETRY_VERSION);
  for(let j=0;j<replay.frames[0]!.vehicles.length;j++)expect(game.replay.frames[0].vehicles[j].y).toBeCloseTo(replay.frames[0]!.vehicles[j]!.y,4);
  await game.action('replay-exit');await game.action('home');
 }
 }finally{await game.dispose();}
},240000);
