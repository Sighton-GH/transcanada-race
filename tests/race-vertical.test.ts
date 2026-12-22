import { describe, expect, it } from 'vitest';
import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { LocalFrame } from '../src/world/geodesy';
import { RACE_FRAME_ORIGIN } from '../src/race/legs';
import { frameLeanDeg, localVerticalAt } from '../src/world/race-vertical';
import { JOIN_BLEND_M, joinBlendWeight } from '../src/world/route-sections';

describe('G02/G19 one frame over the whole race route', () => {
  const frame = new LocalFrame(RACE_FRAME_ORIGIN);
  it('gives the true vertical far from the frame origin, where the frame leans', () => {
    expect(frameLeanDeg(frame, { x: 0, y: 0, z: 0 })).toBeLessThan(1e-6);
    // Horseshoe Bay and Banff are each about 290 km from the origin: the frame leans about 2.6 degrees there.
    for (const place of [{ lat: 49.375, lon: -123.272 }, { lat: 51.178, lon: -115.571 }]) {
      const at = frame.toLocal({ ...place, height: 0 });
      expect(frameLeanDeg(frame, at)).toBeGreaterThan(2.3); expect(frameLeanDeg(frame, at)).toBeLessThan(2.9);
      const { up, rotation } = localVerticalAt(frame, at);
      // The rotation turns the local up onto `up`, as the renderer applies it to the sky and cameras.
      const turned = Vector3.Up().applyRotationQuaternion(new Quaternion(rotation.x, rotation.y, rotation.z, rotation.w));
      expect(turned.x).toBeCloseTo(up.x, 9); expect(turned.y).toBeCloseTo(up.y, 9); expect(turned.z).toBeCloseTo(up.z, 9);
      // Up points away from the origin side: level ground there tilts towards the origin in frame terms.
      expect(up.x * at.x + up.z * at.z).toBeGreaterThan(0);
    }
  });
  it('bends a section start onto the section before it over JOIN_BLEND_M, smoothly', () => {
    expect(joinBlendWeight(0)).toBe(1); expect(joinBlendWeight(-5)).toBe(1);
    expect(joinBlendWeight(JOIN_BLEND_M / 2)).toBeCloseTo(.5, 9);
    expect(joinBlendWeight(JOIN_BLEND_M)).toBe(0); expect(joinBlendWeight(JOIN_BLEND_M * 3)).toBe(0);
    for (let m = 1; m <= JOIN_BLEND_M; m++) expect(joinBlendWeight(m)).toBeLessThan(joinBlendWeight(m - 1));
  });
});
