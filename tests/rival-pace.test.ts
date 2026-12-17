// Rivals at race pace when out of sight (realism audit item 2, 17 Dec 2026). 06-RACER-AI, D39.
import { describe, expect, it } from 'vitest';
import { createRivals, stepRivals } from '../src/ai/rivals';
import { rivalCornerLimitMps, rivalCruiseSpeedMps, rivalTrafficFactor, routeCurvatureSampler } from '../src/ai/rival-pace';
import { getVehicleDefinition, VEHICLES } from '../src/vehicles';
import type { RouteMetadata } from '../src/race/types';

const kmh = (mps: number) => mps * 3.6;
const ROAD = 100 / 3.6;

describe('open-road rival pace', () => {
  it('runs at about twice a 100 km/h limit, spread by driver pace, within the car', () => {
    const def = getVehicleDefinition('atlas-v16');
    const slow = rivalCruiseSpeedMps(def, { pace: .79 }, ROAD, 1, 0), fast = rivalCruiseSpeedMps(def, { pace: .95 }, ROAD, 1, 0);
    expect(kmh(slow)).toBeGreaterThan(200); expect(kmh(fast)).toBeLessThan(240); expect(fast).toBeGreaterThan(slow);
    for (const car of VEHICLES) expect(rivalCruiseSpeedMps(car, { pace: 1 }, 60, 1, 0)).toBeLessThanOrEqual(car.stockTopSpeedMps * .85 + 1e-9);
  });
  it('slows on a wet road and with engine damage', () => {
    const def = getVehicleDefinition('atlas-v16'), dry = rivalCruiseSpeedMps(def, { pace: .9 }, ROAD, 1, 0);
    expect(rivalCruiseSpeedMps(def, { pace: .9 }, ROAD, .65, 0)).toBeLessThan(dry);
    expect(rivalCruiseSpeedMps(def, { pace: .9 }, ROAD, 1, .5)).toBeLessThan(dry);
  });
});

describe('bends and traffic', () => {
  const def = getVehicleDefinition('atlas-v16');
  // 5 km straight, a 250 m radius bend from 5 km to 5.4 km, then straight again.
  const bendAt = (s: number) => s >= 5000 && s <= 5400 ? 1 / 250 : 0;
  it('brakes for a bend ahead and takes it near its corner speed', () => {
    const corner = Math.sqrt(9.80665 * .55 / (1 / 250));
    expect(rivalCornerLimitMps(bendAt, 5100, 20000, 40, def, 1)).toBeCloseTo(corner, 0);
    expect(rivalCornerLimitMps(bendAt, 4800, 20000, 60, def, 1)).toBeLessThan(60);
    expect(rivalCornerLimitMps(bendAt, 1000, 20000, 60, def, 1)).toBe(Infinity);
  });
  it('traffic ahead costs pace but never stops a rival', () => {
    expect(rivalTrafficFactor(undefined, 0)).toBe(1);
    const cars = (n: number) => Array.from({ length: n }, (_, i) => ({ progressM: 50 + i * 20, direction: 1 as const }));
    expect(rivalTrafficFactor(cars(2), 0)).toBeCloseTo(1 / 1.2, 9);
    expect(rivalTrafficFactor(cars(9), 0)).toBe(.6);
    expect(rivalTrafficFactor([{ progressM: 50, direction: -1 }, { progressM: 500, direction: 1 }], 0)).toBe(1);
  });
  it('reads curvature from route headings', () => {
    const radius = 400, sample = (s: number) => ({ heading: s < 1000 ? 0 : (s - 1000) / radius });
    const curvatureAt = routeCurvatureSampler(sample, 3000);
    expect(curvatureAt(500)).toBeCloseTo(0, 9);
    expect(curvatureAt(2000)).toBeCloseTo(1 / radius, 6);
  });
  it('an unseen rival is fast on the straight and slows through the bend', () => {
    const route: RouteMetadata = { id: 'pace-fixture', hash: 'x', lengthM: 20000, availableLengthM: 20000, complete: true, progressIsContinuous: true,
      roadSpeedMps: ROAD, curvatureAt: bendAt };
    const [rival] = createRivals(['atlas-v16']).slice(0, 1);
    rival!.releaseS = 0;
    let t = 0, onStraight = 0, inBend = Infinity;
    while (rival!.progressM < 5400 && t < 300) {
      t += 1 / 60; stepRivals([rival!], 1 / 60, t, route, 1);
      if (rival!.progressM > 2500 && rival!.progressM < 3500) onStraight = Math.max(onStraight, rival!.speedMps);
      if (rival!.progressM > 5050 && rival!.progressM < 5350) inBend = Math.min(inBend, rival!.speedMps);
    }
    expect(kmh(onStraight)).toBeGreaterThan(180);
    expect(inBend).toBeLessThan(Math.sqrt(9.80665 * .55 * 250) + 3);
  });
});
