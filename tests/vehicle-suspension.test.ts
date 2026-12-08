import { describe, expect, it } from 'vitest';
import { suspensionCompressionVelocity } from '../src/vehicles/suspension';

const zero = { x: 0, y: 0, z: 0 };
const vertical = { x: 0, y: 1, z: 0 };

describe('contact-plane suspension damping geometry', () => {
  it('does not invent damping during horizontal motion with a pitched or rolled chassis', () => {
    for (const pitch of [-0.2, -0.0276, 0, 0.0276, 0.2]) {
      const up = { x: 0, y: Math.cos(pitch), z: Math.sin(pitch) };
      for (const speed of [-120, 0, 20, 100]) expect(suspensionCompressionVelocity(up, vertical, 0.5, { x: 12, y: 0, z: speed }, zero, zero)).toBe(0);
    }
    const rolled = { x: Math.sin(0.2), y: Math.cos(0.2), z: 0 };
    expect(suspensionCompressionVelocity(rolled, vertical, 0.5, { x: 100, y: 0, z: 20 }, zero, zero)).toBe(0);
  });
  it('matches the finite derivative of an independently computed rotating-ray plane intersection', () => {
    const y = 0.45, pitch = 0.08, pitchRate = 0.6, verticalSpeed = 0.3, dt = 1e-6;
    const up = { x: 0, y: Math.cos(pitch), z: Math.sin(pitch) };
    const lengthNow = y / Math.cos(pitch);
    const lengthLater = (y + verticalSpeed * dt) / Math.cos(pitch + pitchRate * dt);
    const independentCompressionRate = -(lengthLater - lengthNow) / dt;
    expect(suspensionCompressionVelocity(up, vertical, lengthNow, { x: 40, y: verticalSpeed, z: 90 }, zero, { x: pitchRate, y: 0, z: 0 })).toBeCloseTo(independentCompressionRate, 6);
  });
  it('uses moving ground at the contact point and an inclined road normal', () => {
    const normal = { x: 0, y: Math.cos(0.12), z: -Math.sin(0.12) };
    const alongRoad = { x: 0, y: 50 * Math.sin(0.12), z: 50 * Math.cos(0.12) };
    expect(suspensionCompressionVelocity(vertical, normal, 0.5, alongRoad, zero, zero)).toBeCloseTo(0, 12);
    expect(suspensionCompressionVelocity(vertical, vertical, 0.5, { x: 0, y: -0.4, z: 100 }, { x: 0, y: 0.1, z: 0 }, zero)).toBeCloseTo(0.5, 12);
    expect(suspensionCompressionVelocity(vertical, vertical, 0.5, alongRoad, alongRoad, zero)).toBe(0);
  });
});
