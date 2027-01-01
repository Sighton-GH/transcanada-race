// @vitest-environment happy-dom
import {expect,it,vi} from 'vitest';
import {realGame,rendererStub,placeAt,driver,drive} from './support/real-game';
const mocks=vi.hoisted(()=>({create:vi.fn()}));
vi.mock('../src/render/renderer',()=>({GameRenderer:{create:mocks.create}}));
vi.mock('../src/audio/engine',()=>({GameAudio:class{nodeCount=0;unlock=async()=>undefined;pause=async()=>undefined;setPlaybackHold(){}update(){}playUI(){}playImpact(){return false;}diagnostics(){return {};}updateSettings(){}async dispose(){}}}));
it('drives across both precisely remapped Quartz Creek joints without a pavement step or impact',async()=>{
 mocks.create.mockImplementation(async(_canvas:unknown,route:unknown)=>rendererStub(route));vi.spyOn(console,'warn').mockImplementation(()=>undefined);localStorage.clear();const made=await realGame(),game=made.game;
 try{
  game.ui.startOptions(game.vehicle);document.querySelector<HTMLSelectElement>('#start-mode')!.value='free-drive';await game.action('begin');game.settings.cornerAssist=false;
  const start=761030;await placeAt(game,start,{speed:16,lane:2,rivalGapM:9000,seed:17});game.campaign.traffic.nextSpawnS=1e9;driver(game,16,()=>2,undefined,true);
  await drive(game,120*23);expect(game.mode,game.pauseReason).toBe('driving');expect(game.campaign.progressM).toBeGreaterThan(761320);expect(game.vehicle.damage.body).toBeLessThan(.05);expect(made.errors).toEqual([]);
 }finally{await game.dispose();vi.restoreAllMocks();vi.unstubAllGlobals();vi.unstubAllEnvs();}
},240000);
