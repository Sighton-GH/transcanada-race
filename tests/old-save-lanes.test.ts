/** G16: a car of an old save or replay that came the other way comes back in a lane of the other direction's own road, also where that road was mirrored across wide grass before. */
import { readdirSync, readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { expect, it } from 'vitest';
import { decodeReplayFile } from '../src/race/replay-file';
import type { GameSnapshot } from '../src/storage/save';
import type { VehicleState } from '../src/vehicles/types';
import { migrateCanyonReplay, migrateCanyonSave } from '../src/world/canyon-migration';
import { carriagewayLayout } from '../src/world/carriageway';
import { westboundAt } from '../src/world/westbound';
import { raceWorld } from './support/ground-tiles';

const FOLDER = 'tests/fixtures/old-saves', files = readdirSync(FOLDER);
/** Metres from the nearest lane's middle on the other direction's own road, or null where it has none. */
async function offLane(at: { x: number; z: number }, near: number): Promise<number | null> {
  const { route } = await raceWorld(); let s = near, west = westboundAt(route, s); if (!west) return null;
  for (let i = 0; i < 6 && west; i++) { s += (at.x - west.x) * Math.sin(west.heading) + (at.z - west.z) * Math.cos(west.heading); west = westboundAt(route, s); }
  if (!west) return null;
  const right = -((at.x - west.x) * Math.cos(west.heading) - (at.z - west.z) * Math.sin(west.heading));
  return Math.min(...carriagewayLayout(west.width).laneCentresM.map(m => Math.abs(m - right)));
}

it('puts the oncoming cars of every old save in their lanes', async () => {
  const { route } = await raceWorld(); let cars = 0; const off: string[] = [];
  for (const name of files.filter(f => f.endsWith('.json.gz'))) {
    const { snapshot } = JSON.parse(gunzipSync(readFileSync(`${FOLDER}/${name}`)).toString()) as { snapshot: GameSnapshot<VehicleState> }; migrateCanyonSave(route, snapshot);
    for (const actor of snapshot.campaign.worldActors?.ground ?? []) {
      if (actor.direction > 0) continue; const m = await offLane(actor.vehicle.position, actor.progressM); if (m === null) continue; cars++;
      if (m > .6) off.push(`${name} ${actor.id}: ${m.toFixed(1)} m`);
    }
  }
  expect(cars).toBeGreaterThan(20); expect(off).toEqual([]);
}, 60_000);

it('puts the rivals of every old save on the road, as far from its middle and as high over it as they were', async () => {
  const { route } = await raceWorld(); let moved = 0; const off: string[] = [];
  for (const name of files.filter(f => f.endsWith('.json.gz'))) {
    const { snapshot } = JSON.parse(gunzipSync(readFileSync(`${FOLDER}/${name}`)).toString()) as { snapshot: GameSnapshot<VehicleState> }, was = structuredClone(snapshot.campaign.rivals); migrateCanyonSave(route, snapshot);
    snapshot.campaign.rivals.forEach((rival, i) => {
      const { x, y, z } = rival.vehicle.position, p = route.project(x, z, rival.progressM, 400); if (x !== was[i]!.vehicle.position.x) moved++;
      if (Math.abs(p.lateral) > 9 || Math.abs(y - p.sample.y) > 1.2) off.push(`${name} ${rival.id} at ${rival.progressM.toFixed(0)}: ${p.lateral.toFixed(1)} m aside, ${(y - p.sample.y).toFixed(1)} m up`);
    });
  }
  expect(moved).toBeGreaterThan(20); expect(off).toEqual([]);
}, 60_000);

it('puts the oncoming cars of every old replay in their lanes', async () => {
  const { route, manifest } = await raceWorld(); let cars = 0; const off: string[] = [];
  for (const name of files.filter(f => f.endsWith('.tcrreplay'))) {
    const replay = await decodeReplayFile(readFileSync(`${FOLDER}/${name}`), route.id, manifest.route.sha256); migrateCanyonReplay(route, replay);
    for (const frame of replay.frames) for (const car of frame.vehicles) {
      const { lateral, chainage } = route.project(car.x, car.z, frame.progressM, 1500); if (car.id === 'player' || lateral > -15) continue;
      const m = await offLane(car, chainage); if (m === null) continue; cars++; if (m > .8) off.push(`${name} ${car.id} at ${frame.timeS}: ${m.toFixed(1)} m`);
    }
  }
  expect(cars).toBeGreaterThan(50); expect([...new Set(off)]).toEqual([]);
}, 60_000);
