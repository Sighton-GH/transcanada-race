import { describe, expect, it } from 'vitest';
import { canBoardCalgaryFlight } from '../src/race/calgary-boarding';
import type { CalgaryArrival } from '../src/race/calgary-boarding';
import type { CampaignState, RouteMetadata } from '../src/race/types';

const route = { id: 'synthetic-test', hash: 'test-hash', lengthM: 1000,
  availableLengthM: 1000, complete: true, progressIsContinuous: true } satisfies RouteMetadata;
const state = { mode: 'campaign', status: 'finale', paused: false, validatedProgressM: 999.6,
  datasetId: route.id, routeHash: route.hash } satisfies Partial<CampaignState>;
const bay = { centre: { x: 100, y: 8, z: 200 }, heading: Math.PI / 2 };
const car: CalgaryArrival = { centre: { x: 103, y: 8.5, z: 202 }, velocity: { x: 0, y: 0, z: 0 }, groundedWheels: 4, destroyed: false, damaged: false };

describe('fictional Calgary boarding', () => {
  it('allows the stopped race car only inside the rotated 3D bay', () => {
    expect(canBoardCalgaryFlight(state, route, bay, car)).toBe(true);
    expect(canBoardCalgaryFlight(state, route, bay, { ...car, centre: { ...car.centre, z: 203 } })).toBe(false);
    expect(canBoardCalgaryFlight(state, route, bay, { ...car, centre: { ...car.centre, y: 0 } })).toBe(false);
    expect(canBoardCalgaryFlight(state, route, bay, { ...car, groundedWheels: 3 })).toBe(false);
    expect(canBoardCalgaryFlight(state, route, bay, { ...car, destroyed: true })).toBe(false);
    // Round 6: a damaged car that still drives may board; only a totalled one may not.
    expect(canBoardCalgaryFlight(state, route, bay, { ...car, damaged: true })).toBe(true);
  });
  it.each([
    ['reverse', { x: -.151, y: 0, z: 0 }],
    ['lateral', { x: 0, y: 0, z: -.151 }],
    ['vertical', { x: 0, y: .151, z: 0 }],
  ] as const)('rejects %s velocity above the rest threshold', (_kind, velocity) => {
    expect(canBoardCalgaryFlight(state, route, bay, { ...car, velocity })).toBe(false);
  });
  it('rejects nonfinite physical velocity instead of treating it as rest', () => {
    for (const velocity of [{ x: NaN, y: 0, z: 0 }, { x: 0, y: Infinity, z: 0 }, { x: 0, y: 0, z: -Infinity }]) {
      expect(canBoardCalgaryFlight(state, route, bay, { ...car, velocity })).toBe(false);
    }
  });
  it('rejects an excerpt, a break in coverage and unvalidated or unrelated progress', () => {
    for (const patch of [{ complete: false }, { progressIsContinuous: false }, { availableLengthM: 900 }, { availableLengthM: 999.995 }]) {
      expect(canBoardCalgaryFlight(state, { ...route, ...patch }, bay, car)).toBe(false);
    }
    for (const patch of [{ validatedProgressM: 990 }, { validatedProgressM: NaN }, { routeHash: 'different' }, { paused: true },
      { status: 'racing' }, { mode: 'free-drive' }] as const) {
      expect(canBoardCalgaryFlight({ ...state, ...patch }, route, bay, car)).toBe(false);
    }
  });
});
