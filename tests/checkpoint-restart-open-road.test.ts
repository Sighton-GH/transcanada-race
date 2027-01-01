/**
 * G11/G16: a restart is taken in the open. The 10 km checkpoint at km 200 falls inside the
 * China Bar tunnel, and a restart there put the car back in the bore, facing the dark, with
 * the portal behind it. It now backs up to the mouth, the way it already backs off a closed
 * lane or a car standing in the road (src/race/checkpoint-start.ts).
 *
 * A snowshed is a gallery open at both ends: its restart keeps its place.
 */
import { describe, expect, it } from 'vitest';
import { checkpointStart } from '../src/race/checkpoint-start';
import { createCampaign } from '../src/race/campaign';
import { createVehicleState } from '../src/vehicles';
import { raceWorld } from './support/ground-tiles';
import type { WorldRoute } from '../src/world/route';

const CAR = 'atlas-v16';

/** The stretch of one structure kind around a chainage, in metres. */
function spanAround(route: WorldRoute, at: number): [number, number] {
  const covered = (m: number) => route.sample(m).structure === 'tunnel';
  let from = at, to = at;
  while (from > 0 && covered(from - 1)) from -= 1;
  while (to < route.length - 1 && covered(to + 1)) to += 1;
  return [from, to];
}

function restartAt(route: WorldRoute, at: number): { progressM: number; car: ReturnType<typeof createVehicleState> } {
  const run = createCampaign({ carId: CAR, mode: 'free-drive', seed: 41 });
  run.progressM = at; run.validatedProgressM = at;
  const car = checkpointStart(run, createVehicleState(CAR), route, () => false);
  return { progressM: run.progressM, car };
}

describe('a restart from a checkpoint is taken in the open', () => {
  it('backs the car out of the China Bar tunnel instead of leaving it in the bore', async () => {
    const { route } = await raceWorld();
    // The 10 km interval checkpoint at km 200 is inside this tunnel on main.
    expect(route.sample(200_000).structure).toBe('tunnel');
    const [from] = spanAround(route, 200_000);
    expect(from).toBeLessThan(200_000);
    const { progressM, car } = restartAt(route, 200_000);
    expect(progressM).toBeLessThan(from);
    expect(route.sample(progressM).structure).not.toBe('tunnel');
    // The car itself stands outside the bore, not just the progress counter.
    const where = route.project(car.position.x, car.position.z);
    expect(route.sample(where.chainage).structure).not.toBe('tunnel');
  });

  it('leaves a restart on open road where the driver stopped', async () => {
    const { route } = await raceWorld();
    expect(route.sample(500_000).structure).toBe('road');
    expect(restartAt(route, 500_000).progressM).toBe(500_000);
  });

  it('keeps a restart inside a snowshed, which is open at both ends', async () => {
    const { route } = await raceWorld();
    expect(route.sample(730_300).structure).toBe('tunnel');
    expect(restartAt(route, 730_300).progressM).toBe(730_300);
  });
});
