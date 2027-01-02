import { expect, it } from 'vitest';
import { raceWorld } from './support/ground-tiles';
import { oldLakeLouiseRoad, migrateCanyonSave, migrateCanyonReplay } from '../src/world/canyon-migration';
import { ROAD_GEOMETRY_VERSION, type GameSnapshot } from '../src/storage/save';
import { westboundAt } from '../src/world/westbound';
import { carriagewayLayout } from '../src/world/carriageway';
import { createCampaign } from '../src/race/campaign';
import { createVehicleState, type VehicleState } from '../src/vehicles';
import type { ReplayData, ReplayVehicle } from '../src/race/replay';

it('G12 preserves a free-drive player and replay on the mapped westbound Lake Louise carriageway during a v9 save migration', async () => {
  const { route, sections } = await raceWorld(), section = sections.at(-1)!;
  const old = oldLakeLouiseRoad(route, section.world.route.source);
  const failures: unknown[] = [], results: unknown[] = [];
  for (const station of [879485, 887030, 892490]) {
    const local = station - section.offsetM;
    const west = westboundAt(old, local, 'lake-louise-v9')!;
    const lane = carriagewayLayout(west.width).laneCentresM[0]!;
    const position = { x: west.x - Math.cos(west.heading) * lane, y: west.y - .02 * lane + .8, z: west.z + Math.sin(west.heading) * lane };
    // Production save progress uses the route projection of the player's actual position.
    const progressM = section.offsetM + old.project(position.x, position.z, local, 100).chainage;
    const car = createVehicleState('atlas-v16', position); car.heading = station === 887030 ? west.heading : west.heading + Math.PI; car.speedMps = 22;
    const campaign = createCampaign({ carId: car.definitionId, mode: 'free-drive' }); campaign.progressM = progressM;
    const save: GameSnapshot<VehicleState> = { canyonVersion: 9, schemaVersion: 1, releaseId: 'v9', datasetId: route.id, routeHash: 'v9', campaign, vehicle: car, globalPosition: route.frame.toGlobal(car.position), settingsRef: 'settings' };
    save.recovery = structuredClone(save);
    const recorded: ReplayVehicle = { id: 'player', carId: car.definitionId, ...position, heading: car.heading, speedMps: 22, steer: 0, wheelAngle: 0, damage: 0 };
    const replay = { canyonVersion: 9, frames: [{ progressM, vehicles: [recorded] }] } as ReplayData;
    const originalHeading = car.heading;
    const inconsistent = structuredClone(save);
    inconsistent.campaign.progressM += 50;
    const inconsistentBefore = structuredClone(inconsistent.vehicle.position);
    migrateCanyonSave(route, inconsistent);
    expect(inconsistent.vehicle.position).toEqual(inconsistentBefore);
    migrateCanyonSave(route, save); migrateCanyonReplay(route, replay);
    const target = westboundAt(route, progressM)!;
    const targetLane = carriagewayLayout(target.width).laneCentresM[0]!;
    const previous = westboundAt(old, progressM-section.offsetM, 'lake-louise-v9')!;
    const previousLane = carriagewayLayout(previous.width).laneCentresM[0]!;
    const px = position.x-(previous.x-Math.cos(previous.heading)*previousLane), pz = position.z-(previous.z+Math.sin(previous.heading)*previousLane);
    const turn=target.heading-previous.heading, c=Math.cos(turn), d=Math.sin(turn);
    const targetX=target.x-Math.cos(target.heading)*targetLane+px*c+pz*d;
    const targetZ=target.z+Math.sin(target.heading)*targetLane+pz*c-px*d;
    for (const [kind, pose] of [['save', save.vehicle.position], ['checkpoint', save.recovery!.vehicle.position], ['replay', recorded]] as const) {
      const error = Math.hypot(pose.x-targetX,pose.z-targetZ);
      results.push({station, progressM, kind, error});
      if (error > .001) failures.push({station, progressM, kind, error, before:position, after:pose, targetX,targetZ});
    }
    expect(save.vehicle.heading).toBeCloseTo(originalHeading+turn, 8);
    expect(recorded.heading).toBeCloseTo(originalHeading+turn, 8);
    expect(save.globalPosition).toEqual(route.frame.toGlobal(save.vehicle.position));
    expect(save.canyonVersion).toBe(ROAD_GEOMETRY_VERSION);
    expect(replay.canyonVersion).toBe(ROAD_GEOMETRY_VERSION);
  }
  console.log(JSON.stringify({results,failures})); expect(failures).toEqual([]);
});
