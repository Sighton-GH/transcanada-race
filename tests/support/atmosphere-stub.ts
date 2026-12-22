/** Stand-ins for the renderer's atmosphere and post-processing in fixtures that build a GameRenderer by hand. */
import { vi } from 'vitest';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
export function atmosphereStub() {
  return {
    atmosphere: { update: vi.fn(), setQuality: vi.fn(), environment: vi.fn(() => null), dispose: vi.fn(), farEnabled: false, hazeDensity: 1 / 70000,
      haze: [0.5, 0.55, 0.6], sunColour: [1, 0.95, 0.85], sunIntensity: 2.5, zenith: [0.1, 0.2, 0.4] },
    post: { setLevel: vi.fn(), dispose: vi.fn(), enabled: false },
    lightSun: { x: 0.4, y: 0.6, z: 0.2 },
    sun: { direction: Vector3.Zero(), position: Vector3.Zero(), intensity: 0, diffuse: new Color3(1, 1, 1), specular: new Color3(1, 1, 1) },
    hemi: { intensity: 0, diffuse: new Color3(1, 1, 1), groundColor: new Color3(0, 0, 0) },
  };
}
