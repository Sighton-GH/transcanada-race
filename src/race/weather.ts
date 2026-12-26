import type { Season, WeatherKind, WeatherState } from './types';
import { clamp, nextRandom } from './random';
const SEASON_TEMPERATURE: Record<Season, number> = { spring: 11, summer: 22, autumn: 10, winter: -3 };
/**
 * Daytime temperatures by the region a section names (src/race/legs.ts), modelled on the character of
 * each climate, not on station records: hot summers and hard winters on the prairies and the Shield,
 * humid summers along the St. Lawrence, milder ones by the Atlantic. British Columbia keeps the
 * season's own, five degrees less in the mountains.
 */
const REGION_TEMPERATURE: readonly (readonly [RegExp, Record<Season, number>])[] = [
  [/foothill/i, { spring: 8, summer: 20, autumn: 8, winter: -6 }],
  [/prairie/i, { spring: 10, summer: 25, autumn: 9, winter: -12 }],
  [/shield|northern ontario/i, { spring: 7, summer: 23, autumn: 8, winter: -12 }],
  [/eastern ontario|qu[eé]bec/i, { spring: 11, summer: 25, autumn: 11, winter: -7 }],
  [/new brunswick|atlantic|prince edward/i, { spring: 8, summer: 22, autumn: 11, winter: -5 }],
];
export function regionTemperatureC(season: Season, region: string): number {
  const regional = REGION_TEMPERATURE.find(([name]) => name.test(region));
  return regional ? regional[1][season] : SEASON_TEMPERATURE[season] - (/mountain|rock/i.test(region) ? 5 : 0);
}
export function createWeather(seed: number, season: Season, kind: WeatherKind = 'clear'): WeatherState {
  if (kind === 'snow' && season === 'summer') kind = 'rain';
  return { kind, target: kind, intensity: kind === 'clear' ? 0 : .45, wetness: kind === 'rain' ? .45 : 0, fog: kind === 'fog' ? .45 : .03, temperatureC: SEASON_TEMPERATURE[season], windMps: 3, nextChangeS: 300, rng: (seed ^ 0x9e3779b9) >>> 0 };
}
export function stepWeather(state: WeatherState, dt: number, elapsedS: number, season: Season, region: string): void {
  if (elapsedS >= state.nextChangeS) {
    let draw: number;
    [state.rng, draw] = nextRandom(state.rng);
    const coastal = /coast|atlantic|island|new brunswick/i.test(region);
    const choices: WeatherKind[] = season === 'winter' ? ['clear', 'snow', 'fog', 'snow'] : coastal ? ['clear', 'rain', 'fog', 'rain'] : ['clear', 'clear', 'rain', 'fog'];
    state.target = choices[Math.floor(draw * choices.length)]!;
    [state.rng, draw] = nextRandom(state.rng);
    state.nextChangeS = elapsedS + 300 + draw * 600;
    state.windMps = 1 + draw * 8;
  }
  const targetIntensity = state.target === 'clear' ? 0 : .55;
  state.intensity += clamp(targetIntensity - state.intensity, -dt * .004, dt * .004);
  if (state.target !== 'clear' || state.intensity < .02) state.kind = state.target;
  const desiredWetness = state.kind === 'rain' ? state.intensity : 0;
  state.wetness += clamp(desiredWetness - state.wetness, -dt * .0007, dt * .003);
  const desiredFog = state.kind === 'fog' ? state.intensity : state.kind === 'snow' ? state.intensity * .45 : .03;
  state.fog += clamp(desiredFog - state.fog, -dt * .003, dt * .003);
  state.temperatureC = regionTemperatureC(season, region);
}
/** Gameplay tire-surface estimate; invariant across visual quality presets. */
export function weatherGrip(state: WeatherState): number {
  return clamp(1 - state.wetness * .35 - (state.kind === 'snow' ? state.intensity * .7 : 0), .25, 1);
}
