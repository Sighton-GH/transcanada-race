/** How much of the picture falling snow and rain may take, at every speed a car reaches (src/render/weather.ts). */
import { describe, expect, it } from 'vitest';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { QUALITY } from '../src/render/quality';
import { createWeather } from '../src/race/weather';
import { sprayCars, FALL, fallCard, fallShare, WEATHER_LEVELS, WEATHER_PARTS, WeatherVisual, type WeatherScene } from '../src/render/weather';

const FOV = .8, WIDE = 16 / 9, noise = (i: number, k: number) => { const v = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453; return v - Math.floor(v); };
/**
 * The drops of the strongest weather, laid on the picture of a camera that looks the way the car drives: what share of the
 * picture they cover, what share of its middle (the road ahead), and the longest streak as a share of the picture's height.
 */
function covered(snow: boolean, kmh: number, detail: number): { all: number; middle: number; longest: number; drops: number } {
  const mps = kmh / 3.6, level = WEATHER_LEVELS[detail]!, pace = fallShare(snow, mps), tall = 2 * Math.tan(FOV / 2), picture = tall * tall * WIDE; let all = 0, middle = 0, longest = 0, drops = 0;
  const strength = [(snow ? .85 : .5) * pace.strength, (snow ? .7 : .26) * pace.strength];
  for (const near of [true, false]) { const box = near ? 16 : 64, count = Math.round((near ? level.near : level.far) * pace.count);
    for (let i = 0; i < count; i++) {
      const x = (noise(i, 1) - .5) * box, y = (noise(i, 2) - .5) * box / 2, z = (noise(i, 3) - .5) * box, far = Math.hypot(x, y, z); if (z < .3 || Math.abs(x / z) > tall * WIDE / 2 || Math.abs(y / z) > tall / 2) continue;
      const card = fallCard(snow, near, mps, far, noise(i, 4), Math.hypot(x, y) / far), alpha = card.shown * strength[near ? 0 : 1]!; if (alpha < .02) continue; drops++;
      // Along the way it moves past the eye: straight back when the car is quick, down when it stands.
      const [mx, my, mz] = mps > 3 ? [0, 0, 1] : [0, 1, 0], end = (s: number) => [(x + mx * card.long * s) / (z + mz * card.long * s), (y + my * card.long * s) / (z + mz * card.long * s)] as const, a = end(1), b = end(-1), length = Math.hypot(a[0] - b[0], a[1] - b[1]) + 2 * card.wide / z;
      const area = length * 2 * card.wide / z * alpha * .5; all += area; longest = Math.max(longest, length / tall); if (Math.abs(x / z) < tall * WIDE / 8 && Math.abs(y / z) < tall / 8) middle += area;
    }
  }
  return { all: all / picture, middle: middle / (picture / 16), longest, drops };
}

describe('falling snow and rain', () => {
  it.each([0, 100, 200, 330, 430])('leaves the road to be seen at %i km/h, on every level', kmh => {
    for (const snow of [true, false]) for (let detail = 0; detail < WEATHER_LEVELS.length; detail++) {
      const seen = covered(snow, kmh, detail), at = `${snow ? 'snow' : 'rain'} level ${detail}`;
      expect(seen.all, at).toBeLessThan(.008); expect(seen.middle, at).toBeLessThan(.008); expect(seen.longest, at).toBeLessThan(.06);
    }
  });
  it('thins out the faster the car drives, and still falls', () => {
    for (const snow of [true, false]) { const still = covered(snow, 0, 3), fast = covered(snow, 332, 3); expect(fast.all).toBeLessThan(snow ? still.all * .6 : .0015); expect(still.drops).toBeGreaterThan(60); expect(fast.drops).toBeGreaterThan(10); }
  });
  it('draws no bar: a flake at 330 km/h is a few times as long as it is wide, and none comes near the eye', () => {
    for (let far = .3; far < 30; far *= 1.3) { const card = fallCard(true, true, 92, far, .5, .6); expect(card.long / far).toBeLessThanOrEqual(FALL.long[1]); expect(card.wide / far).toBeLessThanOrEqual(FALL.wide[1]); if (far < 3) expect(card.shown).toBe(0); }
    expect(fallCard(true, false, 92, 20, .5, 0).shown).toBe(0);
  });
  it('is what the shader works with, and what is drawn', () => {
    for (const [a, b] of [FALL.long, FALL.wide, FALL.fine, FALL.clear, FALL.clearPerMps]) expect(WEATHER_PARTS.VERTEX).toContain(`mix(${a.toFixed(5)},${b.toFixed(5)},dropSnow)`);
    const visual = new WeatherVisual(new Scene(new NullEngine())), weather = { ...createWeather(1, 'winter', 'snow'), intensity: 1 }; visual.setQuality(QUALITY.High);
    const scene = (mps: number): WeatherScene => ({ origin: { x: 0, y: 0, z: 0 }, velocity: { x: 0, y: 0, z: mps }, ground: { x: 0, y: 0, z: 0 }, groundUp: { x: 0, y: 1, z: 0 }, light: [.5, .5, .5], wetness: 0, spray: [] });
    visual.update(weather, 3, Vector3.Zero(), scene(0)); const still = visual.count; visual.update(weather, 3, Vector3.Zero(), scene(92)); expect(visual.count).toBeLessThan(still * .4); expect(visual.count).toBeGreaterThan(0);
  });
});

it('spends the Low wake on nearby traffic ahead and otherwise keeps the player wake', () => {
  const origin = { x: 0, y: 0, z: 0 }, car = { ...origin, z: 5, fx: 0, fy: 0, fz: 1, speed: 30, player: true };
  const lead = { ...car, player: false, z: 22 }, behind = { ...lead, z: -3 }, far = { ...lead, z: 60 };
  const scene: WeatherScene = { origin, ground: origin, groundUp: { ...origin, y: 1 }, velocity: origin, light: [1, 1, 1], wetness: .9, view: { ...origin, z: 1 }, spray: [car, behind, far, lead] };
  expect(sprayCars(scene, Vector3.Zero(), 1)).toEqual([lead]);
  expect(sprayCars({ ...scene, spray: [behind, far, car, { ...lead, speed: 8 }] }, Vector3.Zero(), 1)).toEqual([car]);
});
