import {expect, it} from 'vitest';
import {NullEngine} from '@babylonjs/core/Engines/nullEngine';
import {Scene} from '@babylonjs/core/scene';
import {CreatePlane} from '@babylonjs/core/Meshes/Builders/planeBuilder';
import {CarPalette} from '../src/render/car-palette';
import {trafficGlassSample} from '../src/render/prepare-glass';
import {drawLoadedMaterials} from '../src/render/prepare-passes';

it('prepares transparent traffic glass even when only distant cars are present', () => {
  const engine = new NullEngine(), scene = new Scene(engine);
  try {
    const glass = CarPalette.of(scene).glass;
    const distant = CreatePlane('swept-glazing', {}, scene);
    distant.material = glass;
    distant.isVisible = false;
    const sample = trafficGlassSample(scene)!;
    try {
      drawLoadedMaterials(scene.meshes, () => {
        expect(sample.alwaysSelectAsActiveMesh).toBe(true);
        expect(sample.material).toBe(glass);
        expect(sample.material?.needDepthPrePass).toBe(true);
        expect(sample.receiveShadows).toBe(true);
        expect(distant.isVisible).toBe(false);
      });
    } finally {
      sample.dispose();
    }
    expect(scene.meshes).toEqual([distant]);
    expect(scene.materials).toContain(glass);
    distant.isVisible = true;
    expect(trafficGlassSample(scene)).toBeNull();
  } finally {
    scene.dispose();
    engine.dispose();
  }
});
