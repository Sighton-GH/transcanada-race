import { expect, it } from 'vitest';
import { FlatOutLine } from '../src/ai/flat-out-line';
import { rivalRoadShape } from '../src/ai/rival-road';
import { createRivals, stepRivals } from '../src/ai/rivals';
import { twoWayLayout } from '../src/world/carriageway';
import type { RouteMetadata } from '../src/race/types';
import { getVehicleDefinition } from '../src/vehicles';
import { stationsForRoute } from '../src/world/fuel-stations';
import { loadRaceWorld } from '../src/world/race-world';
import { raceWorldFetch } from './support/race-world-fetch';

// The whole Horseshoe Bay to Banff route. G05, G08, G09.
const world = loadRaceWorld(raceWorldFetch());

it('the thirstiest rivals reach Banff at race pace: they stop for energy and none runs dry', async () => {
  const { route } = await world, rivals = createRivals(['boreal-absolut', 'aurora-e']).filter(r => ['boreal-absolut', 'aurora-e'].includes(r.carId)).slice(0, 2), lowest = new Map<string, number>();
  const meta: RouteMetadata = { id: route.id, hash: 'full-race', lengthM: route.length, availableLengthM: route.length, complete: true, progressIsContinuous: true, region: '', roadSpeedMps: 27.8, servicePointsM: stationsForRoute(route.id).map(s => s.chainageM), curvatureAt: rivalRoadShape(route) };
  for (const r of rivals) r.releaseS = 0;
  let t = 0; while (t < 20_000 && rivals.some(r => r.status !== 'finished' && r.status !== 'failed')) { t += .1; stepRivals(rivals, .1, t, meta, 1, undefined, []); for (const r of rivals) lowest.set(r.id, Math.min(lowest.get(r.id) ?? 1, r.energy)); }
  expect(new Set(rivals.map(r => r.carId)).size).toBe(2);
  for (const r of rivals) {
    expect(r.status, r.carId).toBe('finished'); expect(lowest.get(r.id)!, r.carId).toBeGreaterThan(.005);
    const averageKmh = r.progressM / r.finishTimeS! * 3.6; expect(averageKmh, r.carId).toBeGreaterThan(215); expect(averageKmh, r.carId).toBeLessThan(280);
  }
}, 120_000);

it('autodrive keeps to its own side of the two-way road and off the edge lines, except in the sharper bends of the freeway', async () => {
  const { route } = await world, def = getVehicleDefinition('atlas-v16'), half = def.widthM / 2; let points = 0, onEdge = 0, across = 0, twoWay = 0;
  for (const from of [0, 200_000, 440_000, 700_000]) {
    const line = new FlatOutLine(route, def);
    for (let s = from + 16; s < from + 20_000; s += 16) {
      const o = line.offsetAt(s), width = route.sample(s).width; points++;
      if (route.undividedAt(s)) { twoWay++; const lanes = twoWayLayout(width); if (o - half < lanes.centreLineM - .05) across++; if (o + half > lanes.rightEdgeM + .05) onEdge++; }
      else if (Math.abs(o) + half > width / 2 - .05) onEdge++;
    }
  }
  expect(twoWay).toBeGreaterThan(2000); expect(across / twoWay).toBeLessThan(.02); expect(onEdge / points).toBeLessThan(.12);
}, 60_000);
