import { damageTotalsCar } from '../vehicles/totalled';
import {brakeLampsOn} from './vehicle-lights';
import { restoreWheelSound } from '../race/replay-wheel-sound';
import { readRoadFilm, recordRoadFilm } from '../race/replay-road-film';
import { replayDestruction } from '../race/replay-destruction';
import { responseSirenAllowed } from '../ai/incident';
import { createVehicleState } from '../vehicles/state';
import { validSupportTruck } from '../vehicles/service';
import type { VehicleState, WheelId } from '../vehicles/types';
import type { ReplayVehicle, ReplayVehiclePresentation } from '../race/replay';

export function captureVehiclePresentation(vehicle: VehicleState): ReplayVehiclePresentation {
  return structuredClone({ ...(vehicle.collapse?{collapse:vehicle.collapse,impactClock:vehicle.elapsedS}:{}),...(vehicle.cruiseActive ? {cruiseActive: true} : {}), ...(vehicle.limiterEnabled ? {limiterEnabled: true} : {}), cosmetics: vehicle.cosmetics, damage: vehicle.damage, service: vehicle.service, accelerationMps2: vehicle.accelerationMps2,
    fuelL: vehicle.fuelL, batteryKwh: vehicle.batteryKwh, nitro: vehicle.nitro, temperatureC: vehicle.temperatureC, brakeTemperatureC: vehicle.brakeTemperatureC });
}

/**
 * What a replay needs of traffic and police: pose, paint, lamps, speed and what is broken. Their wheels, springs and engine
 * note follow from those, so a busy road does not shorten the replay.
 */
export function briefRecord(recorded: ReplayVehicle, vehicle: VehicleState, responseCrew = false): ReplayVehicle {
  const { wheels, ...parts } = vehicle.damage, whole = Object.values(parts).every(share => !share) && Object.values(wheels).every(share => !share);
  const brief: ReplayVehicle = { ...recorded,
    ...(recorded.emergencyLights&&!responseSirenAllowed(responseCrew,vehicle.speedMps)?{siren:false}:{}),
    ...(vehicle.loading?{loading:vehicle.loading}:{}),...(vehicle.rearOpen?{rearOpen:vehicle.rearOpen}:{}),
    ...(vehicle.doorAngle?{doorAngle:vehicle.doorAngle}:{}),...(vehicle.outside?{outside:true}:{}), ...(vehicle.trailerPoses?{trailerPoses:vehicle.trailerPoses.slice()}:{}), ...(vehicle.hitches?{hitches:vehicle.hitches.slice()}:{}), braking: brakeLampsOn(vehicle), ...(whole ? {} : { hurt: structuredClone(vehicle.damage) }) }; delete brief.wheels; delete brief.destroyed; delete brief.film; Object.assign(brief,replayDestruction(vehicle),recordRoadFilm(vehicle.film)); return brief;
}

/** Recorded state or deterministic legacy defaults; never the live paused car. */
export function replayVehicleState(record: ReplayVehicle): VehicleState {
  const vehicle = createVehicleState(record.carId, { x: record.x, y: record.y, z: record.z });
  vehicle.rearOpen=record.rearOpen;vehicle.doorAngle=record.doorAngle;
  vehicle.loading=record.loading;vehicle.outside=record.outside;
  if(record.trailerPoses)vehicle.trailerPoses=record.trailerPoses.slice();
  if(record.hitches)vehicle.hitches=record.hitches.slice();
  vehicle.heading = record.heading; vehicle.speedMps = record.speedMps; vehicle.steeringAngleRad = record.steer;
  vehicle.damage.body = record.damage; if (record.paint) vehicle.cosmetics.paint = record.paint;
  if (record.presentation) {
    const p = record.presentation;
    vehicle.cruiseActive = p.cruiseActive === true;
    vehicle.limiterEnabled = p.limiterEnabled === true;
    if(p.collapse){vehicle.collapse={...p.collapse};vehicle.elapsedS=p.impactClock??0}
    vehicle.cosmetics = structuredClone(p.cosmetics); vehicle.damage = structuredClone(p.damage); vehicle.service = structuredClone(p.service);
    if (!validSupportTruck(vehicle.service.truck)) delete vehicle.service.truck;
    for (const key of ['accelerationMps2', 'fuelL', 'batteryKwh', 'nitro', 'temperatureC', 'brakeTemperatureC'] as const) vehicle[key] = p[key];
  } else {
    if (record.braking) vehicle.accelerationMps2 = -2;
    if (record.hurt) vehicle.damage = structuredClone(record.hurt);
  }
  vehicle.film = readRoadFilm(record.film);
  vehicle.destroyed = record.destroyed ?? damageTotalsCar(vehicle.damage);
  if (record.rotation) vehicle.rotation = { ...record.rotation }; else delete vehicle.rotation;
  if (record.sound) { vehicle.engineRpm = record.sound.rpm; vehicle.gear = record.sound.gear; vehicle.turboSpool = record.sound.turbo; vehicle.nitroActive = record.sound.nitro; }
  for (const key of Object.keys(vehicle.wheels) as WheelId[]) vehicle.wheels[key] = { ...vehicle.wheels[key], angleRad: record.wheelAngle, ...record.wheels?.[key] };
  restoreWheelSound(vehicle.wheels,record.wheelSound);
  return vehicle;
}
