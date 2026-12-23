import { afterEach, describe, expect, it } from 'vitest';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Scene } from '@babylonjs/core/scene';
import type { PostProcess } from '@babylonjs/core/PostProcesses/postProcess';
import { PostEffects } from '../src/render/post';

const engines: NullEngine[] = [];
afterEach(() => { for (const engine of engines.splice(0)) engine.dispose(); });

function effects(level: number) {
  const engine = new NullEngine(); engines.push(engine);
  // The upscaler needs WebGL 2 or WebGPU, as the game does.
  Object.defineProperty(engine, 'version', { get: () => 2 });
  Object.assign(engine.getCaps(), { textureHalfFloatRender: true, textureHalfFloatLinearFiltering: true });
  const scene = new Scene(engine), cameras = ['driving', 'orbit'].map(name => new FreeCamera(name, Vector3.Zero(), scene)), post = new PostEffects(scene, () => cameras, true);
  post.setLevel(level);
  /** The passes of each camera in drawing order, with the share of the screen each reads its picture at. */
  const passes = () => cameras.map(camera => (camera._postProcesses.filter(Boolean) as PostProcess[]).map(pass => [pass.name, +(pass as unknown as { _options: number })._options.toFixed(3)] as const));
  return { engine, post, passes };
}

describe('G16/G22 FSR upscaling', () => {
  it('draws at two thirds, runs every other pass there, and upscales and sharpens last', () => {
    const { engine, post, passes } = effects(1);
    post.setScale(.67);
    for (const list of passes()) expect(list).toEqual([['imageProcessing', .67], ['fxaa', .67], ['tcr-upscaleUpscale', .67], ['tcr-upscaleSharpen', 1]]);
    expect(engine.getHardwareScalingLevel()).toBe(1);
  });
  it('keeps the bloom passes in proportion', () => {
    const { post, passes } = effects(2), full = passes()[0]!;
    post.setScale(.5);
    const small = passes()[0]!;
    expect(small.map(([name]) => name).slice(0, full.length)).toEqual(full.map(([name]) => name));
    full.forEach(([, share], i) => expect(small[i]![1]).toBeCloseTo(share / 2, 2));
    expect(small.slice(full.length).map(([name]) => name)).toEqual(['tcr-upscaleUpscale', 'tcr-upscaleSharpen']);
  });
  it('is off at full resolution, and leaves every pass as it was', () => {
    for (const level of [0, 1, 2, 3]) {
      const { post, passes } = effects(level), before = passes();
      expect(post.upscaling).toBe(false);
      post.setScale(.75); expect(post.upscaling).toBe(true); expect(passes()).not.toEqual(before);
      post.setScale(1); expect(post.upscaling).toBe(false); expect(passes()).toEqual(before);
    }
  });
  it('multisamples only where nothing before it smooths edges, and stays on when the level changes', () => {
    const { post, passes } = effects(0);
    post.setScale(.85);
    expect(passes()[0]!.map(([name]) => name)).toEqual(['tcr-upscaleUpscale', 'tcr-upscaleSharpen']);
    const samples = () => (post as unknown as { upscaler: { samples: number } }).upscaler.samples;
    expect(samples()).toBe(4);
    post.setLevel(1);
    expect(post.upscaling).toBe(true);
    expect(samples()).toBe(1);
    expect(passes()[0]!.at(-1)![0]).toBe('tcr-upscaleSharpen');
    expect(passes()[0]![0]).toEqual(['imageProcessing', .85]);
  });
  it('rejects a scale it cannot upscale from', () => {
    const { post } = effects(1);
    for (const scale of [0, -1, 1.2, NaN]) expect(() => post.setScale(scale)).toThrow('Invalid upscaling');
  });
});
