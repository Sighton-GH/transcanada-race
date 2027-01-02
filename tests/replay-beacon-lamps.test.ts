import {expect,it,vi} from 'vitest';
import {NullEngine} from '@babylonjs/core/Engines/nullEngine';
import {Scene} from '@babylonjs/core/scene';
import {FreeCamera} from '@babylonjs/core/Cameras/freeCamera';
import {TransformNode} from '@babylonjs/core/Meshes/transformNode';
import {Vector3,Quaternion} from '@babylonjs/core/Maths/math.vector';
import {GameRenderer} from '../src/render/renderer';
import {NightLights} from '../src/render/look/night-lights';
import {createCampaign} from '../src/race/campaign';
import {createVehicleState} from '../src/vehicles';
import type {ReplayFrame,ReplayVehicle} from '../src/race/replay';
import {replayVehicleState} from '../src/render/replay-vehicle';
import {defaultSettings} from '../src/app/settings';

it('gives recorded emergency beacons the same real light pools and glows as live traffic',()=>{
 const engine=new NullEngine(),scene=new Scene(engine),lights=new NightLights(scene);
 try{
  const camera=new FreeCamera('eye',new Vector3(0,2,-10),scene);scene.activeCamera=camera;camera.computeWorldMatrix();
  const playerRoot=new TransformNode('player',scene),policeRoot=new TransformNode('police',scene);policeRoot.position.set(2,1,15);policeRoot.rotationQuaternion=Quaternion.Identity();
  const player=createVehicleState('atlas-v16'),vehicle=createVehicleState('police-sedan',{x:2,y:1,z:15});
  const actor={id:'police',vehicle,lightPhaseS:.1,emergencyLights:true};
  const renderer=Object.create(GameRenderer.prototype) as GameRenderer,settings={...defaultSettings(),reducedMotion:false},setLamps=vi.fn();
  Object.assign(renderer,{scene,settings,mode:'chase',origin:Vector3.Zero(),player:{root:playerRoot},npc:new Map([['police',{root:policeRoot}]]),
   worldActors:{ground:new Map([[actor.id,actor]])},physicalStates:new Map(),visualStates:new Map(),replayFrame:null,seaTime:.1,
   sprayers:[],brightness:{headlights:0,street:0},light:{wetness:0,upload:vi.fn(),setLamps},nightLights:lights,roadScenes:{lamps:()=>[]},aircraftLight:{intensity:0},shadow:null,daylight:3,shelter:1,lampStepS:Infinity});
  const campaign=createCampaign({carId:player.definitionId,vehicleIds:[player.definitionId],seed:42});
  const record:ReplayVehicle={id:'police',carId:vehicle.definitionId,x:2,y:1,z:15,heading:0,speedMps:0,steer:0,wheelAngle:0,damage:0,emergencyLights:true,lightPhaseS:.1};
  const draw=()=>{Reflect.get(renderer,'lightLamps').call(renderer,player,2,false);return {lamps:structuredClone(setLamps.mock.lastCall![0]),glows:lights.glows};};
  const live=draw();expect(live.glows).toBe(1);expect(live.lamps).toHaveLength(1);expect(live.lamps[0]).toMatchObject({kind:'point',range:42});
  const frame:ReplayFrame={timeS:.1,worldUtcMs:campaign.worldUtcMs,progressM:0,vehicles:[record],weather:campaign.weather,events:[]};
  Object.assign(renderer,{replayFrame:frame,visualStates:new Map([['police',replayVehicleState(record)]])});
  // A different live state cannot contaminate this recorded scene.
  actor.emergencyLights=false;actor.lightPhaseS=.8;
  expect(draw()).toEqual(live);
  record.lightPhaseS=.3;const blue=draw();expect(blue.glows).toBe(1);expect(blue.lamps).toHaveLength(1);expect(blue.lamps[0].colour).not.toEqual(live.lamps[0].colour);
  settings.reducedMotion=true;expect(draw()).toEqual({lamps:[],glows:0});settings.reducedMotion=false;
  record.emergencyLights=false;expect(draw()).toEqual({lamps:[],glows:0});
  record.emergencyLights=true;delete record.lightPhaseS;Object.assign(renderer,{seaTime:.1});expect(draw()).toEqual(live);
  frame.vehicles=[];expect(draw()).toEqual({lamps:[],glows:0});
 }finally{lights.dispose();engine.dispose();}
});

it('keeps traffic brake glows visible on a dry day without activating ordinary lamps',()=>{
 const engine=new NullEngine(),scene=new Scene(engine),lights=new NightLights(scene);
 try{
  const camera=new FreeCamera('eye',new Vector3(0,2,-10),scene);scene.activeCamera=camera;camera.computeWorldMatrix();
  const playerRoot=new TransformNode('player',scene),root=new TransformNode('traffic',scene);root.position.set(2,1,15);root.rotationQuaternion=Quaternion.Identity();
  const player=createVehicleState('atlas-v16'),vehicle=createVehicleState('traffic-sedan',{x:2,y:1,z:15});
  const actor={id:'traffic',vehicle,emergencyLights:false,lightPhaseS:0};
  const renderer=Object.create(GameRenderer.prototype) as GameRenderer,setLamps=vi.fn();
  Object.assign(renderer,{scene,settings:defaultSettings(),mode:'chase',origin:Vector3.Zero(),player:{root:playerRoot},npc:new Map([['traffic',{root}]]),worldActors:{ground:new Map([[actor.id,actor]])},physicalStates:new Map(),visualStates:new Map(),replayFrame:null,
   sprayers:[],brightness:{headlights:0,street:0},light:{wetness:0,upload:vi.fn(),setLamps},nightLights:lights,roadScenes:{lamps:()=>[]},aircraftLight:{intensity:0},shadow:null,daylight:3,shelter:1,lampStepS:Infinity});
  const draw=()=>{Reflect.get(renderer,'lightLamps').call(renderer,player,2,false);return {lamps:structuredClone(setLamps.mock.lastCall![0]),glows:lights.glows};};
  vehicle.accelerationMps2=-.6;expect(draw()).toEqual({lamps:[],glows:2});expect(scene.getMeshByName('lamp-glows')?.isEnabled()).toBe(true);
  vehicle.accelerationMps2=-.5;expect(draw()).toEqual({lamps:[],glows:0});
  vehicle.accelerationMps2=-.6;vehicle.destroyed=true;expect(draw()).toEqual({lamps:[],glows:0});vehicle.destroyed=false;
  root.position.z=1200;expect(draw()).toEqual({lamps:[],glows:0});root.position.z=15;
  const record:ReplayVehicle={id:'traffic',carId:vehicle.definitionId,x:2,y:1,z:15,heading:0,speedMps:0,steer:0,wheelAngle:0,damage:0,braking:true};
  const campaign=createCampaign({carId:player.definitionId,vehicleIds:[player.definitionId],seed:42});
  Object.assign(renderer,{replayFrame:{timeS:0,worldUtcMs:campaign.worldUtcMs,progressM:0,vehicles:[record],weather:campaign.weather,events:[]},visualStates:new Map([['traffic',replayVehicleState(record)]])});
  expect(draw()).toEqual({lamps:[],glows:2});
 }finally{lights.dispose();engine.dispose();}
});
