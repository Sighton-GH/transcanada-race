import { SeatMotion } from '../src/vehicles/handling';
import { afterEach, expect, it, vi } from 'vitest';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import { ShadowGenerator } from '@babylonjs/core/Lights/Shadows/shadowGenerator';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { Scene } from '@babylonjs/core/scene';
import { defaultSettings } from '../src/app/settings';
import { shadowParts } from '../src/render/actor-detail';
import { createPlayerVisual } from '../src/render/actor-visual';
import { GameRenderer } from '../src/render/renderer';
import { getVehicleDefinition } from '../src/vehicles';

let engine: NullEngine;
afterEach(() => { engine.dispose(); vi.unstubAllGlobals(); });

it('G15/G16 changes garage cars without replacing the scene passes or retaining old casters', () => {
  // The player instruments draw onto this stand-in. The player and shadow map are real.
  const context = new Proxy({}, { get: () => () => undefined, set: () => true });
  vi.stubGlobal('OffscreenCanvas', class {
    constructor(readonly width: number, readonly height: number) {}
    getContext() { return context; }
  });
  engine = new NullEngine();
  const scene = new Scene(engine), sun = new DirectionalLight('sun', new Vector3(0, -1, 0), scene);
  const shadow = new ShadowGenerator(256, sun), map = shadow.getShadowMap()!;
  const building = new Mesh('building', scene);
  shadow.addShadowCaster(building, false);
  const first = getVehicleDefinition('atlas-v16'), player = createPlayerVisual(scene, first, 3);
  for (const mesh of shadowParts(player.meshes)) shadow.addShadowCaster(mesh, false);
  const mirrors = { dispose: vi.fn() }, setQuality = vi.fn();
  const renderer = Object.create(GameRenderer.prototype) as GameRenderer;
  Object.assign(renderer, { seatMotion: new SeatMotion(),
    scene, shadow, player, mirrors, setQuality, carTier: 2, npcDetail: new Map(),
    settings: { ...defaultSettings(), quality: 'High' },
  });
  for (const definition of [getVehicleDefinition('longbow-gt'), first]) {
    const old = renderer.player;
    renderer.setCar(definition);
    expect(old.root.isDisposed()).toBe(true);
    expect(renderer.player.root.name).toBe(definition.id + '-rig');
    expect(shadow.getShadowMap()).toBe(map);
    expect(map.renderList!.map(mesh => mesh.uniqueId)).toEqual(
      [building, ...shadowParts(renderer.player.meshes)].map(mesh => mesh.uniqueId),
    );
    expect(map.renderList!.length).toBeGreaterThan(1);
  }
  expect(mirrors.dispose).toHaveBeenCalledOnce();
  expect(setQuality).not.toHaveBeenCalled();
  renderer.player.dispose();
});
