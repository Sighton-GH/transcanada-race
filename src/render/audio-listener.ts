import type { Camera } from '@babylonjs/core/Cameras/camera';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';

/** Read the actual camera transform without loading Babylon's picking/ray extension. */
export function cameraAudioPose(camera: Camera): { position: { x: number; y: number; z: number }; heading: number } {
  // getDirection updates the camera world matrix, including a changed parent or
  // a just-updated chase/cockpit target, before globalPosition is read.
  const forward = camera.getDirection(new Vector3(0, 0, camera.getScene().useRightHandedSystem ? -1 : 1));
  const position = camera.globalPosition;
  return {
    position: { x: position.x, y: position.y, z: position.z },
    heading: Math.atan2(forward.x, forward.z),
  };
}
