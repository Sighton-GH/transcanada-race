/** The picture's curve from light to display, the soft shade in hollows, and what a 2K screen gets (src/render/look/film.ts, contact-shade.ts, post.ts, quality.ts). */
import { describe, expect, it } from 'vitest';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { imageProcessingFunctions } from '@babylonjs/core/Shaders/ShadersInclude/imageProcessingFunctions';
import { imageProcessingFunctionsWGSL } from '@babylonjs/core/ShadersWGSL/ShadersInclude/imageProcessingFunctions';
import { FILM, FILM_RICH, filmInclude, filmTone, LEAF_CALM } from '../src/render/look/film';
import { SHADE, SHADE_PAIRS, shadeSource } from '../src/render/look/contact-shade';
import { dialectProblems } from '../src/render/look/shader-dialect';
import { PostEffects } from '../src/render/post';
import { AUTO_TIERS, AdaptiveQuality, guessTier, hardwareScaling, QUALITY } from '../src/render/quality';

describe('the film curve', () => {
  it('runs from black to white without a turn, with the shade kept above black and the brightest things apart', () => {
    let last = -1; for (let light = 0; light < 12; light += .01) { const y = filmTone(light); if (light < 5) expect(y).toBeGreaterThan(last); else expect(y).toBeGreaterThanOrEqual(last); last = y; }
    expect(filmTone(0)).toBe(0); expect(filmTone(.02)).toBeGreaterThan(.04); expect(filmTone(.18)).toBeGreaterThan(.3); expect(filmTone(.18)).toBeLessThan(.48);
    // White paint in the noon sun is bright and not yet blank; what is three times as bright still differs from it.
    expect(filmTone(1.3)).toBeGreaterThan(.8); expect(filmTone(1.3)).toBeLessThan(.95); expect(filmTone(4) - filmTone(1.3)).toBeGreaterThan(.03);
  });
  it('keeps middle grey stable and resolves successive stops of bright highlights on an eight-bit screen', () => {
    const byte = (light: number) => Math.round(255 * filmTone(light));
    expect(byte(.18)).toBe(99);
    expect(byte(8) - byte(4)).toBeGreaterThanOrEqual(5);
    expect(byte(16) - byte(8)).toBeGreaterThanOrEqual(3);
    expect(byte(16)).toBeLessThan(255);
  });
  it('makes greens calmer than other colours and none of them grey', () => { expect(LEAF_CALM).toBeGreaterThan(FILM_RICH); expect(LEAF_CALM - FILM_RICH).toBeLessThan(.15); });
  it('takes the place of the curve in both of Babylon\'s shaders', () => {
    expect(dialectProblems(FILM)).toEqual([]); for (const [source, wgsl] of [[imageProcessingFunctions.shader, false], [imageProcessingFunctionsWGSL.shader, true]] as const) { const film = filmInclude(source, wgsl); expect(film).toContain('slFilm('); expect(film).not.toMatch(/=ACESFitted\(/); }
    expect(() => filmInclude('void main(){}', false)).toThrow('has changed');
  });
});

/** The shader's sum for one place of a picture, on a scene given as the distance of each point of the screen (share of its width and height). */
function shadeOf(depth: (u: number, v: number) => number, u: number, v: number, pairs = 8): number {
  const tall = Math.tan(.4), wide = tall * 16 / 9, near = (a: number, b: number) => { const d = 1 / depth(a, b); return d < .0003 ? 0 : d; }, z = depth(u, v), here = 1 / z, reach = Math.min(.16, Math.max(3 / 540, 1.7 * here / (2 * tall))), metres = 2 * tall * z; let hidden = 0;
  for (let cell = 0; cell < 16; cell++) { const cx = cell % 4, cy = Math.floor(cell / 4), spin = (cx + 4 * cy + .5) / 16, step = ((cx * 5 + cy * 3) * 3 / 16 + .03) % 1; let sum = 0;
    for (let i = 0; i < pairs; i++) { const share = (i + step) / pairs, along = reach * (.06 + .94 * share * share), turn = (i * .618034 + spin) * 3.14159, x = Math.cos(turn) * along * tall / wide, y = Math.sin(turn) * along, one = near(u + x, v + y), two = near(u - x, v - y), middle = (one + two) / 2, dip = z - 1 / Math.max(middle, .0005), lean = dip / (along * metres) - .035 - .0012 * z / (along * metres), t = Math.min(1, Math.max(0, (lean - 1.1) / 1.5)); if (Math.min(one, two) >= .0003) sum += Math.min(1, Math.max(0, lean * 1.5)) * (1 - t * t * (3 - 2 * t)); }
    hidden += 1 - Math.min(1, 1.3 * sum / pairs); }
  return hidden / 16;
}
describe('the soft shade where things meet', () => {
  const eye = 1.5, tall = Math.tan(.4), road = (_u: number, v: number) => { const down = -(v * 2 - 1) * tall; return down > .01 ? eye / down : 1e4; };
  it('never darkens a flat road, near or far', () => { for (const v of [.05, .2, .35, .42]) expect(shadeOf(road, .5, v)).toBeGreaterThan(.995); });
  it('darkens the foot of a wall that stands on it, and not the ground a few metres off', () => {
    const wall = (u: number, v: number) => Math.min(road(u, v), 8); const foot = .5 - eye / 8 / tall / 2;
    expect(shadeOf(wall, .5, foot - .004)).toBeLessThan(.85); expect(shadeOf(wall, .5, .1)).toBeGreaterThan(.97);
  });
  it('is drawn from High up and costs nothing below, in shaders that both languages take', () => {
    expect(SHADE_PAIRS.slice(0, 3)).toEqual([0, 0, 0]); expect(Math.min(...SHADE_PAIRS.slice(3))).toBeGreaterThan(3); expect(dialectProblems(SHADE)).toEqual([]);
    for (const wgsl of [true, false]) for (const pass of [0, 1] as const) expect(shadeSource(pass, wgsl)).toContain(wgsl ? '@fragment' : 'void main');
    // The model above is the shader's own sum.
    for (const part of ['.06+.94*share*share', '(n*.618034+spin)*3.14159', '-.035-.0012*z/(along*metres)', 'smoothstep(1.1,2.6,lean)', '1.3*hidden/shadeHow.x', '(cell.x+4.*cell.y+.5)*.0625']) expect(SHADE).toContain(part);
  });
});

describe('a 2K screen (2560 x 1440)', () => {
  /** Pixels drawn across and down, in a full-screen window, by what the system scales the page by. */
  const drawn = (ratio: number, scale: number) => { const k = hardwareScaling(ratio, scale); return [Math.floor(2560 / ratio / k), Math.floor(1440 / ratio / k)]; };
  it.each([1, 1.25, 1.5, 2])('is drawn dot for dot from Medium up with the system at %d', ratio => {
    for (const level of ['Medium', 'High', 'Ultra'] as const) expect(drawn(ratio, QUALITY[level].scale)).toEqual([2560, 1440]); expect(drawn(ratio, QUALITY.Extreme.scale)).toEqual([3200, 1800]);
    for (const tier of AUTO_TIERS) expect(drawn(ratio, tier.scale)).toEqual([2560, 1440]);
    // The light levels give up dots first, but no more than an ordinary 1080p screen has.
    expect(drawn(ratio, QUALITY.Low.scale)[1]).toBeGreaterThan(1200); expect(drawn(ratio, QUALITY.Minimum.scale)[1]).toBeGreaterThan(1000);
  });
  it('starts Automatic high on a strong card and lower on a small one, and steps down when frames are late', () => {
    const pixels = 2560 * 1440; expect(guessTier({ graphics: 'NVIDIA GeForce RTX 5060', cores: 28, memoryGb: 8, pixels })).toBe(1); expect(guessTier({ graphics: 'Intel UHD Graphics 630', cores: 8, memoryGb: 8, pixels })).toBeGreaterThan(3);
    const auto = new AdaptiveQuality(); auto.startAt({ startTier: 1, bestTier: 0 }); let t = 0; for (let k = 0; k < 900; k++) { const ms = 32 * auto.scale ** 2 / auto.tier ** .3; t += ms / 1000; auto.sample(ms, t, 75, ms); } expect(auto.tier > 1 || auto.scale < 1).toBe(true);
  });
  it('spreads the glow of a lamp over the same share of the picture as on a smaller screen', () => {
    const engine = new NullEngine(), scene = new Scene(engine), camera = new FreeCamera('eye', Vector3.Zero(), scene), post = new PostEffects(scene, () => [camera], true); post.setLevel(3, 1, 0); let tall = 1080; engine.getRenderHeight = () => tall;
    const width = () => (post as unknown as { pipeline: { bloomKernel: number } }).pipeline.bloomKernel, light = [1, 1, 1] as const; post.setLight(light, light, 1); const small = width(); tall = 1440; post.setLight(light, light, 1); expect(width() / small).toBeCloseTo(1.25, 1); tall = 2160; post.setLight(light, light, 1); expect(width() / small).toBeCloseTo(2, 1);
  });
});
