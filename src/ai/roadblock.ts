import { puncture } from '../vehicles/puncture';
import { getVehicleDefinition, type VehicleState } from '../vehicles';

/** A spike strip across one lane. `pulledM`: how far its officers have dragged it towards the shoulder. */
export interface Strip { station: number; offset: number; x: number; y: number; z: number; heading: number; expires: number; pulledM?: number }
/** widthM: a little less than a lane. passedM: how far past it the player is when it is pulled in, at dragMps over dragM; it goes once further off than unseenM. */
export const STRIP = { widthM: 2.7, lastS: 60, passedM: 12, dragM: 9, dragMps: 3, unseenM: 260 } as const;
export function stripPlace(road: { x: number; y: number; z: number; heading: number }, station: number, offset: number, riseM: number, expires: number): Strip {
  return { station, offset, heading: road.heading, x: road.x + offset * Math.cos(road.heading), y: road.y + riseM, z: road.z - offset * Math.sin(road.heading), expires };
}
/** Pulls it to the right, off the road. */
export function dragStrip(strip: Strip, dt: number): void {
  const step = Math.min(STRIP.dragMps * dt, STRIP.dragM - (strip.pulledM ?? 0)); if (step <= 0) return;
  strip.pulledM = (strip.pulledM ?? 0) + step; strip.offset += step;
  strip.x += step * Math.cos(strip.heading); strip.z -= step * Math.sin(strip.heading);
}
const WHEELS = ['frontLeft', 'frontRight', 'rearLeft', 'rearRight'] as const;
/** Follows each wheel over the strip, front and rear on their own, so that a swerve can spare the ones behind. */
export function crossStrip(strip: Strip, vehicle: VehicleState, dt: number): void {
  const dx = vehicle.position.x - strip.x, dz = vehicle.position.z - strip.z;
  if (Math.abs(dx) > 22 || Math.abs(dz) > 22 || Math.abs(vehicle.position.y - strip.y) > 3) return;
  const def = getVehicleDefinition(vehicle.definitionId), c = Math.cos(strip.heading), s = Math.sin(strip.heading);
  const turn = vehicle.heading - strip.heading, u = Math.cos(turn), r = Math.sin(turn);
  const along = dx * s + dz * c, side = dx * c - dz * s, travel = (vehicle.speedMps * u - vehicle.lateralSpeedMps * r) * dt;
  for (let i = 0; i < 4; i++) {
    const x = (i % 2 ? 1 : -1) * def.trackM / 2, z = (i < 2 ? 1 - def.frontWeightFraction : -def.frontWeightFraction) * def.wheelbaseM;
    const gap = along + z * u - x * r;
    if (Math.abs(gap - travel * .5) > .22 + Math.abs(travel) * .5 || Math.abs(side + x * u + z * r) > STRIP.widthM / 2) continue;
    if (vehicle.wheels[WHEELS[i]!].grounded) puncture(vehicle.damage, WHEELS[i]!);
  }
}
