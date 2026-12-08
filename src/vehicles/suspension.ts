import type { Vec3 } from './types';

/**
 * Rate of spring compression for a ray whose mount and direction both move.
 * Differentiating the contact-plane intersection avoids interpreting horizontal
 * travel as damping whenever the chassis pitches or rolls relative to the road.
 * Surface velocity is evaluated at the ray hit, including platform rotation.
 * Positive output means the strut is compressing.
 */
export function suspensionCompressionVelocity(
  up: Vec3, normal: Vec3, rayLengthM: number,
  mountVelocity: Vec3, surfaceVelocity: Vec3, angularVelocity: Vec3,
): number {
  const alignment = up.x * normal.x + up.y * normal.y + up.z * normal.z;
  if (alignment <= 0.2) return 0;
  const upDerivative = {
    x: angularVelocity.y * up.z - angularVelocity.z * up.y,
    y: angularVelocity.z * up.x - angularVelocity.x * up.z,
    z: angularVelocity.x * up.y - angularVelocity.y * up.x,
  };
  const normalMountSpeed = (mountVelocity.x - surfaceVelocity.x) * normal.x
    + (mountVelocity.y - surfaceVelocity.y) * normal.y
    + (mountVelocity.z - surfaceVelocity.z) * normal.z;
  const normalDirectionSpeed = upDerivative.x * normal.x + upDerivative.y * normal.y + upDerivative.z * normal.z;
  return (rayLengthM * normalDirectionSpeed - normalMountSpeed) / alignment;
}
