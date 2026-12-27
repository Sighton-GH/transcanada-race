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
