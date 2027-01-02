import { describe, expect, it } from 'vitest';
import { fieldModels, fieldPaceOrder, fieldVehicleIds, STAGE_MINUTES } from '../src/ai/field-pace';
import { rivalRoadShape } from '../src/ai/rival-road';
import { castBySkill, createRivals, stepRivals } from '../src/ai/rivals';
import type { RouteMetadata } from '../src/race/types';
import { VEHICLES } from '../src/vehicles';
import { stationsForRoute } from '../src/world/fuel-stations';
import { loadRaceWorld } from '../src/world/race-world';
import { raceWorldFetch } from './support/race-world-fetch';

/** The field a player's car meets (D39): fifteen rivals in cars about as quick as it is. */
describe('the field is drawn around the player\'s car', () => {
  const ids = VEHICLES.map(car => car.id);
  it('has a stage time for every car of the roster and for no other', () => { expect(Object.keys(STAGE_MINUTES).sort()).toEqual([...ids].sort()); });
  it('gives each of the fifteen rivals a car within 5% of the player\'s, in at least three models, the player\'s own among them', () => {
    for (const id of ids) {
      const field = fieldVehicleIds(id); expect(field, id).toHaveLength(15); expect(field, id).toContain(id); expect(new Set(field).size, id).toBeGreaterThanOrEqual(3);
      for (const car of field) expect(Math.abs(STAGE_MINUTES[car]! / STAGE_MINUTES[id]! - 1), `${id} against ${car}`).toBeLessThanOrEqual(.05);
    }
  });
  it('has quicker and slower cars than the player\'s where the roster has them', () => {
    for (const id of fieldPaceOrder().slice(2, -3)) { const times = fieldModels(id).map(car => STAGE_MINUTES[car]!); expect(Math.min(...times), id).toBeLessThan(STAGE_MINUTES[id]!); expect(Math.max(...times), id).toBeGreaterThan(STAGE_MINUTES[id]!); }
  });
  it('puts the best driver in the player\'s own model and its rivals in the nearest ones', () => {
    for (const id of ids) { const field = fieldVehicleIds(id), best = castBySkill(); expect(field[best[0]!]).toBe(id); expect(new Set(best.slice(0, 3).map(i => field[i])).size).toBe(3); }
  });
  it('refuses a car without a stage time', () => { expect(() => fieldVehicleIds('no-such-car')).toThrow(/No stage time/); });
});

it('the stage times still hold: the quickest, a middling and the slowest petrol car driven again', async () => {
  const { route } = await loadRaceWorld(raceWorldFetch());
  const meta: RouteMetadata = { id: route.id, hash: 'pace', lengthM: route.length, availableLengthM: route.length, complete: true, progressIsContinuous: true, region: '', roadSpeedMps: 27.8, servicePointsM: stationsForRoute(route.id).map(s => s.chainageM), curvatureAt: rivalRoadShape(route) };
  for (const id of ['meridian-h', 'monarch-ss', 'kestrel-918']) {
    const rival = createRivals([id])[0]!; rival.traits = { pace: .9, caution: .87, efficiency: .93, consistency: .95 }; rival.releaseS = 0;
    let t = 0; while (t < 20_000 && rival.status !== 'finished' && rival.status !== 'failed') { t += .1; stepRivals([rival], .1, t, meta, 1, undefined, []); }
    expect(rival.status, id).toBe('finished'); expect(Math.abs(rival.finishTimeS! / 60 / STAGE_MINUTES[id]! - 1), `${id}: ${(rival.finishTimeS! / 60).toFixed(1)} min`).toBeLessThan(.01);
  }
}, 180_000);
