/**
 * Weather that belongs to the place: wet on the coast, dry in the rain shadow between Lytton and
 * Kamloops, wet again up to Rogers Pass, cold in the Rockies (docs/SURROUNDINGS.md). A drive starts with
 * it when it is new; drives saved before it go on with src/race/weather.ts. The state and its random
 * numbers are the same, so a drive still follows from its seed alone.
 */
import { regionAt, type Region } from '../world/land-classes';
import { clamp, nextRandom } from './random';
import type { Season, WeatherKind, WeatherState } from './types';

interface Climate {
  /** Usual afternoon temperature by season, degrees C. */
  readonly temperatureC: Readonly<Record<Season, number>>;
  /** Shares of the weather by season: clear, rain or snow, fog. Whether it rains or snows follows from the temperature. */
  readonly shares: Readonly<Record<Season, readonly [clear: number, wet: number, fog: number]>>;
  /** How hard it rains or snows here, against the wettest. */
  readonly fall: number;
  readonly windMps: readonly [number, number];
}
const c = (spring: number, summer: number, autumn: number, winter: number) => ({ spring, summer, autumn, winter }), s = (spring: Share, summer: Share, autumn: Share, winter: Share) => ({ spring, summer, autumn, winter });
type Share = readonly [number, number, number];
export const CLIMATE: Readonly<Record<Region, Climate>> = {
  'north-shore': { temperatureC: c(12, 22, 11, 4), shares: s([4, 5, .6], [8, 2, .4], [3, 6, 1.2], [2.5, 6, 1]), fall: 1, windMps: [1, 7] },
  metro: { temperatureC: c(13, 23, 12, 5), shares: s([5, 4, .6], [9, 1.5, .4], [4, 5, 1.5], [3, 5, 1.6]), fall: .85, windMps: [1, 7] },
  valley: { temperatureC: c(13, 24, 12, 4), shares: s([5, 4, .5], [9, 1.5, .3], [4, 5, 2], [3, 5, 1.6]), fall: .85, windMps: [1, 8] },
  'valley-east': { temperatureC: c(13, 24, 11, 3), shares: s([4, 5, .6], [8, 2, .3], [3, 6, 1.2], [2.5, 6, 1.2]), fall: 1, windMps: [2, 11] },
  canyon: { temperatureC: c(14, 27, 11, 1), shares: s([5, 4, .6], [9, 1.2, .2], [4, 5, 1.2], [3, 5, 1.2]), fall: .8, windMps: [3, 12] },
  'thompson-canyon': { temperatureC: c(16, 31, 12, -1), shares: s([8, 1.4, .1], [10, .5, 0], [8, 1.6, .5], [6, 2, 1]), fall: .4, windMps: [3, 12] },
  'dry-thompson': { temperatureC: c(14, 29, 10, -3), shares: s([8, 1.5, .1], [10, .7, 0], [7, 1.8, .7], [5, 2.2, 1.6]), fall: .4, windMps: [2, 9] },
  shuswap: { temperatureC: c(13, 26, 9, -3), shares: s([6, 3, .4], [8, 1.8, .1], [5, 3, 1.4], [3, 4, 2]), fall: .7, windMps: [1, 6] },
  monashee: { temperatureC: c(9, 23, 6, -5), shares: s([4, 4.5, .6], [6, 3, .3], [4, 4.5, 1.4], [2.5, 6, 1]), fall: .95, windMps: [1, 6] },
  selkirk: { temperatureC: c(4, 17, 1, -9), shares: s([4, 4.5, .5], [5.5, 3.2, .4], [4, 4.8, .8], [2.5, 6.5, .8]), fall: 1, windMps: [2, 10] },
  columbia: { temperatureC: c(11, 24, 6, -7), shares: s([6, 2.6, .3], [7.5, 2, .1], [6, 2.4, 1.2], [4.5, 3.6, 1.2]), fall: .6, windMps: [1, 7] },
  rockies: { temperatureC: c(6, 19, 3, -10), shares: s([5.5, 3, .2], [7, 2.4, .2], [6, 2.6, .5], [5, 4, .3]), fall: .65, windMps: [2, 12] },
};
/** Warmer than this it rains, colder it snows. */
export const SNOW_BELOW_C = 1;
/** Regions run into each other over this distance, metres. */
const BLEND_M = 9000;

/** The climate at a place of the race, run together with the next region's near its border. */
export function climateAt(progressM: number, season: Season): { temperatureC: number; fall: number; windMps: readonly [number, number]; shares: Share } {
  const mix = (get: (climate: Climate) => number) => { let sum = 0; for (const off of [-.5, -.25, 0, .25, .5]) sum += get(CLIMATE[regionAt(Math.max(0, progressM + off * BLEND_M))]); return sum / 5; };
  return { temperatureC: mix(k => k.temperatureC[season]), fall: mix(k => k.fall), windMps: [mix(k => k.windMps[0]), mix(k => k.windMps[1])], shares: [mix(k => k.shares[season][0]), mix(k => k.shares[season][1]), mix(k => k.shares[season][2])] };
}

export function stepRegionalWeather(state: WeatherState, dt: number, elapsedS: number, season: Season, progressM: number): void {
  const climate = climateAt(progressM, season), cold = climate.temperatureC < SNOW_BELOW_C, wet: WeatherKind = cold ? 'snow' : 'rain';
  if (elapsedS >= state.nextChangeS) {
    let draw: number; [state.rng, draw] = nextRandom(state.rng);
    const [clear, fall, fog] = climate.shares; let t = draw * (clear + fall + fog);
    state.target = (t -= clear) < 0 ? 'clear' : (t -= fall) < 0 ? wet : 'fog';
    [state.rng, draw] = nextRandom(state.rng); state.nextChangeS = elapsedS + 300 + draw * 600; state.windTargetMps = climate.windMps[0] + draw * (climate.windMps[1] - climate.windMps[0]);
  }
  // Rain that climbs into the cold falls as snow, and turns back on the way down.
  if ((state.target === 'rain' || state.target === 'snow') && state.target !== wet && Math.abs(climate.temperatureC - SNOW_BELOW_C) > .7) state.target = wet;
  // The wind builds and drops over half a minute instead of stepping: every other value here ramps.
  if (state.windTargetMps !== undefined) state.windMps += clamp(state.windTargetMps - state.windMps, -dt * .25, dt * .25);
  const targetIntensity = state.target === 'clear' ? 0 : state.target === 'fog' ? .5 : .25 + .4 * climate.fall;
  if (state.kind !== state.target) {
    // The weather here fades out before the next one arrives, including rain that turns to snow on a cold
    // climb: switching the kind at full intensity stepped the grip the tyres feel between two physics steps.
    state.intensity = Math.max(0, state.intensity - dt * .004);
    if (state.intensity <= 0) state.kind = state.target;
  } else {
    state.intensity += clamp(targetIntensity - state.intensity, -dt * .004, dt * .004);
  }
  state.wetness += clamp((state.kind === 'rain' ? state.intensity : 0) - state.wetness, -dt * (climate.fall < .5 ? .0014 : .0007), dt * .003);
  const desiredFog = state.kind === 'fog' ? state.intensity : state.kind === 'snow' ? state.intensity * .45 : .03;
  state.fog += clamp(desiredFog - state.fog, -dt * .003, dt * .003);
  state.temperatureC += clamp(climate.temperatureC - state.temperatureC, -dt * .05, dt * .05);
}
