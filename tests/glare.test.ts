/** What glows on the screen: lamps and glints, and no white paint (src/render/look/glare.ts). */
import { describe, expect, it } from 'vitest';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { ShaderStore } from '@babylonjs/core/Engines/shaderStore';
import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Atmosphere } from '../src/render/atmosphere';
import { PostEffects } from '../src/render/post';
import { glareFrom, glareOf, installGlare } from '../src/render/look/glare';
import { BEAM_GLOW, BRAKE_GLOW, RUNNING_GLOW, SIGNAL_GLOW } from '../src/render/car';
import { emergencyGlow } from '../src/render/emergency-glow';
import { raceWorld } from './support/ground-tiles';

type Rgb = readonly [number, number, number];
/** Sun and sky as the game has them, by the height of the sun and the clouds. */
async function light(): Promise<(sunY: number, overcast: number) => { sun: Rgb; sky: Rgb }> {
  const { route } = await raceWorld(), engine = new NullEngine(), context = new Proxy({}, { get: (_, name) => name === 'createImageData' || name === 'getImageData' ? (a: number, b: number, w = a, h = b) => ({ data: new Uint8ClampedArray(w * h * 4) }) : () => undefined, set: () => true });
  engine.createCanvas = (width, height) => ({ width, height, getContext: () => context, remove() {} }) as unknown as ReturnType<NullEngine['createCanvas']>;
  const scene = new Scene(engine), air = new Atmosphere(scene, new TransformNode('root', scene), route), at = route.sample(20000);
  return (sunY, overcast) => { air.update({ sun: { x: Math.sqrt(1 - sunY * sunY), y: sunY, z: 0 }, overcast, fog: .03, rain: 0, timeS: 0, season: 'summer', focus: { x: at.x, z: at.z } }); return { sun: [...air.sunLight], sky: [...air.skyLight] }; };
}
const lit = ({ sun, sky }: { sun: Rgb; sky: Rgb }, white: number, facing = 1): Rgb => [0, 1, 2].map(k => white * (sun[k]! * facing + sky[k]!)) as unknown as Rgb;

describe('glare', () => {
  it('leaves white paint alone at every height of the sun, under every sky', async () => {
    const of = await light(); for (const y of [.02, .06, .12, .3, .6, .9]) for (const cloud of [0, .4, .8]) { const now = of(y, cloud); expect(glareOf(lit(now, .95), glareFrom(now.sun, now.sky)), `sun ${y} cloud ${cloud}`).toBe(0); }
  });
  it('keeps the glow of every lamp of a car in the dark, and leaves alone what its headlamps light up', async () => {
    const night = (await light())(-.5, 0), from = glareFrom(night.sun, night.sky);
    for (const lamp of [BEAM_GLOW[1], BRAKE_GLOW, RUNNING_GLOW, SIGNAL_GLOW[1], emergencyGlow(true, 0, true).blue, emergencyGlow(true, 0, true).red]) expect(glareOf(lamp, from)).toBeGreaterThan(.3);
    expect(glareOf([.4, .4, .38], from)).toBe(0);
  });
  it('keeps the glint of the sun by day, and lets a tunnel\'s lamps glow while the sun is out', async () => {
    const noon = (await light())(.85, 0); expect(glareOf([9, 9, 8.5], glareFrom(noon.sun, noon.sky))).toBeGreaterThan(.4);
    expect(glareFrom(noon.sun, noon.sky, 0)).toBeLessThan(glareFrom(noon.sun, noon.sky) * .5);
  });
  it('is what both shader languages do, and what the picture is drawn with', () => {
    installGlare(); for (const store of [ShaderStore.ShadersStore, ShaderStore.ShadersStoreWGSL]) { const text = store['extractHighlightsPixelShader']!; expect(text).toContain('threshold'); expect(text).not.toContain('step('); }
    const scene = new Scene(new NullEngine()), camera = new FreeCamera('eye', Vector3.Zero(), scene), post = new PostEffects(scene, () => [camera], true); post.setLevel(3, 1, 0);
    post.setLight([2.6, 2.5, 2.2], [.5, .6, .8], 1); const pipeline = (post as unknown as { pipeline: { bloomThreshold: number } }).pipeline;
    expect(Math.pow(pipeline.bloomThreshold, 1 / 2.2)).toBeCloseTo(glareFrom([2.6, 2.5, 2.2], [.5, .6, .8]), 5);
  });
});
