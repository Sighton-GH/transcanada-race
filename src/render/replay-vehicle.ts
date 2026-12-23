import { createVehicleState } from '../vehicles/state';
import { validSupportTruck } from '../vehicles/service';
import type { VehicleState, WheelId } from '../vehicles/types';
import type { ReplayVehicle, ReplayVehiclePresentation } from '../race/replay';

export function captureVehiclePresentation(vehicle: VehicleState): ReplayVehiclePresentation {
  return structuredClone({ cosmetics: vehicle.cosmetics, damage: vehicle.damage, service: vehicle.service, accelerationMps2: vehicle.accelerationMps2,
    fuelL: vehicle.fuelL, batteryKwh: vehicle.batteryKwh, nitro: vehicle.nitro, temperatureC: vehicle.temperatureC, brakeTemperatureC: vehicle.brakeTemperatureC });
}

/** Nothing on this car is broken, bent or being filled: its paint and pose say all there is to draw. */
export function ordinary(vehicle: VehicleState): boolean {
  const { wheels, ...parts } = vehicle.damage; return !vehicle.destroyed && vehicle.service.phase === 'idle' && Object.values(parts).every(share => share === 0) && Object.values(wheels).every(share => share === 0);
}

/** Recorded state or deterministic legacy defaults; never the live paused car. */
export function replayVehicleState(record: ReplayVehicle): VehicleState {
  const vehicle = createVehicleState(record.carId, { x: record.x, y: record.y, z: record.z });
  vehicle.heading = record.heading; vehicle.speedMps = record.speedMps; vehicle.steeringAngleRad = record.steer;
  vehicle.damage.body = record.damage; if (record.paint) vehicle.cosmetics.paint = record.paint;
  if (record.presentation) {
    const p = record.presentation;
    vehicle.cosmetics = structuredClone(p.cosmetics); vehicle.damage = structuredClone(p.damage); vehicle.service = structuredClone(p.service);
    if (!validSupportTruck(vehicle.service.truck)) delete vehicle.service.truck;
    for (const key of ['accelerationMps2', 'fuelL', 'batteryKwh', 'nitro', 'temperatureC', 'brakeTemperatureC'] as const) vehicle[key] = p[key];
  } else if (record.braking) vehicle.accelerationMps2 = -2;
  if (record.rotation) vehicle.rotation = { ...record.rotation }; else delete vehicle.rotation;
  if (record.sound) { vehicle.engineRpm = record.sound.rpm; vehicle.gear = record.sound.gear; vehicle.turboSpool = record.sound.turbo; vehicle.nitroActive = record.sound.nitro; }
  for (const key of Object.keys(vehicle.wheels) as WheelId[]) vehicle.wheels[key] = { ...vehicle.wheels[key], angleRad: record.wheelAngle, ...record.wheels?.[key] };
  return vehicle;
}
