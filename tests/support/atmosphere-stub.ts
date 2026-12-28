/** Stand-ins for the renderer's atmosphere and post-processing in fixtures that build a GameRenderer by hand. */
import { vi } from 'vitest';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { getVehicleDefinition, VEHICLES } from '../../src/vehicles';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
export function atmosphereStub() {
  return {
    // The garage is always there; these tests stay on the road.
    showroom: { show: () => undefined, dispose: () => undefined }, groundReturn: { update: () => [0, 0, 0] },
    // What the shoulder's dust and the garage ask of the car; a test with a car of its own sets it after this.
    playerDefinition: getVehicleDefinition(VEHICLES[0]!.id),
    atmosphere: { update: vi.fn(), setQuality: vi.fn(), environment: vi.fn(() => null), landHeight: () => null, leapEnvironment: vi.fn(), dispose: vi.fn(), farEnabled: false, hazeDensity: 1 / 70000,
      haze: [0.5, 0.55, 0.6], sunColour: [1, 0.95, 0.85], sunLight: [2.6, 2.5, 2.3], skyLight: [0.5, 0.6, 0.8], groundLight: [0.2, 0.2, 0.18], glare: [0.4, 0.38, 0.3], air: { hazePerM: 1 / 26000, fogPerM: 0 } },
    light: { sunward: { x: 0, y: 1, z: 0 }, upload: vi.fn(), setLamps: vi.fn(), setTunnels: vi.fn() },
    eye: { step: vi.fn((wanted: number) => wanted) }, lastExposureS: 0,
    tunnels: { near: () => [] }, nightLights: { update: vi.fn(() => []) }, bores: [], brightness: { headlights: 0, street: 0 }, shelter: 1, whiteness: 0, playerForward: [0, 0, 1], sprayers: [],
    waterPicture: { rehearsing: false, dispose: vi.fn(), setQuality: vi.fn() },
    post: { setLight: vi.fn(), setLevel: vi.fn(), beginFrame: vi.fn(), resetHistory: vi.fn(), dispose: vi.fn(), enabled: false, focus: vi.fn() },
    lightSun: { x: 0.4, y: 0.6, z: 0.2 }, lightHeight: 0.6, daylight: 3, hill: null, valley: [0, 0, 0, 1],
    sun: { direction: Vector3.Zero(), position: Vector3.Zero(), intensity: 0, diffuse: new Color3(1, 1, 1), specular: new Color3(1, 1, 1) },
    hemi: { intensity: 0, diffuse: new Color3(1, 1, 1), groundColor: new Color3(0, 0, 0) },
  };
}
