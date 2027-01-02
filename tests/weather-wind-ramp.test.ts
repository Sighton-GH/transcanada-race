import { describe, expect, it } from 'vitest';
import { createWeather, stepWeather } from '../src/race/weather';
import { stepRegionalWeather } from '../src/race/regional-weather';
import type { Season } from '../src/race/types';

// G13: the wind is part of the weather, so it moves like the rest of it instead of stepping at a change.
const SEASONS: Season[] = ['spring', 'summer', 'autumn', 'winter'];
/** A drive's worth of weather, tenth of a second by tenth of a second, along 900 km at 40 m/s. */
function drive(season: Season, regional: boolean, seed = 4) {
  const state = createWeather(seed, season); let t = 0, worst = 0;
  for (let p = 0; p < 900_000; p += 4) {
    const before = state.windMps;
    if (regional) stepRegionalWeather(state, .1, t, season, p); else stepWeather(state, .1, t, season, 'coastal');
    t += .1; worst = Math.max(worst, Math.abs(state.windMps - before));
  }
  return { state, worst };
}
describe('the wind of the weather', () => {
  it.each(SEASONS)('builds and drops by degrees in %s, as the rain and the fog do', season => {
    for (const regional of [false, true]) {
      const { worst } = drive(season, regional);
      // The ramp: a quarter of a metre a second per second, over a tenth of a second a step.
      expect(worst, `${regional ? 'regional' : 'legacy'} ${season}`).toBeLessThanOrEqual(.0251);
    }
  });
  it('still reaches the speed the weather picked for it, in both models', () => {
    for (const regional of [false, true]) {
      const state = createWeather(9, 'autumn'); let t = 0;
      for (let p = 0; p < 400_000; p += 4) { if (regional) stepRegionalWeather(state, .1, t, 'autumn', p); else stepWeather(state, .1, t, 'autumn', 'coastal'); t += .1; }
      expect(state.windTargetMps).toBeDefined();
      expect(Math.abs(state.windMps - state.windTargetMps!)).toBeLessThan(.02);
      expect(state.windMps).toBeGreaterThanOrEqual(1);
    }
  });
  it('leaves a drive saved before it with the wind it had, until its weather next changes', () => {
    for (const regional of [false, true]) {
      const state = createWeather(12, 'winter'); delete state.windTargetMps;
      const wind = state.windMps; let t = 0;
      while (t < state.nextChangeS) { if (regional) stepRegionalWeather(state, .1, t, 'winter', 100_000); else stepWeather(state, .1, t, 'winter', 'coastal'); t += .1; }
      expect(state.windMps).toBe(wind);
    }
  });
});
