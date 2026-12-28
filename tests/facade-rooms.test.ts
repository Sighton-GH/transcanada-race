import { afterEach, describe, expect, it } from 'vitest';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { BAY_LIGHT, roomGlow, ROOMS_DEFINITIONS } from '../src/render/facade-rooms';
import { paintOpenings } from '../src/render/facade-textures';
import { facadeSurface } from '../src/render/facades';
import { LandThingsMaterial } from '../src/render/land-things';
import { dialectProblems } from '../src/render/look/shader-dialect';
import { shaderFunctions } from './support/run-shader';
import { unevenSamples } from './support/uneven-samples';

const run = shaderFunctions(ROOMS_DEFINITIONS), luma = (c: number[]) => c[0]! * .2126 + c[1]! * .7152 + c[2]! * .0722;
const SHARE = .4, BAY = .45;
/** Light of a wall of windows at a pixel: `per` windows a pixel across and up. */
const wall = (u: number, v: number, per: [number, number], share = SHARE) => luma(run.facadeFarRooms!([u, v], per, 11, share) as number[]) * BAY;
const picture = (per: [number, number], shift = 0, size = 48, share = SHARE) => Array.from({ length: size * size }, (_, i) => wall(3 + (i % size + .5 + shift) * per[0], 5 + (Math.floor(i / size) + .5) * per[1], per, share));
const mean = (l: number[]) => l.reduce((a, b) => a + b, 0) / l.length, change = (a: number[], b: number[]) => mean(a.map((x, i) => Math.abs(x - b[i]!))) / mean(a);
/** What each pixel showed before: the one window its middle falls on. */
const oneWindow = (per: [number, number], shift = 0, size = 48) => Array.from({ length: size * size }, (_, i) => {
  const on = run.facadeRoomNumber!(Math.floor(3 + (i % size + .5 + shift) * per[0]) + 8, Math.floor(5 + (Math.floor(i / size) + .5) * per[1]) + 8, 19) as number;
  return luma(run.facadeRoomLamp!(on) as number[]) * (run.facadeRoomLight!(on, SHARE) as number) * BAY;
});
let engine: NullEngine | null = null; afterEach(() => { engine?.dispose(); engine = null; });

describe('lit rooms of a tower far off', () => {
  it('stay where they are when the picture moves by part of a pixel', () => {
    for (const per of [[1.5, 1], [3, 1.2], [6, 5]] as [number, number][]) {
      expect(change(oneWindow(per), oneWindow(per, .25)), `one window a pixel, ${per}`).toBeGreaterThan(.35);
      expect(change(picture(per), picture(per, .25)), `blocks, ${per}`).toBeLessThan(.3);
      // Moving on in small steps never lets a pixel jump.
      let most = 0; for (let k = 0; k < 40; k++) most = Math.max(most, Math.abs(wall(20 + k * .02 * per[0], 9.3, per) - wall(20 + (k + 1) * .02 * per[0], 9.3, per)));
      expect(most).toBeLessThan(.05 * 1.2);
    }
  });
  it('do not jump as the tower comes nearer', () => {
    let last = picture([8, 8], 0, 12);
    for (let per = 8 / 1.03; per > .4; per /= 1.03) {
      // The same places on the wall, seen by pixels three hundredths smaller.
      const now = Array.from({ length: 144 }, (_, i) => wall(3 + (i % 12 + .5) * 8, 5 + (Math.floor(i / 12) + .5) * 8, [per, per]));
      if (per < 7.8) expect(mean(now.map((x, i) => Math.abs(x - last[i]!))), `${per.toFixed(2)} windows a pixel`).toBeLessThan(.02);
      last = now;
    }
  });
  it('are single lights with dark ones between, and as bright on average as the windows are', () => {
    const real = mean(Array.from({ length: 4000 }, (_, i) => { const on = run.facadeRoomNumber!(i % 80 + 8, Math.floor(i / 80) + 8, 19) as number; return luma(run.facadeRoomLamp!(on) as number[]) * (run.facadeRoomLight!(on, SHARE) as number) * BAY; }));
    for (const per of [[.7, .7], [1.5, 1], [3, 1.2], [6, 5]] as [number, number][]) {
      const p = picture(per, 0, 64); expect(mean(p) / real, `${per}`).toBeGreaterThan(.8); expect(mean(p) / real, `${per}`).toBeLessThan(1.25);
      expect(p.filter(x => x < real * .25).length / p.length, `dark, ${per}`).toBeGreaterThan(.25); expect(p.filter(x => x > real * 1.5).length / p.length, `light, ${per}`).toBeGreaterThan(.15);
    }
    expect(Math.max(...picture([3, 3], 0, 16, -1))).toBe(0);
  });
  it('take over from the painted windows at about two pixels a window', () => {
    expect([.1, .3].map(p => run.facadeFarness!([p, .1]))).toEqual([0, 0]); expect(run.facadeFarness!([.1, .7])).toBe(1);
  });
  it('know how much of a bay is lit glass', () => {
    const size = 64, { data, layers } = paintOpenings(size), n = size * size;
    expect(BAY_LIGHT).toHaveLength(layers);
    for (let l = 0; l < layers; l++) {
      let light = 0; for (let i = l * n * 4; i < (l + 1) * n * 4; i += 4) light += Math.min(1, Math.max(0, data[i + 3]! / 127.5 - 1)) * (.3 + 1.25 * luma([data[i]! / 255, data[i + 1]! / 255, data[i + 2]! / 255])) / n;
      expect(Math.abs(light - BAY_LIGHT[l]!), `layer ${l}`).toBeLessThan(.035);
    }
  });
  it('are the same in both shader languages, with no uneven read in WebGPU', () => {
    expect(dialectProblems(ROOMS_DEFINITIONS)).toEqual([]);
    engine = new NullEngine(); const surface = facadeSurface(new Scene(engine), 16);
    for (const material of [surface.material, surface.minimumMaterial!]) {
      const plugin = (material.pluginManager as unknown as { _plugins: { getClassName(): string; getCustomCode(type: string, language: number): Record<string, string> }[] })._plugins.find(p => p.getClassName() === 'BuildingFacadePlugin')!;
      const [glsl, wgsl] = [0, 1].map(language => Object.values(plugin.getCustomCode('fragment', language)).join('\n'));
      for (const code of [glsl!, wgsl!]) { expect(code).toContain('facadeFarRooms('); expect(code).toContain('facadeBayLight(codes.y,variants)'); }
      expect(unevenSamples(wgsl!)).toEqual([]); expect(wgsl).not.toMatch(/\b(vec[234]|float)\s*\(/);
    }
  });
});

describe('lit rooms of the buildings further out', () => {
  const plugin = () => {
    engine = new NullEngine(); const things = new LandThingsMaterial(new Scene(engine));
    const own = (things.material.pluginManager as unknown as { _plugins: { getClassName(): string; getCustomCode(type: string, language: number): Record<string, string>; bindForSubMesh(u: unknown): void }[] })._plugins.find(p => p.getClassName() === 'LandThingPlugin')!;
    return { things, own };
  };
  it('shine as those by the road do, however far the eye has opened', () => {
    const { things, own } = plugin(), sent = new Map<string, number[]>(), uniforms = { updateFloat4: (name: string, ...v: number[]) => sent.set(name, v), updateFloat: () => {} };
    // A pane by the road: `roomGlow` on dark glass, .3 + 1.25 times its colour (facades.ts).
    for (const [sunY, night] of [[-.4, 1], [.01, .5], [.4, 0]] as const) { things.setAmbience(sunY); own.bindForSubMesh(uniforms); const pane = roomGlow(night) * (.3 + 1.25 * .12); expect(Math.abs(sent.get('thingReach')![3]! - pane)).toBeLessThanOrEqual(pane * .3 + 1e-9); }
    for (const language of [0, 1]) {
      const main = own.getCustomCode('fragment', language).CUSTOM_FRAGMENT_MAIN_BEGIN!, windows = main.slice(main.indexOf('kind>.5'), main.indexOf('kind>3.5'));
      expect(windows).toMatch(/thingGlow\*=(uniforms\.)?thingReach\.w;/); expect(windows).not.toMatch(/thingState\.x/); expect(windows).toContain('facadeFarRooms(grid,pixel,');
    }
    expect(unevenSamples(Object.values(own.getCustomCode('fragment', 1)).join('\n'))).toEqual([]);
  });
});
