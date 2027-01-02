import { createHash } from 'node:crypto';
import { expect, it } from 'vitest';
import { PhysicsWorld } from '../src/app/physics-world';
import { createCampaign } from '../src/race/campaign';
import { decodeSave, encodeSave, type GameSnapshot } from '../src/storage/save';
import { createVehicleState, validateVehicleState, type VehicleState } from '../src/vehicles';
import { oldLakeLouiseRoad, migrateCanyonSave } from '../src/world/canyon-migration';
import { carriagewayLayout } from '../src/world/carriageway';
import { westboundAt } from '../src/world/westbound';
import { raceWorld } from './support/ground-tiles';

function canonical(value: unknown): string {
 if(value===null||typeof value!=='object')return JSON.stringify(value);
 if(Array.isArray(value))return `[${value.map(canonical).join(',')}]`;
 const object=value as Record<string,unknown>;
 return `{${Object.keys(object).sort().map(k=>`${JSON.stringify(k)}:${canonical(object[k])}`).join(',')}}`;
}
const envelope=(snapshot:GameSnapshot<VehicleState>)=>JSON.stringify({format:'transcanada-race-save',version:1,checksum:createHash('sha256').update(canonical(snapshot)).digest('hex'),snapshot});
const flat={positions:new Float32Array([-50,0,-50,50,0,-50,-50,0,100,50,0,100]),indices:new Uint32Array([0,2,1,1,2,3])};
it('rejects individually finite float32 spin whose world-frame migration overflows a body component',async()=>{
 const {route,sections}=await raceWorld(),section=sections.at(-1)!,old=oldLakeLouiseRoad(route,section.world.route.source),local=879485-section.offsetM;
 const west=westboundAt(old,local,'lake-louise-v9')!,lane=carriagewayLayout(west.width).laneCentresM[0]!;
 const position={x:west.x-Math.cos(west.heading)*lane,y:west.y-.02*lane+.8,z:west.z+Math.sin(west.heading)*lane};
 const progressM=section.offsetM+old.project(position.x,position.z,local,100).chainage;
 const turn=westboundAt(route,progressM)!.heading-westboundAt(old,progressM-section.offsetM,'lake-louise-v9')!.heading;
 expect(Math.abs(turn)).toBeGreaterThan(1e-6);
 const car=createVehicleState('atlas-v16',position);car.heading=west.heading;
 const mag=3.40282e38;car.angularVelocity={x:mag,y:0,z:Math.sign(turn)*mag};
 expect(Object.values(car.angularVelocity).every(n=>Number.isFinite(Math.fround(n)))).toBe(true);
 expect(Number.isFinite(Math.fround(Math.hypot(...Object.values(car.angularVelocity))))).toBe(false);
 expect(Number.isFinite(Math.fround(mag*Math.cos(turn)+Math.sign(turn)*mag*Math.sin(turn)))).toBe(false);
 const campaign=createCampaign({carId:car.definitionId});campaign.progressM=progressM;
 const snapshot:GameSnapshot<VehicleState>={canyonVersion:9,schemaVersion:1,releaseId:'v9',datasetId:route.id,routeHash:'fixture',campaign,vehicle:car,globalPosition:route.frame.toGlobal(position),settingsRef:'settings'};
 // If the former validator admits this envelope, demonstrate the real late restore rejection after migration.
 if(validateVehicleState(car)){
  const loaded=await decodeSave<VehicleState>(envelope(snapshot));migrateCanyonSave(route,loaded);
  const state={...loaded.vehicle,position:{x:0,y:.8,z:0}};
  expect(Object.values(state.angularVelocity!).some(n=>!Number.isFinite(Math.fround(n)))).toBe(true);
  const world=await PhysicsWorld.create(flat,null,createVehicleState('atlas-v16',{x:0,y:.8,z:0}));
  try{expect(()=>world.setVehicle(state)).toThrow('Invalid vehicle state')}finally{world.dispose()}
 }
 await expect(decodeSave(envelope(snapshot))).rejects.toMatchObject({code:'invalid'});
 await expect(encodeSave(snapshot)).rejects.toMatchObject({code:'invalid'});
},60000);
