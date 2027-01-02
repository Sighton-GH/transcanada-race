/** Which lamps the night draws, and how many of them a level can light (src/render/look/night-lights.ts). */
import { describe, expect, it } from 'vitest';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { LAMP_LEVELS, NightLights } from '../src/render/look/night-lights';
import type { LitCar, NightState } from '../src/render/look/night-lights';

const forward = [0, 0, 1] as const, right = [1, 0, 0] as const, up = [0, 1, 0] as const;
const car = (x: number, player = false): LitCar => ({ x, y: 0, z: 0, forward, right, up, halfLengthM: 2.4, halfWidthM: .9, braking: false, player });
/** A dark night on a stretch of road with one lamp set beside it, `detail` the graphics level. */
function night(detail: number, cars: readonly LitCar[]): NightState {
  return { eye: { x: 0, y: 1, z: 0 }, origin: { x: 0, y: 0, z: 0 }, headlights: 1, street: 1, cars, beam: null, detail, fromInside: false, daylight: 0 };
}
const headlamps = (lamps: readonly { kind: string }[]) => lamps.filter(l => l.kind === 'head').length;

describe('street lamps take a lamp slot only where they are drawn', () => {
  it('lights every car on the road at Low, where no street lamp is ever drawn', () => {
    const scene = new Scene(new NullEngine()), lights = new NightLights(scene);
    // A lamp head 30 m ahead, of the kind the road's own posts are.
    lights.addStreetLamps('test', { heads: new Float32Array([0, 8, 30, 1]), anchor: { x: 0, y: 0, z: 0 } });
    const cars = [car(0, true), car(-4), car(-8), car(-12)];
    const low = lights.update(night(1, cars));
    // Four cars, one lamp each below detail 3, and Low's budget is four lamps.
    expect(headlamps(low)).toBe(4);
    // Low draws no post, so nothing of the street light is there to light.
    expect(low.filter(l => l.kind === 'spot' && l.range === 46)).toHaveLength(0);
    // Medium draws the post, and there the street lamp lights the road as well as the cars being lit.
    const medium = lights.update(night(2, cars));
    expect(headlamps(medium)).toBe(4);
    expect(medium.filter(l => l.kind === 'spot' && l.range === 46)).toHaveLength(1);
    lights.dispose(); scene.dispose();
  });
  it('keeps one lamp slot free for the street light at the levels that draw it', () => {
    expect(LAMP_LEVELS[1]!.street).toBeGreaterThan(0);
  });
});
