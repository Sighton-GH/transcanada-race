// @vitest-environment happy-dom
import {expect,it,vi} from 'vitest';
import {realGame,rendererStub,placeAt,driver,drive} from './support/real-game';
import {oldLakeRailRoad} from '../src/world/canyon-migration';
import {getVehicleDefinition} from '../src/vehicles';
const mocks=vi.hoisted(()=>({create:vi.fn()}));
vi.mock('../src/render/renderer',()=>({GameRenderer:{create:mocks.create}}));
vi.mock('../src/audio/engine',()=>({GameAudio:class{nodeCount=0;unlock=async()=>undefined;pause=async()=>undefined;setPlaybackHold(){}update(){}playUI(){}playImpact(){return false;}diagnostics(){return {};}updateSettings(){}async dispose(){}}}));
it('G02/G16 restores a v10 save near a graded Lake Louise railway overpass and drives through the corrected carriageway',async()=>{
 mocks.create.mockImplementation(async(_canvas:unknown,route:unknown)=>rendererStub(route));
 vi.spyOn(console,'warn').mockImplementation(()=>undefined);
 localStorage.clear();const made=await realGame(),game=made.game;
 try{
  game.ui.startOptions(game.vehicle);document.querySelector<HTMLSelectElement>('#start-mode')!.value='free-drive';
  await game.action('begin');game.settings.cornerAssist=false;
  await placeAt(game,879435,{speed:15,lane:.5,rivalGapM:9000,seed:17});
  const save=game.snapshot(),s=save.campaign.progressM,section=game.route.sectionAt(s),a=oldLakeRailRoad(game.route,section.route.source).sample(s-section.offsetM),v=save.vehicle;
  v.position={x:a.x+.5*Math.cos(a.heading),y:a.y+.12+getVehicleDefinition(v.definitionId).cogHeightM,z:a.z-.5*Math.sin(a.heading)};
  v.heading=a.heading;v.rotation={x:0,y:Math.sin(a.heading/2),z:0,w:Math.cos(a.heading/2)};v.velocity={x:15*Math.sin(a.heading),y:0,z:15*Math.cos(a.heading)};
  save.canyonVersion=10;save.globalPosition=game.route.frame.toGlobal(v.position);
  await game.restore(save);expect(game.mode,game.pauseReason).toBe('driving');
  const p=game.route.project(game.vehicle.position.x,game.vehicle.position.z,s,100);
  expect(Math.abs(p.chainage-s)).toBeLessThan(3);expect(p.lateral).toBeCloseTo(.5,1);
  game.campaign.traffic.nextSpawnS=1e9;driver(game,15,()=>.5,undefined,true);
  await drive(game,120*12);
  expect(game.mode,game.pauseReason).toBe('driving');expect(game.campaign.progressM).toBeGreaterThan(879560);
  expect(game.vehicle.damage.body).toBeLessThan(.05);expect(made.errors).toEqual([]);
 }finally{await game.dispose();vi.restoreAllMocks();vi.unstubAllGlobals();vi.unstubAllEnvs();}
},240_000);
