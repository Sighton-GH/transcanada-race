import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { alignments } from '../src/world/generated/alignments';
import { migrateCanyonSave, oldRoad } from '../src/world/canyon-migration';
import { prepareHopeCorridor, easeCorridor, WorldRoute, type RoutePackage } from '../src/world/route';
import { createVehicleState } from '../src/vehicles';
import { createCampaign } from '../src/race/campaign';
import type { GameSnapshot } from '../src/storage/save';
import type { VehicleState } from '../src/vehicles/types';

function fixture(){
  const data = JSON.parse(readFileSync('assets/geodata/hope-drive/world/route-b49a78331277f987.json','utf8')) as RoutePackage;
  const source = new WorldRoute(structuredClone(data));
  prepareHopeCorridor(data); easeCorridor(data);
  const route = new WorldRoute(data,source), old = oldRoad(route,source);
  // Pick a real surveyed alignment station with a nontrivial heading correction.
  let station=0, turn=0;
  for(const span of alignments[route.id] ?? []) for(let s=span.from+20;s<span.to-20;s+=100){
    const difference=route.sample(s).heading-old.sample(s).heading;
    if(Math.abs(Math.sin(difference))>Math.abs(Math.sin(turn))){turn=difference;station=s;}
  }
  expect(Math.abs(Math.sin(turn))).toBeGreaterThan(.02);
  const p=old.sample(station), car=createVehicleState('atlas-v16',{x:p.x,y:p.y+.8,z:p.z});
  car.heading=p.heading;
  const campaign=createCampaign({carId:car.definitionId}); campaign.progressM=station;
  const save:GameSnapshot<VehicleState>={schemaVersion:1,canyonVersion:1,releaseId:'legacy-alignment-fixture',datasetId:route.id,routeHash:'legacy-fixture',campaign,vehicle:car,globalPosition:old.frame.toGlobal(car.position),settingsRef:'settings-v1'};
  return {route,save,turn,station};
}

it('rotates saved world angular velocity with the corrected legacy road pose and only once',()=>{
  const {route,save,turn,station}=fixture(), car=save.vehicle;
  car.angularVelocity={x:2,y:3,z:-4}; car.yawRate=.8;
  save.recovery=structuredClone(save);
  const expected={x:2*Math.cos(turn)-4*Math.sin(turn),y:3,z:-4*Math.cos(turn)-2*Math.sin(turn)};
  migrateCanyonSave(route,save);
  expect(car.heading).toBeCloseTo(route.sample(station).heading,6);
  for(const item of [save,save.recovery!]){
    expect(item.vehicle.angularVelocity!.x).toBeCloseTo(expected.x,8);
    expect(item.vehicle.angularVelocity!.y).toBe(expected.y);
    expect(item.vehicle.angularVelocity!.z).toBeCloseTo(expected.z,8);
    expect(item.vehicle.yawRate).toBe(.8);
  }
  const once=structuredClone(save); migrateCanyonSave(route,save);expect(save).toEqual(once);
});
