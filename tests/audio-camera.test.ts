import { afterEach, describe, expect, it } from 'vitest';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { cameraAudioPose } from '../src/render/audio-listener';
const scenes: Scene[] = [];
const makeScene = () => { const scene = new Scene(new NullEngine()); scenes.push(scene); return scene; };
afterEach(() => { for (const scene of scenes.splice(0)) { const engine = scene.getEngine(); scene.dispose(); engine.dispose(); } });
describe('actual Babylon camera transforms for spatial audio (no sound or browser acceptance)', () => {
  it.each([false, true])('reads a just-changed chase target without a Ray extension; right handed = %s', rightHanded => {
    const scene = makeScene(); scene.useRightHandedSystem = rightHanded;
    const camera = new FreeCamera('chase', new Vector3(4, 3, -7), scene);
    camera.setTarget(new Vector3(14, 3, 13));
    expect(cameraAudioPose(camera).position).toEqual({ x: 4, y: 3, z: -7 });
    expect(cameraAudioPose(camera).heading).toBeCloseTo(Math.atan2(10, 20), 6);
    camera.position.set(-20, 7, 3); camera.setTarget(new Vector3(-20, 7, -30));
    const pose = cameraAudioPose(camera);
    expect(pose.position).toEqual({ x: -20, y: 7, z: 3 });
    expect(Math.abs(pose.heading)).toBeCloseTo(Math.PI, 6);
  });
  it('uses the real orbit view direction instead of the recorded vehicle heading', () => {
    const scene = makeScene(), target = new Vector3(5, 2, -8);
    const camera = new ArcRotateCamera('photo', .7, 1.1, 12, target, scene);
    const pose = cameraAudioPose(camera), delta = target.subtract(new Vector3(pose.position.x, pose.position.y, pose.position.z));
    expect(pose.heading).toBeCloseTo(Math.atan2(delta.x, delta.z), 6);
    expect(Math.hypot(delta.x, delta.y, delta.z)).toBeCloseTo(12, 5);
  });
  it('includes a moved cockpit parent in global position and orientation without rendering first', () => {
    const scene = makeScene(), parent = new TransformNode('car', scene);
    parent.position.set(50, 10, 90); parent.rotation.y = Math.PI / 2;
    const camera = new FreeCamera('cockpit', new Vector3(0, 1, 2), scene); camera.parent = parent;
    let pose = cameraAudioPose(camera);
    expect(pose.position.x).toBeCloseTo(52, 5); expect(pose.position.y).toBeCloseTo(11, 5); expect(pose.position.z).toBeCloseTo(90, 5);
    expect(pose.heading).toBeCloseTo(Math.PI / 2, 6);
    parent.position.x -= 256; parent.computeWorldMatrix(true);
    pose = cameraAudioPose(camera); expect(pose.position.x).toBeCloseTo(-204, 5);
  });
});
