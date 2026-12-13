/**
 * Development pictures of the damage model (G06/G12): the player car at several damage levels
 * and an impact/totalled frame, drawn by the software rasteriser (tests/support/scene-raster.ts).
 * Neutral offline evidence of shapes and particle placement, not GPU output: there is no
 * transparency (smoke puffs draw as solid grey), no shadows and flat sky. Skipped unless
 *   TCR_DAMAGE_SNAPSHOTS=<output folder> npx vitest run tests/damage-snapshots.test.ts
 */
import { it } from 'vitest';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { nullScene } from './support/null-scene';
import { encodePng, rasterScene, type RasterCamera } from './support/scene-raster';
import { createCarVisual } from '../src/render/car';
import { CrashEffects, bonnetLocal } from '../src/render/crash-effects';
import { CrashSequence } from '../src/app/crash-sequence';
import { applyCollision, createVehicleState, getVehicleDefinition, damageScore, type CollisionEvent } from '../src/vehicles';

const out = process.env.TCR_DAMAGE_SNAPSHOTS;

it.skipIf(!out)('saves pictures of the car at several damage levels and a crash frame', () => {
  mkdirSync(out!, { recursive: true });
  const { scene, restore } = nullScene();
  try {
    const ground = MeshBuilder.CreateGround('asphalt-ground', { width: 80, height: 80 }, scene);
    const groundMat = new StandardMaterial('asphalt', scene); groundMat.diffuseColor = Color3.FromHexString('#4a4d50'); ground.material = groundMat;
    const def = getVehicleDefinition('atlas-v16');
    const car = createCarVisual(scene, def, true);
    car.root.position.set(0, def.cogHeightM, 0);
    const levels: Array<[string, string, CollisionEvent[]]> = [
      ['00-undamaged', 'Undamaged', []],
      ['01-light-front', 'One 30 km/h frontal knock', [{ deltaVMps: 8.5, side: 'front' }]],
      ['02-medium-front-left', 'A 60 km/h frontal hit and a side swipe on the left', [{ deltaVMps: 16, side: 'front' }, { deltaVMps: 13, side: 'left' }]],
      ['03-heavy-front', 'Several hard frontal hits, still drivable (not totalled)', [{ deltaVMps: 20, side: 'front' }, { deltaVMps: 20, side: 'front' }, { deltaVMps: 18, side: 'front' }, { deltaVMps: 14, side: 'left' }]],
      ['04-heavy-rear-right', 'Hard rear and right-side hits, still drivable', [{ deltaVMps: 20, side: 'rear' }, { deltaVMps: 19, side: 'rear' }, { deltaVMps: 17, side: 'right' }, { deltaVMps: 15, side: 'right' }]],
    ];
    const lookAt = (eye: Vector3, target: Vector3, fovDeg = 50): RasterCamera => {
      const d = target.subtract(eye);
      return { eye: { x: eye.x, y: eye.y, z: eye.z }, heading: Math.atan2(d.x, d.z), pitch: Math.atan2(d.y, Math.hypot(d.x, d.z)), fovDeg };
    };
    const target = new Vector3(0, .6, 0);
    const notes: string[] = [];
    for (const [file, caption, hits] of levels) {
      const state = createVehicleState(def, { x: 0, y: def.cogHeightM, z: 0 });
      for (const hit of hits) applyCollision(state, hit);
      car.update(state, false);
      const shots: Array<[string, RasterCamera]> = [
        ['chase', lookAt(new Vector3(0, 2.3, -7.2), new Vector3(0, .7, 1.5), 55)],
        ['front-left', lookAt(new Vector3(-3.6, 1.5, 5.2), target)],
        ['rear-right', lookAt(new Vector3(3.6, 1.6, -5.4), target)],
      ];
      for (const [view, camera] of shots) writeFileSync(join(out!, `${file}-${view}.png`), encodePng(rasterScene(scene, camera, { emissive: true })));
      const d = state.damage;
      notes.push(`${file}: ${caption}. structure ${(d.structure * 100).toFixed(0)}%, body ${(d.body * 100).toFixed(0)}%, powertrain ${(d.powertrain * 100).toFixed(0)}%, condition ${(100 - damageScore(d) * 100).toFixed(0)}%, totalled ${state.destroyed}`);
    }
    // Impact frame: a hard frontal crash that totals the car, 0.15 s after contact, with sparks,
    // debris and bonnet smoke from the renderer's pooled particles.
    const state = createVehicleState(def, { x: 0, y: def.cogHeightM, z: 0 });
    applyCollision(state, { deltaVMps: 20, side: 'front' });
    const cause = applyCollision(state, { deltaVMps: 60, side: 'front' });
    car.update(state, false);
    const effects = new CrashEffects(scene), crash = new CrashSequence();
    const burst = crash.impact(27, 'front', { x: 0, y: def.cogHeightM, z: 0 }, 0)!;
    crash.startTotalled(cause ?? 'accumulated-damage');
    effects.burst(burst, new Vector3(0, def.cogHeightM, 0), 0);
    const bonnet = bonnetLocal(def).add(new Vector3(0, def.cogHeightM, 0));
    for (let t = 0; t < .15; t += 1 / 60) effects.update(1 / 60, state, bonnet, 0);
    const view = crash.view(1 / 60);
    writeFileSync(join(out!, '05-totalled-impact-front-left.png'), encodePng(rasterScene(scene, lookAt(new Vector3(-3.8, 1.4, 5.6), target), { emissive: true })));
    for (let t = 0; t < 1.6; t += 1 / 60) { effects.update(1 / 60, state, bonnet, 0); crash.advanceTotalled(1 / 60); }
    const orbit = crash.view(1 / 60).orbit;
    const angle = orbit ? Math.PI + orbit.angleRad : Math.PI, dist = orbit?.distanceM ?? 8, up = orbit?.heightM ?? 3;
    writeFileSync(join(out!, '06-totalled-orbit.png'), encodePng(rasterScene(scene, lookAt(new Vector3(Math.sin(angle) * dist, up, Math.cos(angle) * dist), target), { emissive: true })));
    notes.push(`05/06: two frontal hits (20 then 60 m/s delta-v), totalled cause ${cause}; particles in flight ${JSON.stringify(effects.counts)}; banner "${view.message}"`);
    writeFileSync(join(out!, 'README.txt'), [
      'Software-raster pictures (tests/damage-snapshots.test.ts), car atlas-v16 on a flat grey plane.',
      'Not GPU output: no transparency (smoke puffs are solid grey), no shadows, no reflections, flat sky.',
      ...notes,
    ].join('\n') + '\n');
    effects.dispose();
  } finally { restore(); }
});
