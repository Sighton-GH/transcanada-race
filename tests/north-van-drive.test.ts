// @vitest-environment happy-dom
import {expect,it,vi} from 'vitest';
import {realGame,rendererStub,placeAt,driver,drive} from './support/real-game';
import {oldRoad} from '../src/world/canyon-migration';
import {getVehicleDefinition} from '../src/vehicles';
const mocks=vi.hoisted(()=>({create:vi.fn()}));
vi.mock('../src/render/renderer',()=>({GameRenderer:{create:mocks.create}}));
vi.mock('../src/audio/engine',()=>({GameAudio:class{nodeCount=0;unlock=async()=>undefined;pause=async()=>undefined;setPlaybackHold(){}update(){}playUI(){}playImpact(){return false;}diagnostics(){return {};}updateSettings(){}async dispose(){}}}));
it('G02/G16 restores a v2 save from the old North Vancouver road and drives through the corrected interchange',async()=>{
 mocks.create.mockImplementation(async(_canvas:unknown,route:unknown)=>rendererStub(route));
 vi.spyOn(console,'warn').mockImplementation(()=>undefined);
 localStorage.clear();const made=await realGame(),game=made.game;
 try{
  game.ui.startOptions(game.vehicle);document.querySelector<HTMLSelectElement>('#start-mode')!.value='free-drive';
  await game.action('begin');game.settings.cornerAssist=false;
  await placeAt(game,20950,{speed:18,lane:1.6,rivalGapM:9000,seed:17});
  const save=game.snapshot(),station=save.campaign.progressM,source=game.route.sectionAt(station).route.source;
  const a=oldRoad(game.route,source).sample(station),v=save.vehicle;
  v.position={x:a.x+1.6*Math.cos(a.heading),y:a.y+.12+getVehicleDefinition(v.definitionId).cogHeightM,z:a.z-1.6*Math.sin(a.heading)};
  v.heading=a.heading;v.rotation={x:0,y:Math.sin(a.heading/2),z:0,w:Math.cos(a.heading/2)};v.velocity={x:18*Math.sin(a.heading),y:0,z:18*Math.cos(a.heading)};
  save.canyonVersion=2;save.globalPosition=game.route.frame.toGlobal(v.position);
  await game.restore(save);expect(game.mode,game.pauseReason).toBe('driving');
  const p=game.route.project(game.vehicle.position.x,game.vehicle.position.z,station,100);
  expect(Math.abs(p.chainage-station)).toBeLessThan(3);expect(p.lateral).toBeCloseTo(1.6,1);
  game.campaign.traffic.nextSpawnS=1e9;driver(game,18,()=>1.6,undefined,true);
  await drive(game,120*12);
  expect(game.mode,game.pauseReason).toBe('driving');expect(game.campaign.progressM).toBeGreaterThan(21110);
  expect(game.vehicle.damage.body).toBeLessThan(.05);expect(made.errors).toEqual([]);
 }finally{await game.dispose();vi.restoreAllMocks();vi.unstubAllGlobals();vi.unstubAllEnvs();}
},240_000);
