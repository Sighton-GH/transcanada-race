import { describe, expect, it } from 'vitest';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { BoardingAircraftVisual } from '../src/render/boarding-aircraft';

describe('fictional boarding aircraft', () => {
  it('starts hidden, animates deterministically from supplied time and releases all owned geometry', () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    try {
      const visual = new BoardingAircraftVisual(scene);
      const body = scene.getTransformNodeByName('switchback-airframe')!;
      const ramp = scene.getTransformNodeByName('rear-boarding-ramp')!;
      expect(visual.root.isEnabled()).toBe(false);
      expect(visual.meshes.length).toBeGreaterThan(8);
      expect(visual.meshes.length).toBeLessThan(24);
      expect(ramp.rotation.x).toBeCloseTo(-.36);
      visual.setPose({ x: 40, y: 7, z: 80 }, 1, 12);
      expect(visual.root.position.asArray()).toEqual([40, 7, 80]);
      expect(visual.root.rotation.y).toBe(1);
      expect(body.position.asArray()).toEqual([0, 8, 46]);
      expect(ramp.rotation.x).toBeGreaterThan(1.4);
      visual.setPose({ x: 40, y: 7, z: 80 }, 1, 0);
      expect(body.position.asArray()).toEqual([0, 0, 0]);
      expect(ramp.rotation.x).toBeCloseTo(-.36);
      visual.dispose();
      expect(scene.meshes).toHaveLength(0);
      expect(scene.materials.some(mat => mat.name.startsWith('switchback-'))).toBe(false);
    } finally { scene.dispose(); engine.dispose(); }
  });
});
