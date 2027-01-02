import {validCollapse} from '../vehicles/crumple';
import {validFlats} from "../vehicles/puncture";
import {validTrailerPoses,validHitches} from "../vehicles/traffic-rigs";
import { getVehicleDefinition } from './definitions';
import { createDamageState } from './damage';
import { createServiceState, validSupportTruck } from './service';
import { createWear } from './wear';
import { STOCK_TUNING, sanitizeTuning } from './tuning';
import { WHEEL_IDS, type Vec3, type VehicleDefinition, type VehicleState, type WheelState } from './types';
export const DEFAULT_ASSISTS = Object.freeze({ abs: true, traction: true, stability: true, automaticGearbox: true, steering: true });
export function createVehicleState(definition: VehicleDefinition | string, position: Vec3 = { x: 0, y: 0, z: 0 }): VehicleState {
  const def = typeof definition === 'string' ? getVehicleDefinition(definition) : definition;
  const wheels = Object.fromEntries(WHEEL_IDS.map(id => [id, {
    angularSpeedRad: 0, angleRad: 0, compressionM: def.massKg * 9.80665 * (id.startsWith('front') ? def.frontWeightFraction : 1 - def.frontWeightFraction) / (2 * def.springRateNPerM),
    normalLoadN: def.massKg * 9.80665 * (id.startsWith('front') ? def.frontWeightFraction : 1 - def.frontWeightFraction) / 2, slipRatio: 0, slipAngleRad: 0, temperatureC: 25, wear: 0, grounded: true,
  }])) as Record<(typeof WHEEL_IDS)[number], WheelState>;
  return {
    definitionId: def.id, position: { ...position }, heading: 0, speedMps: 0, lateralSpeedMps: 0,
    yawRate: 0, accelerationMps2: 0, lateralAccelerationMps2: 0, steeringAngleRad: 0,
    engineRpm: def.idleRpm, gear: 1, shiftCooldownS: 0, turboSpool: 0,
    fuelL: def.fuelCapacityL, batteryKwh: def.batteryCapacityKwh,
    fuelUsedL: 0, energyUsedKwh: 0, energyRegeneratedKwh: 0,
    nitro: 100, nitroActive: false, nitroCooldownS: 0,
    temperatureC: 35, brakeTemperatureC: 25, damage: createDamageState(), wear: createWear(), destroyed: false,
    cruiseActive: false, cruiseTargetMps: 100 / 3.6, cruiseIntegral: 0,
    limiterEnabled: false, limiterTargetMps: 120 / 3.6,
    assists: { ...DEFAULT_ASSISTS }, tuning: { ...STOCK_TUNING },
    cosmetics: { paint: def.baseColor, metallic: 0.7, wheelColor: '#929b9e', stripe: false },
    wheels, service: createServiceState(), distanceM: 0, peakSpeedMps: 0, elapsedS: 0,
  };
}
/** Reject corrupt state, rather than allowing NaN to poison the rigid-body world. */
export function validateVehicleState(value: unknown): value is VehicleState {
  if (typeof value !== 'object' || value === null) return false;
  const s = value as VehicleState;
  if(!validCollapse(s.collapse))return false;
  for(const n of [s.rearOpen,s.doorAngle,s.draft,s.loading])if(n!==undefined&&(!Number.isFinite(n)||n<0||n>1))return false;
  if(s.crewTime!==undefined&&(!Number.isFinite(s.crewTime)||s.crewTime<0))return false;
  if(s.carriedBy!==undefined&&typeof s.carriedBy!=='string')return false;
  let def: VehicleDefinition;
  try { def = getVehicleDefinition(s.definitionId); } catch { return false; }
  if(!validTrailerPoses(s.trailerPoses,s.definitionId)||!validHitches(s.hitches))return false;
  if (!s.position || !s.damage || !s.damage.wheels || !s.wheels || !s.assists || !s.tuning || !s.cosmetics || !s.service) return false;
  const numbers = [s.position.x, s.position.y, s.position.z, s.heading, s.speedMps, s.lateralSpeedMps, s.yawRate,
    s.accelerationMps2, s.lateralAccelerationMps2, s.steeringAngleRad, s.engineRpm, s.shiftCooldownS, s.turboSpool,
    s.fuelL, s.batteryKwh, s.fuelUsedL, s.energyUsedKwh, s.energyRegeneratedKwh, s.nitro, s.nitroCooldownS,
    s.temperatureC, s.brakeTemperatureC, s.cruiseTargetMps, s.cruiseIntegral, s.limiterTargetMps, s.distanceM, s.peakSpeedMps, s.elapsedS];
  if (!numbers.every(n => typeof n === 'number' && Number.isFinite(n))) return false;
  if (!Number.isInteger(s.gear) || s.gear < 1 || s.gear > def.gearRatios.length) return false;
  if (s.fuelL < 0 || s.fuelL > def.fuelCapacityL + 0.001 || s.batteryKwh < 0 || s.batteryKwh > def.batteryCapacityKwh + 0.001 || s.nitro < 0 || s.nitro > 100) return false;
  if (Math.abs(s.speedMps) > 300 || Math.abs(s.lateralSpeedMps) > 300 || Math.abs(s.yawRate) > 100) return false;
  if(!validFlats(s.damage))return false;
  if(s.damage.loose!==undefined&&(!Array.isArray(s.damage.loose)||s.damage.loose.length!==42||!s.damage.loose.every(Number.isFinite)))return false;
  if(s.damage.dents!==undefined&&(!Array.isArray(s.damage.dents)||s.damage.dents.length!==46||!s.damage.dents.every(v=>Number.isFinite(v)&&v>=0&&v<=1)))return false;
  if (s.damage.loss !== undefined && (!Number.isFinite(s.damage.loss) || s.damage.loss < 0 || s.damage.loss > 1 || (s.damage.loss === 1 && !s.destroyed))) return false;
  for (const value of [s.damage.structure, s.damage.body, s.damage.powertrain, s.damage.cooling, s.damage.brakes, s.damage.aero, s.damage.suspension, ...Object.values(s.damage.wheels)]) {
    if (!Number.isFinite(value) || value < 0 || value > 1) return false;
  }
  if (s.film !== undefined && (!s.film || ![s.film.dirt,s.film.snow,s.film.bonnet].every(n=>Number.isFinite(n)&&n>=0&&n<=1))) return false;
  if (s.wear !== undefined && (!s.wear || ![s.wear.engine, s.wear.brakes, s.wear.suspension].every(n => Number.isFinite(n) && n >= 0 && n <= 1))) return false;
  for (const id of WHEEL_IDS) {
    const w = s.wheels[id];
    if (!Number.isFinite(s.damage.wheels[id]) || s.damage.wheels[id] < 0 || s.damage.wheels[id] > 1) return false;
    if (!w || typeof w.grounded !== 'boolean' || ![w.angularSpeedRad, w.angleRad, w.compressionM, w.normalLoadN, w.slipRatio, w.slipAngleRad, w.temperatureC, w.wear].every(Number.isFinite)) return false;
  }
  if (['abs', 'traction', 'stability', 'automaticGearbox', 'steering'].some(key => typeof s.assists[key as keyof typeof s.assists] !== 'boolean')) return false;
  if ([s.destroyed, s.cruiseActive, s.limiterEnabled, s.nitroActive].some(v => typeof v !== 'boolean')) return false;
  if (!/^#[0-9a-fA-F]{6}$/.test(s.cosmetics.paint) || !/^#[0-9a-fA-F]{6}$/.test(s.cosmetics.wheelColor) || !Number.isFinite(s.cosmetics.metallic) || s.cosmetics.metallic < 0 || s.cosmetics.metallic > 1 || typeof s.cosmetics.stripe !== 'boolean') return false;
  const service = s.service;
  if (!['idle', 'requested', 'approaching', 'connecting', 'transferring', 'complete', 'cancelled'].includes(service.phase) || !['mobile', 'stationary'].includes(service.mode) || !['fuel', 'electric'].includes(service.resource)) return false;
  if (![service.phaseTimeS, service.deliveredL, service.deliveredKwh, service.cooldownS].every(n => Number.isFinite(n) && n >= 0) || typeof service.reason !== 'string' || service.reason.length > 500) return false;
  if (service.truck !== undefined && !validSupportTruck(service.truck)) return false;
  if ([s.fuelUsedL, s.energyUsedKwh, s.energyRegeneratedKwh, s.distanceM, s.elapsedS, s.peakSpeedMps, s.limiterTargetMps, s.cruiseTargetMps].some(n => n < 0)) return false;
  if (s.rotation && (![s.rotation.x, s.rotation.y, s.rotation.z, s.rotation.w].every(Number.isFinite) || Math.abs(Math.hypot(s.rotation.x, s.rotation.y, s.rotation.z, s.rotation.w) - 1) > 0.01)) return false;
  if (s.verticalSpeedMps !== undefined && (!Number.isFinite(s.verticalSpeedMps) || Math.abs(s.verticalSpeedMps) > 300)) return false;
  // Rapier stores body spin in float32. Checking the norm also bounds any
  // component after historical world-frame alignment rotations: individually
  // representable components can otherwise overflow during migration.
  if (s.angularVelocity) {
    const spin = [s.angularVelocity.x, s.angularVelocity.y, s.angularVelocity.z];
    if (!spin.every(Number.isFinite) || !Number.isFinite(Math.fround(Math.hypot(...spin)))) return false;
  }
  const clean = sanitizeTuning(s.tuning);
  if ((Object.keys(clean) as (keyof typeof clean)[]).some(key => clean[key] !== s.tuning[key])) return false;
  return true;
}
