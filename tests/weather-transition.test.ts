import { expect, it } from 'vitest';
import { createWeather, stepWeather, weatherGrip } from '../src/race/weather';
import type { Season } from '../src/race/types';

// G10 weather: a change of weather must never step the grip the tyres feel. Snow used to arrive while the
// rain or fog intensity was still full, which took grip from 0.96 to 0.57 between two physics steps.
const REGION = 'Columbia Mountains, British Columbia';
const FOUR_HOURS_S = 14_400;

function run(season: Season, seed: number) {
  const state = createWeather(seed, season, 'rain');
  let previous = weatherGrip(state), worstStep = 0, lowest = previous, changes = 0, kind = state.kind;
  for (let t = 0; t < FOUR_HOURS_S; t += .1) {
    stepWeather(state, .1, t, season, REGION);
    const grip = weatherGrip(state);
    worstStep = Math.max(worstStep, Math.abs(grip - previous));
    lowest = Math.min(lowest, grip);
    if (state.kind !== kind) { changes++; kind = state.kind; }
    previous = grip;
  }
  return { worstStep, lowest, changes, state };
}

it('no change of weather steps the grip the tyres feel', () => {
  for (const season of ['summer', 'winter'] as const) {
    for (const seed of [1, 12345, 99991]) {
      const { worstStep } = run(season, seed);
      expect(worstStep, `${season} seed ${seed} stepped grip by ${worstStep.toFixed(3)}`).toBeLessThan(.01);
    }
  }
});

it('the weather still changes, and snow still reaches the road', () => {
  const winter = run('winter', 12345);
  expect(winter.changes, 'the weather never changed').toBeGreaterThan(2);
  // A winter run must still put snow on the road at full strength, so the grip change is real, only gradual.
  expect(winter.lowest, 'snow never took grip').toBeLessThan(.7);
  const summer = run('summer', 12345);
  expect(summer.lowest, 'rain never took grip').toBeLessThan(.9);
  expect(summer.lowest, 'summer must not snow').toBeGreaterThan(.6);
}, 60_000);

it('the regional weather the race actually runs never steps the grip either', async () => {
  const { stepRegionalWeather } = await import('../src/race/regional-weather');
  for (const season of ['summer', 'autumn', 'winter'] as const) {
    for (const seed of [7, 4242]) {
      const state = createWeather(seed, season, 'clear');
      let previous = weatherGrip(state), worst = 0, lowest = previous, changes = 0, kind = state.kind;
      for (let t = 0; t < FOUR_HOURS_S; t += .1) {
        // Driving the stage at racing pace takes the car through the coast, the interior and the Rockies.
        stepRegionalWeather(state, .1, t, season, Math.min(943_000, t * 70));
        const grip = weatherGrip(state);
        worst = Math.max(worst, Math.abs(grip - previous)); lowest = Math.min(lowest, grip);
        if (state.kind !== kind) { changes++; kind = state.kind; }
        previous = grip;
      }
      expect(worst, `${season} seed ${seed} stepped grip by ${worst.toFixed(3)}`).toBeLessThan(.01);
      expect(changes, `${season} seed ${seed} never changed weather`).toBeGreaterThan(1);
      expect(lowest, `${season} seed ${seed} never took grip`).toBeLessThan(.95);
    }
  }
}, 60_000);
