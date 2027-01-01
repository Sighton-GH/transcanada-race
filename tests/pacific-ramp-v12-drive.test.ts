// @vitest-environment happy-dom
import {expect,it,vi} from 'vitest';
import {realGame,rendererStub,placeAt,drive} from './support/real-game';
import {PACIFIC_V12_ROWS} from '../src/world/generated/pacific-ramp-v12';
import {linkPlans} from '../src/world/road-links';
import {getVehicleDefinition} from '../src/vehicles';
import {ROAD_GEOMETRY_VERSION} from '../src/storage/save';
import type {RaceWorld} from '../src/world/race-world';
const mocks=vi.hoisted(()=>({create:vi.fn()}));
vi.mock('../src/render/renderer',()=>({GameRenderer:{create:mocks.create}}));
vi.mock('../src/audio/engine',()=>({GameAudio:class{nodeCount=0;unlock=async()=>undefined;pause=async()=>undefined;setPlaybackHold(){}update(){}playUI(){}playImpact(){return false;}diagnostics(){return {};}updateSettings(){}async dispose(){}}}));

it('restores a v12 drive on the old Pacific Way ramp without burying the car in the corrected surface',async()=>{
 mocks.create.mockImplementation(async(_canvas:unknown,route:unknown)=>rendererStub(route));
 vi.spyOn(console,'warn').mockImplementation(()=>undefined);
 localStorage.clear();const made=await realGame(),game=made.game;
 try{
  game.ui.startOptions(game.vehicle);document.querySelector<HTMLSelectElement>('#start-mode')!.value='free-drive';
  await game.action('begin');game.settings.cornerAssist=false;
  const section=(game.race as RaceWorld).sections.find(q=>q.world.route.id==='hwy1-cache-creek-kamloops-dev-v1')!,route=section.world.route,group=linkPlans(route,76740,78374).find(q=>q.spec.id==='367-77557')!;
  const row=group.links.find(q=>q.spec.id==='r15')!.rows[53]!,old=PACIFIC_V12_ROWS.r15![53]!,s=row.s+section.offsetM,offset=(row.laneLeft+row.laneRight)/2,toJoined=route.frame.transformTo(game.route.frame);
  await placeAt(game,s,{speed:0,lane:0,rivalGapM:9000,seed:17});const save=game.snapshot();delete save.recovery;
  const v=save.vehicle,above=.12+getVehicleDefinition(v.definitionId).cogHeightM;
  v.position=toJoined.point({x:row.x+row.nx*offset,y:old[1]+old[2]*offset+above,z:row.z+row.nz*offset});
  const h=Math.atan2(-row.nz,row.nx);v.heading=h;v.rotation={x:0,y:Math.sin(h/2),z:0,w:Math.cos(h/2)};v.lateralSpeedMps=0;v.verticalSpeedMps=0;v.speedMps=0;
  save.canyonVersion=12;save.globalPosition=game.route.frame.toGlobal(v.position);
  const wanted=toJoined.point({x:row.x+row.nx*offset,y:row.y+row.tilt*offset+above,z:row.z+row.nz*offset});
  await game.restore(save);expect(game.mode,game.pauseReason).toBe('driving');expect(save.canyonVersion).toBe(ROAD_GEOMETRY_VERSION);
  expect(Math.abs(game.vehicle.position.y-wanted.y)).toBeLessThan(.04);
  game.campaign.traffic.nextSpawnS=1e9;game.input.sample=()=>({throttle:0,brake:1,steer:0,nitro:false});
  await drive(game,120);expect(game.mode,game.pauseReason).toBe('driving');expect(game.vehicle.position.y).toBeGreaterThan(wanted.y-1);expect(game.vehicle.damage.body).toBeLessThan(.05);expect(made.errors).toEqual([]);
 }finally{await game.dispose();vi.restoreAllMocks();vi.unstubAllGlobals();vi.unstubAllEnvs();}
},240000);
