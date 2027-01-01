// @vitest-environment happy-dom
import {expect,it,vi} from 'vitest';
import {realGame,rendererStub,placeAt,driver,drive} from './support/real-game';
import {PORT_MANN_V11,PORT_MANN_V11_ROWS} from '../src/world/generated/port-mann-v11-geometry';
import {carriagewayLayout} from '../src/world/carriageway';
import {sharedCollectorRowAt} from '../src/world/road-links';
import {getVehicleDefinition} from '../src/vehicles';
import {ROAD_GEOMETRY_VERSION} from '../src/storage/save';
const mocks=vi.hoisted(()=>({create:vi.fn()}));
vi.mock('../src/render/renderer',()=>({GameRenderer:{create:mocks.create}}));
vi.mock('../src/audio/engine',()=>({GameAudio:class{nodeCount=0;unlock=async()=>undefined;pause=async()=>undefined;setPlaybackHold(){}update(){}playUI(){}playImpact(){return false;}diagnostics(){return {};}updateSettings(){}async dispose(){}}}));

it('restores a v11 Port Mann outer through lane and collector without dropping the car off the corrected bridge',async()=>{
 mocks.create.mockImplementation(async(_canvas:unknown,route:unknown)=>rendererStub(route));
 vi.spyOn(console,'warn').mockImplementation(()=>undefined);
 localStorage.clear();const made=await realGame(),game=made.game;
 try{
  game.ui.startOptions(game.vehicle);document.querySelector<HTMLSelectElement>('#start-mode')!.value='free-drive';
  await game.action('begin');game.settings.cornerAssist=false;
  const localStation=45270,section=game.route.sectionAt(localStation),s=localStation+section.offsetM,route=section.route,local=route.sample(localStation),toJoined=route.frame.transformTo(game.route.frame);
  await placeAt(game,s,{speed:0,lane:0,rivalGapM:9000,seed:17});
  const base=game.snapshot();delete base.recovery;
  const old=PORT_MANN_V11_ROWS[(localStation-PORT_MANN_V11.first)/PORT_MANN_V11.step]!,collector=old[5]!;
  for(const [kind,oldOffset,oldHeight] of [['through',carriagewayLayout(old[0]).laneCentresM.at(-1)!,0],['collector',collector[0]+1.8,collector[1]+1.8*collector[6]]] as const){
   const save=structuredClone(base),v=save.vehicle,above=.12+getVehicleDefinition(v.definitionId).cogHeightM;
   v.position=toJoined.point({x:local.x+Math.cos(local.heading)*oldOffset,y:local.y+oldHeight+above,z:local.z-Math.sin(local.heading)*oldOffset});
   const h=game.route.sample(s).heading;v.heading=h;v.rotation={x:0,y:Math.sin(h/2),z:0,w:Math.cos(h/2)};v.lateralSpeedMps=0;v.verticalSpeedMps=0;v.speedMps=0;
   save.canyonVersion=11;save.globalPosition=game.route.frame.toGlobal(v.position);
   await game.restore(save);expect(game.mode,game.pauseReason).toBe('driving');expect(save.canyonVersion).toBe(ROAD_GEOMETRY_VERSION);
   const pose=game.route.frame.transformTo(route.frame).point(game.vehicle.position),p=game.route.project(game.vehicle.position.x,game.vehicle.position.z,s,100),row=sharedCollectorRowAt(route,localStation,1)!;
   expect(Math.abs(p.chainage-s)).toBeLessThan(3);
   if(kind==='collector'){const l=(pose.x-row.x)*row.nx+(pose.z-row.z)*row.nz;expect(l).toBeGreaterThan(row.laneLeft);expect(l).toBeLessThan(row.laneRight);}
   else expect(p.lateral).toBeLessThan(carriagewayLayout(local.width).laneCentresM.at(-1)!+1.8);
   game.campaign.traffic.nextSpawnS=1e9;
   if(kind==='through')driver(game,12,()=>p.lateral,undefined,true);
   else game.input.sample=()=>({throttle:0,brake:1,steer:0,nitro:false});
   const before=game.vehicle.position.y;await drive(game,120);
   expect(game.mode,game.pauseReason).toBe('driving');expect(game.vehicle.position.y).toBeGreaterThan(before-1.5);expect(game.vehicle.damage.body).toBeLessThan(.05);expect(made.errors).toEqual([]);
  }
 }finally{await game.dispose();vi.restoreAllMocks();vi.unstubAllGlobals();vi.unstubAllEnvs();}
},240000);
