import { describe, expect, it } from 'vitest';
import { defaultSettings, validateSettings } from '../src/app/settings';
import { FrameLoad } from '../src/render/frame-load';
import { AUTO_MEDIUM, AUTO_TIERS, AdaptiveQuality, QUALITY, RENDER_DISTANCE_M, atRenderDistance, guessTier, recallAuto, type QualityProfile } from '../src/render/quality';

/** A computer of a given strength: each step's cost on it, and a screen that holds frames to 60 a second. */
const computer = (q: AdaptiveQuality, mediumMs: number, { measured = true } = {}) => {
  const heavier = [3.9, 2.7, 1.7, 1, .8, .55, .33];
  let t = 0;
  return (seconds: number) => {
    const seen: number[] = [];
    for (const end = t + seconds; t < end;) {
      const work = mediumMs * heavier[q.tier]! * q.scale ** 2, frame = Math.max(1000 / 60, work);
      t += frame / 1000; q.sample(frame, t, 60, measured ? work : null);
      if (seen.at(-1) !== q.tier) seen.push(q.tier);
    }
    return seen;
  };
};

describe('G16 graphics levels', () => {
  const levels = [QUALITY.Minimum, QUALITY.Low, QUALITY.Medium, QUALITY.High, QUALITY.Ultra, QUALITY.Extreme];
  it('makes every level a clear step up: farther, more trees, sharper, and none of it less', () => {
    for (let i = 1; i < levels.length; i++) {
      const below = levels[i - 1]!, level = levels[i]!;
      expect(level.viewDistance / below.viewDistance).toBeGreaterThan(1.3); expect(level.trees / below.trees).toBeGreaterThan(1.7);
      expect(level.mirrorSize).toBeGreaterThan(below.mirrorSize); expect(level.detail).toBe(i);
      for (const key of ['scale', 'shadows', 'reflectionSize', 'particles', 'farView', 'post', 'samples', 'anisotropy'] satisfies (keyof QualityProfile)[]) expect(level[key], key).toBeGreaterThanOrEqual(below[key]);
    }
  });
  it('draws to a render distance set by hand, with the trees to match, and leaves the level alone on automatic', () => {
    expect(atRenderDistance(QUALITY.Medium, 0)).toBe(QUALITY.Medium);
    const far = atRenderDistance(QUALITY.Medium, 7000), near = atRenderDistance(QUALITY.Extreme, 1000);
    expect(far).toEqual({ ...QUALITY.Medium, viewDistance: 7000, trees: 2 * QUALITY.Medium.trees });
    expect(near.viewDistance).toBe(1000); expect(near.trees).toBeLessThan(QUALITY.Extreme.trees); expect(near.shadows).toBe(QUALITY.Extreme.shadows);
    expect(atRenderDistance(QUALITY.Low, 1e9).viewDistance).toBe(RENDER_DISTANCE_M.max);
  });
  it('reads the render distance from settings: automatic for older ones and nonsense, within bounds by hand', () => {
    const { renderDistanceM: _, ...older } = defaultSettings();
    expect(validateSettings(older).renderDistanceM).toBe(0);
    for (const bad of [NaN, Infinity, -5, '5000', null]) expect(validateSettings({ ...older, renderDistanceM: bad }).renderDistanceM).toBe(0);
    expect(validateSettings({ ...older, renderDistanceM: 5000 }).renderDistanceM).toBe(5000);
    expect(validateSettings({ ...older, renderDistanceM: 50 }).renderDistanceM).toBe(1000); expect(validateSettings({ ...older, renderDistanceM: 5e6 }).renderDistanceM).toBe(10000);
  });
});

describe('G16 Auto quality finds what the computer can draw', () => {
  it('climbs to Extreme on a strong computer within seconds, though the screen holds its frame rate all the while', () => {
    const q = new AdaptiveQuality(), run = computer(q, 2.2);
    expect(run(20)).toEqual([3, 2, 1, 0]); expect(q.scale).toBe(1);
    expect(run(600)).toEqual([0]);
  });
  it('stops at the level a middling computer can hold, without trying the one above', () => {
    const q = new AdaptiveQuality(), run = computer(q, 6);
    expect(run(600)).toEqual([3, 2]);
  });
  it('does not climb past where it started on a computer whose work it cannot measure', () => {
    const q = new AdaptiveQuality(), run = computer(q, 2, { measured: false });
    expect(run(600)).toEqual([AUTO_MEDIUM]);
  });
  it('takes a first guess that was too high back within seconds, features before resolution', () => {
    const q = new AdaptiveQuality(); q.startAt({ startTier: 1, bestTier: 0 }); const run = computer(q, 9);
    const seen = run(30); expect(seen.at(-1)).toBeGreaterThanOrEqual(2); expect(seen.length).toBeLessThanOrEqual(3); expect(q.scale).toBeGreaterThanOrEqual(.9);
  });
  it('carries on where it had settled, and leaves alone for minutes what was too heavy then', () => {
    const q = new AdaptiveQuality(); q.resume({ tier: 2, scale: 1, tooHeavy: 1 }); const run = computer(q, 3.4);
    expect(run(240)).toEqual([2]); expect(run(300)).toEqual([2, 1]);
  });
  it('guesses the first level from the graphics card', () => {
    const guess = (graphics: string, more = {}) => guessTier({ graphics, ...more });
    expect(guess('ANGLE (NVIDIA, NVIDIA GeForce RTX 5060 (0x00002D05) Direct3D11 vs_5_0 ps_5_0, D3D11)')).toBe(1); expect(guess('WebGPU nvidia blackwell')).toBe(1);
    expect(guess('ANGLE (NVIDIA, NVIDIA GeForce GTX 1660 Direct3D11)')).toBe(2); expect(guess('ANGLE (AMD, AMD Radeon RX 6600 Direct3D11)')).toBe(2); expect(guess('ANGLE (Apple, ANGLE Metal Renderer: Apple M2, Unspecified Version)')).toBe(2);
    expect(guess('ANGLE (AMD, AMD Radeon(TM) Graphics Direct3D11)')).toBe(AUTO_MEDIUM); expect(guess('ANGLE (Intel, Intel(R) Iris(R) Xe Graphics Direct3D11)')).toBe(AUTO_MEDIUM); expect(guess('')).toBe(AUTO_MEDIUM);
    expect(guess('ANGLE (Intel, Intel(R) UHD Graphics 620 Direct3D11)')).toBe(5); expect(guess('ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device))')).toBe(AUTO_TIERS.length - 1);
    expect(guess('WebGPU nvidia blackwell', { cores: 4 })).toBe(AUTO_MEDIUM); expect(guess('WebGPU nvidia blackwell', { pixels: 3840 * 2160 })).toBe(2);
  });
  it('remembers a level only for the graphics card it was found on, and ignores damaged notes', () => {
    const note = { device: 'a', tier: 1, scale: 1, tooHeavy: 0 };
    expect(recallAuto('a', () => JSON.stringify(note))).toEqual(note); expect(recallAuto('b', () => JSON.stringify(note))).toBeNull();
    for (const bad of [null, '', '{', '[]', JSON.stringify({ ...note, tier: 99 }), JSON.stringify({ ...note, scale: 'x' }), JSON.stringify({ ...note, tooHeavy: 1.5 })]) expect(recallAuto('a', () => bad)).toBeNull();
    expect(recallAuto('a', () => { throw new Error('storage is off'); })).toBeNull();
  });
  it('times the busier of processor and graphics card on one frame in a dozen', async () => {
    let now = 0, finish = () => {}; const load = new FrameLoad(() => new Promise<void>(resolve => { finish = resolve; }), null, () => now);
    const frame = async (cpuMs: number, gpuMs: number) => { const started = now; now += cpuMs; finish = () => {}; load.submitted(started); now += gpuMs; finish(); await Promise.resolve(); await Promise.resolve(); };
    for (let i = 0; i < 11; i++) await frame(4, 9);
    expect(load.take()).toBeNull(); await frame(4, 9); expect(load.take()).toBe(9); expect(load.take()).toBeNull();
    for (let i = 0; i < 12; i++) await frame(7, 2);
    expect(load.take()).toBe(7);
  });
});
