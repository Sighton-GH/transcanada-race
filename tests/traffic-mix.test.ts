import { it, expect } from 'vitest';
import { freightShare } from '../src/ai/traffic';
import { roadModels, roadModelOf } from '../src/render/road-models';
import { getVehicleDefinition } from '../src/vehicles';

it('adds night and mountain freight and favours summer campers with stable ids', () => {
  const region = 'Rocky Mountains';
  expect(freightShare({ region, hour: 2 })).toBeGreaterThan(freightShare({ region, hour: 12 }));
  expect(freightShare({ region, hour: 12 })).toBeGreaterThan(freightShare({ hour: 12 }));
  const def = getVehicleDefinition('traffic-van');
  const count = (season: string) =>
    Array.from({ length: 1000 }, (_, i) => roadModels(def)[roadModelOf(def, 'traffic-' + i, season)]!.id).filter(
      (id) => id === 'camper',
    ).length;
  expect(count('summer')).toBeGreaterThan(count('winter'));
});

import { trafficPreview } from '../src/ai/far-traffic';
import type { WorldRoute } from '../src/world/route';

it('reuses civilian preview stations without aliasing routes, directions or distant bends', () => {
  let reads = 0;
  const route = { stationCount: 0, stationFrom: () => 0, sample: (chainage: number) => ({ chainage, heading: ++reads }) } as unknown as WorldRoute;
  const east = trafficPreview(route, 1);
  expect(east(101.24)).toBe(east(100.8));
  expect(east(101.26).chainage).toBe(101.5);
  expect(trafficPreview(route, -1)(101)).not.toBe(east(101));
  expect(trafficPreview({ ...route } as WorldRoute, 1)(101)).not.toBe(east(101));
  expect(east(101 + 8192).chainage).toBe(8293);
  expect(east(101).chainage).toBe(101);
});
