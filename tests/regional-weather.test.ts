import { describe, expect, it } from 'vitest';
import { CLIMATE, climateAt, SNOW_BELOW_C, stepRegionalWeather } from '../src/race/regional-weather';
import { createWeather, stepWeather } from '../src/race/weather';
import { createCampaign, stepCampaign } from '../src/race/campaign';
import type { Season, WeatherState } from '../src/race/types';
import { REGIONS } from '../src/world/land-classes';

/** G13: how a hundred hours of weather at one place divide. */
function hours(progressM: number, season: Season, seed = 7): Record<string, number> {
  const state = createWeather(seed, season), seen: Record<string, number> = { clear: 0, rain: 0, snow: 0, fog: 0 };
  for (let t = 0; t < 360_000; t += 10) { stepRegionalWeather(state, 10, t, season, progressM); seen[state.intensity > .1 ? state.kind : 'clear']! += 1 / 36_000; }
  return seen;
}
describe('regional weather (G13)', () => {
  it('has a climate for every region', () => {
    for (const region of REGIONS) for (const season of ['spring', 'summer', 'autumn', 'winter'] as const) { expect(CLIMATE[region].shares[season].reduce((a, b) => a + b, 0)).toBeGreaterThan(0); expect(CLIMATE[region].temperatureC[season]).toBeGreaterThan(-25); }
  });
  it('is wetter on the coast than in the rain shadow, in every season', () => {
    for (const season of ['spring', 'summer', 'autumn', 'winter'] as const) { const coast = hours(15_000, season), dry = hours(420_000, season); expect(coast.rain! + coast.snow!).toBeGreaterThan(1.4 * (dry.rain! + dry.snow!)); }
  });
  it('rains on the coast in winter and snows in Rogers Pass and Banff', () => {
    const coast = hours(40_000, 'winter'), pass = hours(720_000, 'winter'), banff = hours(935_000, 'winter');
    expect(coast.rain).toBeGreaterThan(.3); expect(coast.snow).toBe(0); expect(pass.snow).toBeGreaterThan(.4); expect(pass.rain).toBe(0); expect(banff.snow).toBeGreaterThan(.25);
  });
  it('turns rain to snow on the climb and back on the way down, without a jump', () => {
    const state = createWeather(3, 'winter', 'rain'); state.nextChangeS = 1e9; state.temperatureC = climateAt(100_000, 'winter').temperatureC; let t = 0, last: WeatherState = { ...state };
    const drive = (from: number, to: number) => { for (let s = from; from < to ? s < to : s > to; s += (from < to ? 1 : -1) * 28) { stepRegionalWeather(state, 1, ++t, 'winter', s); expect(Math.abs(state.intensity - last.intensity)).toBeLessThan(.0041); expect(Math.abs(state.temperatureC - last.temperatureC)).toBeLessThan(.051); last = { ...state }; } };
    drive(100_000, 700_000); expect(state.kind).toBe('snow'); expect(state.temperatureC).toBeLessThan(SNOW_BELOW_C); drive(700_000, 100_000); expect(state.kind).toBe('rain');
  });
  it('starts a new drive at the temperature of the place it starts at', () => {
    for (const season of ['spring', 'summer', 'autumn', 'winter'] as const) {
      const regional = createCampaign({ carId: 'atlas-v16', mode: 'free-drive', seed: 5, season, weatherModel: 'regional' }), legacy = createCampaign({ carId: 'atlas-v16', mode: 'free-drive', seed: 5, season });
      expect(regional.weather.temperatureC).toBeCloseTo(climateAt(0, season).temperatureC, 6);
      expect(legacy.weather.temperatureC).toBe({ spring: 11, summer: 22, autumn: 10, winter: -3 }[season]);
    }
    // The case seen on the live build: a winter drive that begins in rain on the coast reported -3 C.
    const rain = createCampaign({ carId: 'atlas-v16', mode: 'free-drive', seed: 5, season: 'winter', initialWeather: 'rain', weatherModel: 'regional' });
    expect(rain.weather.kind).toBe('rain'); expect(rain.weather.temperatureC).toBeGreaterThan(SNOW_BELOW_C);
  });
  it('follows from the seed alone', () => { expect(hours(500_000, 'autumn', 11)).toEqual(hours(500_000, 'autumn', 11)); });
  it('leaves drives from before it exactly as they were', () => {
    const route = { id: 'r', hash: 'h', lengthM: 900_000, availableLengthM: 900_000, complete: false, region: 'Coastal British Columbia' } as never;
    const old = createCampaign({ carId: 'atlas-v16', mode: 'free-drive', seed: 5, season: 'autumn' }), fresh = createCampaign({ carId: 'atlas-v16', mode: 'free-drive', seed: 5, season: 'autumn', weatherModel: 'regional' }), alone = createWeather(5, 'autumn');
    expect('weatherModel' in old).toBe(false); expect(fresh.weatherModel).toBe('regional');
    // Everything but the temperature is the same; a drive that follows the place starts at that place's own temperature.
    expect({ ...old.weather, temperatureC: 0 }).toEqual({ ...fresh.weather, temperatureC: 0 });
    expect(fresh.weather.temperatureC).toBeCloseTo(climateAt(0, 'autumn').temperatureC, 6);
    for (let k = 0; k < 12_000; k++) { stepCampaign(old, .1, { progressM: old.progressM + 2, speedMps: 20 } as never, route); stepWeather(alone, .1, old.elapsedS, 'autumn', 'Coastal British Columbia'); }
    expect(old.weather).toEqual(alone);
  });
});
