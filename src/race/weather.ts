import type { Season, WeatherKind, WeatherState } from './types';
import { clamp, nextRandom } from './random';
const SEASON_TEMPERATURE: Record<Season, number> = { spring: 11, summer: 22, autumn: 10, winter: -3 };
export function createWeather(seed: number, season: Season, kind: WeatherKind = 'clear'): WeatherState {
  if (kind === 'snow' && season === 'summer') kind = 'rain';
  return { kind, target: kind, intensity: kind === 'clear' ? 0 : .45, wetness: kind === 'rain' ? .45 : 0, fog: kind === 'fog' ? .45 : .03, temperatureC: SEASON_TEMPERATURE[season], windMps: 3, nextChangeS: 300, rng: (seed ^ 0x9e3779b9) >>> 0 };
}
export function stepWeather(state: WeatherState, dt: number, elapsedS: number, season: Season, region: string): void {
  if (elapsedS >= state.nextChangeS) {
    let draw: number;
    [state.rng, draw] = nextRandom(state.rng);
    const coastal = /coast|atlantic|island/i.test(region);
    const choices: WeatherKind[] = season === 'winter' ? ['clear', 'snow', 'fog', 'snow'] : coastal ? ['clear', 'rain', 'fog', 'rain'] : ['clear', 'clear', 'rain', 'fog'];
    state.target = choices[Math.floor(draw * choices.length)]!;
    [state.rng, draw] = nextRandom(state.rng);
    state.nextChangeS = elapsedS + 300 + draw * 600;
    state.windTargetMps = 1 + draw * 8;
  }
  // The wind builds and drops over half a minute instead of stepping: everything else here ramps too.
  if (state.windTargetMps !== undefined) state.windMps += clamp(state.windTargetMps - state.windMps, -dt * .25, dt * .25);
  const targetIntensity = state.target === 'clear' ? 0 : .55;
  state.intensity += clamp(targetIntensity - state.intensity, -dt * .004, dt * .004);
  if (state.target !== 'clear' || state.intensity < .02) state.kind = state.target;
  const desiredWetness = state.kind === 'rain' ? state.intensity : 0;
  state.wetness += clamp(desiredWetness - state.wetness, -dt * .0007, dt * .003);
  const desiredFog = state.kind === 'fog' ? state.intensity : state.kind === 'snow' ? state.intensity * .45 : .03;
  state.fog += clamp(desiredFog - state.fog, -dt * .003, dt * .003);
  state.temperatureC = SEASON_TEMPERATURE[season] - (/mountain|rock/i.test(region) ? 5 : 0);
}
/** Gameplay tire-surface estimate; invariant across visual quality presets. */
export function weatherGrip(state: WeatherState): number {
  return clamp(1 - state.wetness * .35 - (state.kind === 'snow' ? state.intensity * .7 : 0), .25, 1);
}
