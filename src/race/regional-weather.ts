/**
 * Weather that belongs to the place: wet on the coast, dry in the rain shadow between Lytton and
 * Kamloops, wet again up to Rogers Pass, cold in the Rockies (docs/SURROUNDINGS.md). A drive starts with
 * it when it is new; drives saved before it go on with src/race/weather.ts. The state and its random
 * numbers are the same, so a drive still follows from its seed alone.
 */
import { regionAt, type Region } from '../world/land-classes';
import { clamp, nextRandom } from './random';
import type { Season, WeatherKind, WeatherState } from './types';

import {CLIMATE} from '../world/styles/highway-1'
import {look} from '../world/styles/active'
export {CLIMATE}
type Climate=typeof CLIMATE[Region]
type Share=readonly [number,number,number]
/** Warmer than this it rains, colder it snows. */
export const SNOW_BELOW_C = 1;
/** Regions run into each other over this distance, metres. */
const BLEND_M = 9000;

/** The climate at a place of the race, run together with the next region's near its border. */
export function climateAt(progressM: number, season: Season): { temperatureC: number; fall: number; windMps: readonly [number, number]; shares: Share } {
  const band=look?.bands.find(b=>b.end>=progressM)??look?.bands.at(-1)
  if(band)return {temperatureC:band.temperatureC[season]??18,windMps:band.wind,fall:Math.min(1,band.rain/1400),shares:[6,band.rain/300,.5]}
  const mix = (get: (climate: Climate) => number) => { let sum = 0; for (const off of [-.5, -.25, 0, .25, .5]) sum += get(CLIMATE[regionAt(Math.max(0, progressM + off * BLEND_M))]); return sum / 5; };
  return { temperatureC: mix(k => k.temperatureC[season]), fall: mix(k => k.fall), windMps: [mix(k => k.windMps[0]), mix(k => k.windMps[1])], shares: [mix(k => k.shares[season][0]), mix(k => k.shares[season][1]), mix(k => k.shares[season][2])] };
}

export function stepRegionalWeather(state: WeatherState, dt: number, elapsedS: number, season: Season, progressM: number): void {
  const climate = climateAt(progressM, season), cold = climate.temperatureC < SNOW_BELOW_C, wet: WeatherKind = cold ? 'snow' : 'rain';
  if (elapsedS >= state.nextChangeS) {
    let draw: number; [state.rng, draw] = nextRandom(state.rng);
    const [clear, fall, fog] = climate.shares; let t = draw * (clear + fall + fog);
    state.target = (t -= clear) < 0 ? 'clear' : (t -= fall) < 0 ? wet : 'fog';
    [state.rng, draw] = nextRandom(state.rng); state.nextChangeS = elapsedS + 300 + draw * 600; state.windMps = climate.windMps[0] + draw * (climate.windMps[1] - climate.windMps[0]);
  }
  // Rain that climbs into the cold falls as snow, and turns back on the way down.
  if ((state.target === 'rain' || state.target === 'snow') && state.target !== wet && Math.abs(climate.temperatureC - SNOW_BELOW_C) > .7) state.target = wet;
  const targetIntensity = state.target === 'clear' ? 0 : state.target === 'fog' ? .5 : .25 + .4 * climate.fall;
  state.intensity += clamp(targetIntensity - state.intensity, -dt * .004, dt * .004);
  if (state.target !== 'clear' || state.intensity < .02) state.kind = state.target;
  state.wetness += clamp((state.kind === 'rain' ? state.intensity : 0) - state.wetness, -dt * (climate.fall < .5 ? .0014 : .0007), dt * .003);
  const desiredFog = state.kind === 'fog' ? state.intensity : state.kind === 'snow' ? state.intensity * .45 : .03;
  state.fog += clamp(desiredFog - state.fog, -dt * .003, dt * .003);
  state.temperatureC += clamp(climate.temperatureC - state.temperatureC, -dt * .05, dt * .05);
}
