import {expect, it} from 'vitest';
import {NullEngine} from '@babylonjs/core/Engines/nullEngine';
import {Scene} from '@babylonjs/core/scene';
import {CreatePlane} from '@babylonjs/core/Meshes/Builders/planeBuilder';
import {CarPalette} from '../src/render/car-palette';
import {trafficCarSample, trafficGlassSample} from '../src/render/prepare-glass';
import {drawLoadedMaterials} from '../src/render/prepare-passes';
import {beyondDrawRange} from '../src/render/draw-candidates';
import {limitRange} from '../src/render/draw-range';
import {FreeCamera} from '@babylonjs/core/Cameras/freeCamera';
import {Vector3} from '@babylonjs/core/Maths/math.vector';
import {StandardMaterial} from '@babylonjs/core/Materials/standardMaterial';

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

it('G16 draws one of what is only shown within a range while the clock stands still, and then limits it again', () => {
  const engine = new NullEngine(), scene = new Scene(engine);
  try {
    const camera = scene.activeCamera = new FreeCamera('driver', Vector3.Zero(), scene), stop = CreatePlane('fuel-station', {}, scene);
    stop.material = new StandardMaterial('canopy', scene); stop.position.z = 50_000; stop.computeWorldMatrix(true); limitRange(stop, 3500);
    // A place out of reach is not among the camera's candidates (draw-candidates.ts).
    const none = () => ({data: [], length: 0}); scene.getActiveMeshCandidates = none;
    const drawn = () => { scene.render(); return scene.getActiveMeshes().data.slice(0, scene.getActiveMeshes().length); };
    expect(beyondDrawRange(stop, camera)).toBe(true); expect(drawn()).not.toContain(stop);
    const range = stop.getLODLevels()[0]!.distanceOrScreenCoverage;
    drawLoadedMaterials(scene.meshes, () => { expect(drawn()).toContain(stop); });
    expect(scene.getActiveMeshCandidates).toBe(none); expect(stop.alwaysSelectAsActiveMesh).toBe(false);
    expect(stop.getLODLevels().map(level => [level.distanceOrScreenCoverage, level.mesh])).toEqual([[range, null]]);
    expect(beyondDrawRange(stop, camera)).toBe(true);
  } finally { scene.dispose(); engine.dispose(); }
});

it('G16 prepares the body of an ordinary car for the mirrors and leaves nothing behind', () => {
  const engine = new NullEngine(), scene = new Scene(engine);
  try {
    const release = trafficCarSample(scene, 1), car = scene.meshes.filter(mesh => mesh.name === 'traffic-sedan-skin');
    expect(car).toHaveLength(1); expect(car[0]!.isEnabled() && car[0]!.alwaysSelectAsActiveMesh).toBe(true);
    release(); expect(scene.meshes.filter(mesh => mesh.isEnabled())).toEqual([]);
  } finally { scene.dispose(); engine.dispose(); }
});
