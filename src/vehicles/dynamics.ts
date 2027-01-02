import {archLoad,dryHeat,dryThrottle,leak,restCooling,scrubForce} from './crumple';
import {lateralReserve,launchTraction,brakeSplit,launchFactor} from "./handling";
import { collectFilm } from './road-film';
import { helpedDefinition } from './autodrive-help';
import { getVehicleDefinition } from './definitions';
import { redlineTorqueFactor, torqueRatioAtRpm } from './powertrain';
import { stepService } from './service';
import { stabilityYawTorque } from './stability';
import { limpFactors, OVERHEAT_DAMAGE_CAP } from './limp';
import { compoundGrip, sanitizeTuning } from './tuning';
import { stepWear, wearFade, WORN_ENGINE_FUEL } from './wear';
import { WHEEL_IDS, type VehicleEnvironment, type VehicleInput, type VehicleState, type VehicleTelemetry, type WheelForce } from './types';

export const VEHICLE_FIXED_DT = 1 / 120;
export const GRAVITY = 9.80665;
/** Bounded reverse gear: about 32 km/h and a gentle push, like a real car backing out. */
export const REVERSE_MAX_MPS = 9;
const REVERSE_MAX_ACCEL_MPS2 = 3.2;
/** What a hybrid's engine puts into its battery while the driver does not ask for full power. */
const HYBRID_CHARGE_W = 60000;
/** Joules that warm the engine and its coolant by one degree. */
const HEAT_CAPACITY_J = 140000;
const clamp = (x: number, min: number, max: number) => Math.max(min, Math.min(max, x));
const finite = (x: number | undefined, fallback: number) => typeof x === 'number' && Number.isFinite(x) ? x : fallback;
const moveTowards = (from: number, to: number, amount: number) => from + clamp(to - from, -amount, amount);
export const IDLE_INPUT: Readonly<VehicleInput> = Object.freeze({ throttle: 0, brake: 0, steer: 0 });

/**
 * Deterministic combined-slip bicycle force model, with four contact/suspension outputs.
 * Internal integration is for distant agents and closed-track fixtures. The near player
 * uses integrateMotion:false with measured Rapier motion; never set a chassis transform
 * from the internally integrated position during normal driving.
 */
export function stepVehicle(state: VehicleState, input: VehicleInput, environment: VehicleEnvironment = {}, dt = VEHICLE_FIXED_DT): VehicleTelemetry {
  return stepVehicleState(state, input, environment, dt, true);
}
/** Same fixed-step dynamics and state integration, without allocating contact telemetry nobody reads.
 * Used only by off-screen simulation and calibration; physical chassis still consume stepVehicle. */
export function advanceVehicle(state: VehicleState, input: VehicleInput, environment: VehicleEnvironment = {}, dt = VEHICLE_FIXED_DT): void {
  stepVehicleState(state, input, environment, dt, false);
}
function stepVehicleState(state: VehicleState, input: VehicleInput, environment: VehicleEnvironment, dt: number, telemetry: true): VehicleTelemetry;
function stepVehicleState(state: VehicleState, input: VehicleInput, environment: VehicleEnvironment, dt: number, telemetry: false): void;
function stepVehicleState(state: VehicleState, input: VehicleInput, environment: VehicleEnvironment, dt: number, telemetry: boolean): VehicleTelemetry | void {
  if (!Number.isFinite(dt) || dt <= 0 || dt > 1 / 30) throw new Error('Vehicle step must be positive and no larger than 1/30 second; runtime uses 1/120.');
  const own = getVehicleDefinition(state.definitionId), def = helpedDefinition(own, environment.autodriveHelp);
  if (environment.externalMotion) {
    const motion = environment.externalMotion;
    if (![motion.position.x, motion.position.y, motion.position.z, motion.heading, motion.speedMps, motion.lateralSpeedMps, motion.yawRate].every(Number.isFinite)) throw new Error('Nonfinite external vehicle motion');
    state.position = { ...motion.position }; state.heading = motion.heading;
    state.speedMps = motion.speedMps; state.lateralSpeedMps = motion.lateralSpeedMps; state.yawRate = motion.yawRate;
  }
  const tuning = sanitizeTuning(state.tuning);
  state.tuning = tuning;
  const speed = state.speedMps;
  const absSpeed = Math.abs(speed);
  const ambient = clamp(finite(environment.ambientTemperatureC, 18), -50, 55);
  const rho = clamp(finite(environment.airDensity, 1.225), 0.5, 1.5);
  const roadGrip = clamp(finite(environment.grip, 1), 0.08, 1.4);
  const grade = clamp(finite(environment.gradeRad, 0), -Math.PI / 3, Math.PI / 3);
  let throttle = clamp(finite(input.throttle, 0), 0, 1);
  let brake = clamp(finite(input.brake, 0), 0, 1);
  state.shiftCooldownS = Math.max(0, state.shiftCooldownS - dt);
  state.nitroCooldownS = Math.max(0, state.nitroCooldownS - dt);
  state.elapsedS += dt;
  const reverse = Boolean(input.reverse) && !state.destroyed;
  if (input.cruiseToggle) {
    state.cruiseActive = !state.cruiseActive && !state.destroyed && speed > 2 && brake === 0;
    state.cruiseIntegral = 0;
    if (state.cruiseActive) state.cruiseTargetMps = Math.max(2, speed);
  }
  if (brake > 0.02 || input.handbrake || reverse || state.destroyed || Math.abs(state.lateralSpeedMps) > 8) {
    state.cruiseActive = false; state.cruiseIntegral = 0;
  }
  if (state.cruiseActive) {
    const target = state.limiterEnabled ? Math.min(state.cruiseTargetMps, state.limiterTargetMps) : state.cruiseTargetMps;
    const error = target - speed;
    state.cruiseIntegral = clamp(state.cruiseIntegral + error * dt, -4, 4);
    const control = 0.16 * error + 0.08 * state.cruiseIntegral;
    throttle = Math.max(throttle, clamp(control, 0, 1));
    brake = Math.max(brake, clamp(-control * 0.5, 0, 0.6));
  }
  if (state.limiterEnabled) {
    state.limiterTargetMps = clamp(finite(state.limiterTargetMps, 120 / 3.6), 0, def.boostedEnvelopeMps);
    throttle *= clamp((state.limiterTargetMps - speed) / 2.0, 0, 1);
    // Bounded braking handles downhill overspeed; it never edits velocity directly.
    brake = Math.max(brake, clamp((speed - state.limiterTargetMps) * 0.12, 0, 0.7));
  }
  if (state.destroyed) { throttle = 0; brake = Math.max(brake, 0.3); state.nitroActive = false; }
  if (brake > 0.05) throttle = 0;
  const availableFuel = def.propulsion === 'electric' || state.fuelL > 0;
  const availableElectricity = def.propulsion !== 'electric' || state.batteryKwh > 0;
  if (!availableFuel || !availableElectricity) { throttle = 0; state.cruiseActive = false; }

  // Limp-on damage: slower, looser and pulling, but never stopped (see limp.ts and totalled.ts).
  leak(state,dt);
  if(state.collapse?.coolant===0)throttle=Math.min(throttle,dryThrottle(absSpeed));
  const limp = limpFactors(state.damage, state.temperatureC, state.wear);
  const steerFactor = state.assists.steering ? steeringAssistFactor(absSpeed) : 1;
  // A bent wheel shimmies with road speed; deterministic so replays and tests repeat exactly.
  const shimmy = limp.vibrationRad > 0 && absSpeed > 2 ? limp.vibrationRad * Math.sin(state.distanceM / Math.max(0.2, def.wheelRadiusM)) * Math.min(1, absSpeed / 15) : 0;
  // The rack stops at its lock: a bent wheel's pull and shimmy are felt inside it, never past it.
  const steerLock = def.maxSteerRad * steerFactor;
  const desiredSteer = clamp(clamp(finite(input.steer, 0), -1, 1) * steerLock + (absSpeed > 1 ? limp.pullRad + shimmy : 0), -steerLock, steerLock);
  state.steeringAngleRad = moveTowards(state.steeringAngleRad, desiredSteer, dt * (state.assists.steering ? 0.9 : 2.4) * limp.steerRate);
  const gearRatio = () => (def.gearRatios[state.gear - 1] ?? def.gearRatios[0] ?? 1) * def.finalDrive * tuning.finalDrive;
  const coupledRpm = () => absSpeed / def.wheelRadiusM * gearRatio() * 60 / (2 * Math.PI);
  const directDriveHybrid = def.propulsion === 'hybrid' && def.gearRatios.length === 1;
  const clutchLaunchRpm = throttle > 0 && absSpeed < 12 && def.propulsion !== 'electric' ? def.redlineRpm * 0.38 * throttle : 0;
  let rpm = Math.max(def.idleRpm, coupledRpm(), clutchLaunchRpm);
  const shift = (change: number) => {
    const next = clamp(state.gear + change, 1, def.gearRatios.length);
    if (next !== state.gear && state.shiftCooldownS === 0) { state.gear = next; state.shiftCooldownS = 0.12; }
  };
  if (reverse) state.gear = 1;
  else if (state.assists.automaticGearbox) {
    // Load-based schedule: full throttle holds a gear to near redline, a light throttle shifts up
    // early to cruise at low engine speed, and a floored pedal kicks down when the lower gear fits.
    const ratioAt = (gear: number) => def.gearRatios[gear - 1] ?? 1;
    const rpmIn = (gear: number) => absSpeed / def.wheelRadiusM * ratioAt(gear) * def.finalDrive * tuning.finalDrive * 60 / (2 * Math.PI);
    const upshiftRpm = def.redlineRpm * (throttle > 0.85 ? 0.92 : 0.36 + 0.6 * throttle);
    // The brake is not a request for a taller gear. Lifting off drops the upshift threshold to 36% of redline,
    // so a car braking out of a hard pull climbed three or four gears in the first half-second of the stop and
    // left the engine at the bottom of its range, then stepped all the way back down as the speed fell. On the
    // brakes the box holds its gear and follows the road speed down.
    if (brake < 0.05 && state.gear < def.gearRatios.length && rpm > upshiftRpm && rpmIn(state.gear + 1) > Math.max(def.idleRpm * 1.4, def.redlineRpm * 0.33)) shift(1);
    else if (state.gear > 1 && (rpm < def.redlineRpm * 0.3 || (throttle > 0.9 && rpmIn(state.gear - 1) < def.redlineRpm * 0.8))) shift(-1);
  } else {
    if (input.shiftUp) shift(1);
    if (input.shiftDown && state.gear > 1) {
      const lowerRatio = def.gearRatios[state.gear - 2] ?? 1;
      const wouldRpm = absSpeed / def.wheelRadiusM * lowerRatio * def.finalDrive * tuning.finalDrive * 60 / (2 * Math.PI);
      if (wouldRpm < def.redlineRpm * 1.02) shift(-1);
    }
  }
  rpm = Math.max(def.idleRpm, coupledRpm(), clutchLaunchRpm);
  state.engineRpm = rpm;
  state.turboSpool += (throttle - state.turboSpool) * (1 - Math.exp(-dt / (throttle > state.turboSpool ? 0.3 : 0.16)));
  // At the rev cut, or at the boosted top speed, the motor passes on no torque: a boost would burn nitro for nothing.
  const cutOff = redlineTorqueFactor(def, rpm) <= 0 || speed >= def.boostedEnvelopeMps * limp.topSpeed;
  const nitroPermitted = Boolean(input.nitro && !cutOff && !reverse && throttle > 0.1 && brake < 0.05 && (state.nitroActive ? state.nitro > 0 : state.nitro >= 10) && state.nitroCooldownS === 0 && !state.destroyed && state.temperatureC < 135);
  state.nitroActive = nitroPermitted;
  if (nitroPermitted) {
    state.nitro = Math.max(0, state.nitro - dt * 8);
    if (state.nitro <= 0) state.nitroCooldownS = 4;
  } else if (state.nitroCooldownS === 0) state.nitro = Math.min(100, state.nitro + dt * 4);
  const envelope = (nitroPermitted ? def.boostedEnvelopeMps : def.stockTopSpeedMps) * limp.topSpeed;
  const speedGovernor = clamp((envelope - speed) / 3, 0, 1);
  const boostFactor = nitroPermitted ? 1.7 : 1;
  const performanceFactor = input.performanceMode ? 1 : 0.9;
  // Heat and powertrain damage together; limp.power keeps at least LIMP_POWER_FLOOR of the engine.
  const damageFactor = limp.power;
  const batteryFactor = def.propulsion === 'electric' ? clamp(state.batteryKwh / Math.max(0.001, def.batteryCapacityKwh * 0.025), 0, 1) : 1;
  const hybridFactor = def.propulsion === 'hybrid' && state.batteryKwh <= 0 ? 0.76 : 1;
  const powerBudget = def.peakPowerW * tuning.power * performanceFactor * boostFactor * damageFactor * batteryFactor * hybridFactor;
  const driveEfficiency = def.propulsion === 'electric' ? 0.95 : 0.91;
  const torqueShape = torqueRatioAtRpm(def, rpm);
  const turboFactor = def.turbocharged ? 0.72 + 0.28 * state.turboSpool : 1;
  const engineTorque = def.peakTorqueNm * torqueShape * turboFactor * tuning.power * performanceFactor * boostFactor * damageFactor * hybridFactor;
  let availableDriveForce = Math.min(engineTorque * gearRatio() * driveEfficiency / def.wheelRadiusM, powerBudget * driveEfficiency / Math.max(1, absSpeed));
  if (directDriveHybrid && state.batteryKwh > 0) {
    // Direct-drive electric launch fills the low-speed engine torque gap; power still bounded.
    availableDriveForce = Math.min(Math.max(availableDriveForce, 16000 * tuning.power * clamp(1 - absSpeed / 50, 0, 1)), powerBudget * driveEfficiency / Math.max(1, absSpeed));
  }
  availableDriveForce *= redlineTorqueFactor(def, rpm);
  if (state.shiftCooldownS > 0) availableDriveForce *= 0.2;
  // Drive magnitude; reverse applies the sign after the traction limits below.
  const reverseGovernor = clamp((REVERSE_MAX_MPS + speed) / 2, 0, 1);
  let requestedDrive = reverse
    ? throttle * Math.min(availableDriveForce, def.massKg * REVERSE_MAX_ACCEL_MPS2) * reverseGovernor
    : throttle * availableDriveForce * speedGovernor;
  // What the powertrain (with any boost) asks for before the tyres limit it.
  if(def.id==="meridian-h"&&!reverse&&state.batteryKwh>0)requestedDrive=Math.min(requestedDrive*launchFactor(speed),throttle*powerBudget*driveEfficiency/Math.max(1,absSpeed));
  const powertrainDrive = requestedDrive;

  const airSpeed = speed - finite(environment.windForwardMps, 0);
  const dragArea = (1-clamp(state.draft??0,0,.17))*def.dragAreaM2 * (0.85 + 0.15 * tuning.aero) * (1 + state.damage.aero * 0.5);
  const drag = 0.5 * rho * dragArea * airSpeed * Math.abs(airSpeed);
  const downforce = 0.5 * rho * def.downforceAreaM2 * tuning.aero * airSpeed * airSpeed * (1 - 0.65 * state.damage.aero);
  const weight = def.massKg * GRAVITY * Math.cos(grade);
  const transfer = def.massKg * state.accelerationMps2 * def.cogHeightM / def.wheelbaseM;
  const frontNormal = clamp((weight + downforce) * def.frontWeightFraction - transfer, weight * 0.04, weight + downforce);
  const rearNormal = Math.max(0, weight + downforce - frontNormal);
  const lateralTransfer = clamp(def.massKg * state.lateralAccelerationMps2 * def.cogHeightM / def.trackM, -weight * 0.7, weight * 0.7);
  const springK = def.springRateNPerM * tuning.suspension;
  const normalAlignments = WHEEL_IDS.map(id => environment.wheelContacts?.[id]?.suspensionNormalDot ?? 1);
  const axialLoads = WHEEL_IDS.map((id, index) => {
    const front = id.startsWith('front'); const left = id.endsWith('Left');
    const estimate = Math.max(0, (front ? frontNormal : rearNormal) / 2 + (left ? 1 : -1) * lateralTransfer * 0.25);
    const contact = environment.wheelContacts?.[id];
    const alignment = normalAlignments[index]!;
    const grounded = (contact?.grounded ?? (environment.grounded !== false)) && Number.isFinite(alignment) && alignment > 0.2;
    const compression = contact ? clamp(contact.compressionM, 0, def.suspensionTravelM) : clamp(estimate / springK, 0, def.suspensionTravelM);
    const load = grounded ? (contact ? clamp(compression * springK + contact.compressionVelocityMps * def.dampingNsPerM, 0, weight * (def.wheelLoadLimit ?? 1.5)) : estimate) : 0;
    const wheel = state.wheels[id]; wheel.grounded = grounded; wheel.compressionM = compression;
    // Drawn against the car's own springs: stiffer ones sit less compressed at the same ride height.
    if (def !== own) wheel.compressionM += own.massKg * GRAVITY * (front ? own.frontWeightFraction : 1 - own.frontWeightFraction) / 2 * (1 / own.springRateNPerM - 1 / def.springRateNPerM);
    return load;
  });
  // Anti-roll potential transfers equal/opposite axial suspension forces. The
  // contact-normal projection follows this transfer and can differ per wheel.
  for (const [leftIndex, rightIndex] of [[0, 1], [2, 3]]) {
    const leftWheel = state.wheels[WHEEL_IDS[leftIndex]!], rightWheel = state.wheels[WHEEL_IDS[rightIndex]!];
    if (leftWheel.grounded && rightWheel.grounded) {
      const transferN = (leftWheel.compressionM - rightWheel.compressionM) * springK * 0.22;
      const bounded = clamp(transferN, -(axialLoads[leftIndex] ?? 0), axialLoads[rightIndex] ?? 0);
      axialLoads[leftIndex] = (axialLoads[leftIndex] ?? 0) + bounded;
      axialLoads[rightIndex] = (axialLoads[rightIndex] ?? 0) - bounded;
    }
  }
  // For P = mount - L*up, support N*normal at P does work
  // -N*(normal·up)*compressionRate. N = axialForce/(normal·up) therefore
  // preserves spring/damper work, including chassis rotation and moving ground.
  // Unsupported/invalid alignments have zero axial force; never divide by them.
  const normalLoads = axialLoads.map((load, index) => load > 0 ? load / Math.min(1, normalAlignments[index]!) : 0);
  for (let index = 0; index < WHEEL_IDS.length; index++) state.wheels[WHEEL_IDS[index]!].normalLoadN = normalLoads[index] ?? 0;
  // Keep vertical support independent of friction. Split the axle force by
  // available traction so a split surface gives Rapier a real yaw moment.
  const capacity = axialLoads; // Support loads have already been copied to normalLoads.
  for (let i = 0; i < WHEEL_IDS.length; i++) {
    const grip = environment.wheelContacts?.[WHEEL_IDS[i]!]?.gripScale;
    capacity[i] = normalLoads[i]! * (grip === 1 || grip === undefined ? 1 : clamp(finite(grip, 1), .1, 1));
    if(state.damage.flats?.[WHEEL_IDS[i]]!==undefined)capacity[i]*=1-.58*state.damage.wheels[WHEEL_IDS[i]];
  }
  const frontLoad = (capacity[0] ?? 0) + (capacity[1] ?? 0);
  const rearLoad = (capacity[2] ?? 0) + (capacity[3] ?? 0);
  const totalLoad = frontLoad + rearLoad;
  const tyreWear = (state.wheels.frontLeft.wear + state.wheels.frontRight.wear + state.wheels.rearLeft.wear + state.wheels.rearRight.wear) / 4;
  const brakeBoost=def.id==="kestrel-918"?1+.21*brake:1;
  const tyreGrip = def.tyreGrip * roadGrip * compoundGrip(tuning.tyreCompound, roadGrip) * (1 - tyreWear * 0.3) * limp.grip;
  const a = def.wheelbaseM * (1 - def.frontWeightFraction);
  const b = def.wheelbaseM * def.frontWeightFraction;
  const direction = speed < 0 ? -1 : 1;
  const safeSpeed = Math.max(3, absSpeed);
  const crushed=state.collapse;
  const pinchLeft=crushed?archLoad(crushed,true):0;
  const pinchRight=crushed?archLoad(crushed,false):0;
  const toe=(pinchRight-pinchLeft)*.02;
  const frontSlip = (state.steeringAngleRad+toe) * direction - Math.atan2(state.lateralSpeedMps + a * state.yawRate, safeSpeed);
  const rearSlip = -Math.atan2(state.lateralSpeedMps - b * state.yawRate, safeSpeed);
  const stiffness = def.corneringStiffnessNPerRad * limp.cornering;
  const frontStiffness = stiffness * 2 * frontLoad / Math.max(1, totalLoad);
  const rearStiffness = stiffness * 2 * rearLoad / Math.max(1, totalLoad);
  const lowSpeedFactor = clamp(absSpeed / 4, 0, 1);
  // Each tyre grips a little less per newton as its load rises, so weight shifting onto the
  // outside wheel in a corner lowers the axle's total grip (tyre load sensitivity).
  const axleGrip = (leftIndex: number, rightIndex: number) => {
    const left = capacity[leftIndex] ?? 0, right = capacity[rightIndex] ?? 0;
    return tyreGrip * axleLoadSensitiveGrip(left, right);
  };
  const frontMax = axleGrip(0, 1);
  const rearMax = axleGrip(2, 3) * (input.handbrake ? 0.5 : 1);
  const launch=def.id==='meridian-h'&&!reverse&&brake<.01&&throttle>.01&&state.assists.traction
    ?launchTraction(speed,roadGrip,state.steeringAngleRad,state.batteryKwh/def.batteryCapacityKwh):1;
  const frontAxis=frontMax*brakeBoost,rearAxis=rearMax*brakeBoost*launch;
  const drivenLoad = def.drivetrain === 'awd' ? totalLoad : rearLoad;
  const driveGrip = tyreGrip * drivenLoad*launch;
  const wheelSpin = requestedDrive > driveGrip * 1.03;
  if (state.assists.traction) {
    // Reserve the lateral demand on each supported axle before requesting drive.
    const frontLateralDemand = tyreLateralForce(frontStiffness, frontSlip, frontMax, FRONT_SLIDING_GRIP_RATIO) * lowSpeedFactor;
    const rearLateralDemand = tyreLateralForce(rearStiffness, rearSlip, rearMax) * lowSpeedFactor;
    const frontDriveBudget = Math.sqrt(Math.max(0, frontMax ** 2 - frontLateralDemand ** 2));
    const rearDriveBudget = launch*Math.sqrt(Math.max(0, rearMax ** 2 - rearLateralDemand ** 2));
    const combinedDriveBudget = def.drivetrain === 'awd' ? Math.min(
      frontLoad > 0 ? frontDriveBudget * totalLoad / frontLoad : Infinity,
      rearLoad > 0 ? rearDriveBudget * totalLoad / rearLoad : Infinity,
    ) : rearDriveBudget;
    requestedDrive = Math.min(requestedDrive, driveGrip, combinedDriveBudget);
  } else if (wheelSpin) requestedDrive = Math.min(requestedDrive, driveGrip * 0.78);
  if (reverse) requestedDrive = -requestedDrive;
  const brakeFade = clamp(1 - Math.max(0, state.brakeTemperatureC - 700) / 900, 0.4, 1);
  const footBrake = brakeBoost * brake * def.maxBrakeForceN * brakeFade * limp.brakes, handBrake = input.handbrake ? def.maxBrakeForceN * 0.3 : 0;
  const demandedBrake = footBrake + handBrake;
  // The balance divides the foot brake; the handbrake works the rear wheels only.
  const distribution=def.id==="kestrel-918"&&state.assists.abs?brakeSplit(.96*frontMax,.9*rearMax,tuning.brakeBias):tuning.brakeBias;
  const frontBrakeShare = demandedBrake > 0 ? footBrake * distribution / demandedBrake : tuning.brakeBias;
  const brakeLock = demandedBrake > brakeBoost*tyreGrip * totalLoad && !state.assists.abs;
  const brakingForce = Math.min(demandedBrake, brakeBoost*tyreGrip * totalLoad * (brakeLock ? 0.72 : 1));
  const rolling = 0.012 * (normalLoads[0]! + normalLoads[1]! + normalLoads[2]! + normalLoads[3]!) * Math.tanh(speed / 0.4) * (1 + state.damage.suspension);
  // Static brake hold and stop crossing are resolved as forces, including grades.
  const brakeSigned = clamp(requestedDrive - drag - rolling - def.massKg * GRAVITY * Math.sin(grade) + def.massKg * speed / dt, -brakingForce, brakingForce);
  const engineBraking = def.propulsion !== 'electric' && throttle < 0.02 && absSpeed > 1 ? Math.min(1600, 0.02 * def.peakPowerW / Math.max(8, absSpeed)) * Math.sign(speed) : 0;
  const frontShare = totalLoad > 0 ? frontLoad / totalLoad : 0;
  const rearShare = totalLoad > 0 ? rearLoad / totalLoad : 0;
  const frontDrive = def.drivetrain === 'awd' ? requestedDrive * frontShare : 0;
  const rearDrive = def.drivetrain === 'awd' ? requestedDrive * rearShare : requestedDrive;
  // The contact limit applies to the complete longitudinal resultant. Adding
  // passive rolling resistance after this limit creates extra grip in braking
  // and reverse-motion cases, and leaves the lateral budget inconsistent.
  const requestedAxleFx = {
    front: frontDrive - brakeSigned * frontBrakeShare - rolling * frontShare,
    rear: rearDrive - brakeSigned * (1 - frontBrakeShare) - engineBraking - rolling * rearShare,
  };
  // With ABS, leave grip for lateral control as the rear unloads under braking.
  // The handbrake still allows intentional rear slip.
  const assistedStop = state.assists.abs && !input.handbrake && brake > .05;
  const frontLimit = assistedStop ? .96 * frontAxis : frontAxis;
  const rearLimit = assistedStop ? .90 * rearAxis : rearAxis;
  const axleFx = {
    front: clamp(requestedAxleFx.front, -frontLimit, frontLimit),
    rear: clamp(requestedAxleFx.rear, -rearLimit, rearLimit),
  };
  // Clip the constituent forces by the same ratio as their resultant so energy,
  // regeneration and brake heating cannot use work that the tyre did not supply.
  const frontDelivery = requestedAxleFx.front !== 0 ? axleFx.front / requestedAxleFx.front : 1;
  const rearDelivery = requestedAxleFx.rear !== 0 ? axleFx.rear / requestedAxleFx.rear : 1;
  const deliveredDrive = frontDrive * frontDelivery + rearDrive * rearDelivery;
  const deliveredBrakeSigned = brakeSigned * (frontBrakeShare * frontDelivery + (1 - frontBrakeShare) * rearDelivery);
  const deliveredRolling = rolling * (frontShare * frontDelivery + rearShare * rearDelivery);
  // Scrub dissipates work at the tyre. Keep it outside drivetrain delivery and inside the grip budget.
  if(pinchLeft||pinchRight){
    const pinch=frontLoad>0?(pinchLeft*capacity[0]!+pinchRight*capacity[1]!)/frontLoad:0;
    axleFx.front=clamp(axleFx.front+scrubForce(pinch,speed,frontMax),-frontLimit,frontLimit);
  }
  // A locked wheel is sliding, and a sliding tyre keeps only a fraction of its side force. The lock above already
  // costs longitudinal grip; without a matching loss sideways it gave grip back, and a car braking on the floor
  // with ABS off turned tighter than the same car with ABS (1.40 g against 0.95 g at 60 km/h, 81 degrees of
  // heading against 39). Locked, all four wheels should plough straight on.
  const lockedGrip = brakeLock ? .15 : 1;
  const frontLateralBudget = lockedGrip*(brakeBoost!==1?lateralReserve(frontMax,frontAxis,axleFx.front):Math.sqrt(Math.max(0, frontMax ** 2 - Math.min(frontMax, Math.abs(axleFx.front)) ** 2)));
  const rearLateralBudget = lockedGrip*(brakeBoost!==1||launch!==1?lateralReserve(rearMax,rearAxis,axleFx.rear):Math.sqrt(Math.max(0, rearMax ** 2 - Math.min(rearMax, Math.abs(axleFx.rear)) ** 2)));
  // Tyres that hardly roll still resist sliding sideways, whatever the pedals: without this a car stopped
  // across a hill slid down it as on ice. Only the steering's share fades out as the front wheels stop rolling.
  const hold = 1 - lowSpeedFactor;
  // Past the peak slip angle a tyre slides and carries less side force, so a car pushed beyond
  // the limit breaks away instead of holding the limit forever (tyreLateralForce below).
  const frontRolling = tyreLateralForce(frontStiffness, frontSlip, frontLateralBudget, FRONT_SLIDING_GRIP_RATIO);
  const frontStatic = clamp(frontStiffness * (frontSlip - state.steeringAngleRad * direction), -frontLateralBudget, frontLateralBudget);
  const frontLat = frontRolling * lowSpeedFactor + frontStatic * hold;
  const rearLat = tyreLateralForce(rearStiffness, rearSlip, rearLateralBudget) * (lowSpeedFactor + hold);
  const lateralForce = frontLat + rearLat;
  const idealYawRate = speed / def.wheelbaseM * Math.tan(state.steeringAngleRad);
  const yawInertia = def.massKg * (def.lengthM ** 2 + def.widthM ** 2) / 12;
  const stabilityTorque = state.assists.stability ? stabilityYawTorque({ speedMps: speed, lateralSpeedMps: state.lateralSpeedMps, yawRate: state.yawRate,
    steeringAngleRad: state.steeringAngleRad, wheelbaseM: def.wheelbaseM, trackM: def.trackM, yawInertia, rearAxleM: b, tyreGrip, totalLoadN: totalLoad }) : 0;
  const yawTorque = frontLat * a - rearLat * b + stabilityTorque;
  const longitudinalForce = axleFx.front + axleFx.rear - drag - def.massKg * GRAVITY * Math.sin(grade);
  const ax = longitudinalForce / def.massKg;
  const ay = lateralForce / def.massKg;
  state.accelerationMps2 = ax; state.lateralAccelerationMps2 = ay;

  if (environment.integrateMotion !== false) {
    const oldSpeed = state.speedMps;
    state.speedMps += (ax + state.lateralSpeedMps * state.yawRate) * dt;
    if (brake > 0 && Math.abs(oldSpeed) < 0.25 && Math.abs(Math.sin(grade)) < 0.01 && throttle === 0) state.speedMps = 0;
    if (oldSpeed > 0 && state.speedMps < 0 && brake > 0 && Math.abs(Math.sin(grade)) < 0.01) state.speedMps = 0;
    if (absSpeed < 4) {
      state.yawRate += (idealYawRate - state.yawRate) * (1 - Math.exp(-dt * 9));
      state.lateralSpeedMps *= Math.exp(-dt * 8);
    } else {
      state.yawRate += yawTorque / yawInertia * dt;
      state.lateralSpeedMps += (ay - speed * state.yawRate) * dt;
    }
    state.heading += state.yawRate * dt;
    const sin = Math.sin(state.heading); const cos = Math.cos(state.heading);
    // speedMps is measured along the vehicle/road, not its horizontal map
    // projection. Using the full speed in X/Z as well as its uphill component
    // in Y creates extra distance and gradually buries far simulated vehicles.
    const horizontalSpeed = state.speedMps * Math.cos(grade);
    state.position.x += (sin * horizontalSpeed + cos * state.lateralSpeedMps) * dt;
    state.position.z += (cos * horizontalSpeed - sin * state.lateralSpeedMps) * dt;
    state.position.y += state.speedMps * Math.sin(grade) * dt;
  }
  const distance = Math.hypot(speed, state.lateralSpeedMps) * dt;
  state.distanceM += distance; state.peakSpeedMps = Math.max(state.peakSpeedMps, absSpeed);
  const wheelForces: WheelForce[] | undefined = telemetry ? [] : undefined;
  for (let index = 0; index < WHEEL_IDS.length; index++) {
    const id = WHEEL_IDS[index]!;
    const front = id.startsWith('front'); const left = id.endsWith('Left'); const w = state.wheels[id];
    const driven = def.drivetrain === 'awd' || !front;
    w.slipRatio = driven && wheelSpin ? (state.assists.traction ? 0.08 : 0.35) : brakeLock ? -0.95 : 0;
    w.slipAngleRad = front ? frontSlip : rearSlip;
    w.angularSpeedRad = speed / (def.wheelRadiusM*(state.damage.flats?.[id]!==undefined?1-.18*state.damage.wheels[id]:1)) * (1 + w.slipRatio);
    if(front&&crushed){
      const pinch=left?pinchLeft:pinchRight;
      w.angularSpeedRad*=1-.88*pinch;
      w.slipRatio=(1+w.slipRatio)*(1-.88*pinch)-1;
    }
    w.angleRad = (w.angleRad + w.angularSpeedRad * dt) % (Math.PI * 2);
    const tyreWork = Math.abs(w.slipAngleRad) * absSpeed * 0.8 + Math.abs(w.slipRatio) * absSpeed * 0.3;
    w.temperatureC += (tyreWork - (w.temperatureC - ambient) * 0.06) * dt;
    if (wheelForces) {
      const axleLoad = front ? frontLoad : rearLoad;
      const forceShare = axleLoad > 0 ? (capacity[index] ?? 0) / axleLoad : 0;
      wheelForces.push({ id, grounded: w.grounded,
        positionLocalM: { x: (left ? -1 : 1) * def.trackM / 2, y: -def.cogHeightM, z: front ? a : -b },
        forceLocalN: {
          x: (front ? frontLat : rearLat) * forceShare,
          y: normalLoads[index] ?? 0,
          z: (front ? axleFx.front : axleFx.rear) * forceShare,
        },
      });
    }
  }
  // Energy is drawn from actual tractive work plus bounded idle/accessory and launch losses.
  const shaftPower = Math.min(powerBudget, Math.max(0, deliveredDrive * speed / driveEfficiency) + throttle * Math.min(18000, powerBudget * 0.02));
  const brakingWorkW = Math.max(0, deliveredBrakeSigned * speed);
  let regenPower = 0;
  if (def.batteryCapacityKwh > 0 && brakingWorkW > 0 && absSpeed > 1 && state.batteryKwh < def.batteryCapacityKwh && !state.destroyed) {
    regenPower = Math.min(brakingWorkW * 0.58, def.propulsion === 'electric' ? 250000 : 120000);
  }
  const hybridShare = def.propulsion === 'hybrid' && state.batteryKwh > 0 ? 0.23 : 0;
  // Below full demand a hybrid's engine also charges its battery, so a hard stretch empties it only for a while.
  const chargePower = def.propulsion === 'hybrid' && throttle * speedGovernor < 0.75 && !reverse && absSpeed > 5 && state.fuelL > 0 && !state.destroyed && state.batteryKwh < def.batteryCapacityKwh ? HYBRID_CHARGE_W : 0;
  const electricPower = def.propulsion === 'electric' ? shaftPower / 0.93 + 800 : shaftPower * hybridShare / 0.9;
  const electricDraw = Math.min(state.batteryKwh, electricPower * dt / 3600000);
  const recovered = Math.min(def.batteryCapacityKwh - state.batteryKwh + electricDraw, (regenPower + chargePower * 0.9) * dt / 3600000);
  state.batteryKwh = clamp(state.batteryKwh - electricDraw + recovered, 0, def.batteryCapacityKwh);
  state.energyUsedKwh += electricDraw; state.energyRegeneratedKwh += regenPower > 0 ? recovered * regenPower / (regenPower + chargePower * 0.9) : 0;
  let fuelDraw = 0;
  if (def.fuelCapacityL > 0 && !state.destroyed && state.fuelL > 0) {
    // Engine friction and pumping (a Willans line): a large engine burns fuel just to turn over,
    // so light-load highway cruising costs more than the tractive work alone. Game calibration
    // giving about 13 L/100 km at 100 km/h for the largest cars; see docs/KNOWN-ISSUES.md.
    const frictionPower = def.propulsion === 'electric' ? 0 : def.peakPowerW * ENGINE_FRICTION_FRACTION * (rpm / def.redlineRpm) ** 1.5;
    const fuelPower = (shaftPower * (1 - hybridShare) + chargePower) / 0.32 + frictionPower / 0.38;
    fuelDraw = Math.min(state.fuelL, (fuelPower / 34000000 + 0.00035) * (1 + WORN_ENGINE_FUEL * wearFade(state.wear?.engine)) * dt);
    state.fuelL -= fuelDraw; state.fuelUsedL += fuelDraw;
  }
  const heatPower = shaftPower * (def.propulsion === 'electric' ? 0.08 : 0.22) + (nitroPermitted ? 65000 : 0) + dryHeat(state.collapse?.coolant ?? 1, throttle, state.temperatureC) * HEAT_CAPACITY_J;
  const cooling = (state.collapse?.coolant??1)*(state.temperatureC - ambient) * (500 + absSpeed * 35) * (1 - 0.8 * state.damage.cooling) + restCooling(state.temperatureC, throttle);
  state.temperatureC = Math.max(ambient, state.temperatureC + (heatPower - cooling) / HEAT_CAPACITY_J * dt);
  state.brakeTemperatureC = Math.max(ambient, state.brakeTemperatureC + ((brakingWorkW - regenPower) * 0.85 - (state.brakeTemperatureC - ambient) * (90 + absSpeed * 8)) / 40000 * dt);
  // Running very hot wears the engine, but only up to OVERHEAT_DAMAGE_CAP: overheating is limp
  // mode (less power, see limp.ts), never a write-off. Only totalled.ts decides that.
  if (state.temperatureC > 145 && state.damage.powertrain < OVERHEAT_DAMAGE_CAP) {
    const added = Math.min(OVERHEAT_DAMAGE_CAP - state.damage.powertrain, dt * 0.003);
    state.damage.powertrain += added;
    if (state.damage.loss !== undefined) state.damage.loss = Math.max(state.damage.loss, Math.min(.99, state.damage.loss + .2 * added));
  }
  let springTravelM = 0;
  if (environment.wheelContacts) for (const id of WHEEL_IDS) springTravelM += Math.abs(finite(environment.wheelContacts[id]?.compressionVelocityMps, 0)) / 4 * dt;
  stepWear(state, { distanceM: distance, speedMps: absSpeed, load: shaftPower / def.peakPowerW, revs: rpm / def.redlineRpm, nitro: nitroPermitted,
    frontUse: Math.sqrt(axleFx.front * axleFx.front + frontLat * frontLat) / Math.max(1, frontMax), rearUse: Math.sqrt(axleFx.rear * axleFx.rear + rearLat * rearLat) / Math.max(1, rearMax),
    brakeJPerKg: (brakingWorkW - regenPower) * dt / def.massKg, springTravelM, rough: Boolean(environment.rough) });
  collectFilm(state, environment, distance, dt);
  stepService(state, environment, dt);
  if (!wheelForces) return;
  return { longitudinalForceN: longitudinalForce, lateralForceN: lateralForce, yawTorqueNm: yawTorque,
    driveForceN: deliveredDrive, brakeForceN: Math.abs(deliveredBrakeSigned), dragForceN: drag, downforceN: downforce,
    rollingForceN: deliveredRolling, powerW: shaftPower, regenPowerW: regenPower, throttle, brake, tyreGrip, wheelForces,
    driveGripLimited: powertrainDrive > 50 && Math.abs(deliveredDrive) < powertrainDrive * 0.85 };
}

/**
 * Side force that a sliding rear tyre keeps, as a share of its peak. Game tuning, not a measured
 * tyre: 0.95 lets a car pushed past the limit step out (the held-key slide asked for on 17 Dec
 * 2026) while a keyboard countersteer can still catch a 25 degree slide at 130 km/h. Lower values
 * (0.8 to 0.9) made those slides uncatchable with the speed-sensitive steering rack.
 */
export const SLIDING_GRIP_RATIO = 0.95;
/**
 * Front tyres hold their peak once sliding. With falloff on the front too, full lock at speed
 * washes the nose wide (understeer) and the car never steps out; see docs/STEERING-FEEL.md.
 */
export const FRONT_SLIDING_GRIP_RATIO = 1;
/** Normalised slip (1 = where a straight-line tyre would reach the limit) below which the tyre is linear, as before. */
const LINEAR_SLIP_RATIO = 0.8;
/** Normalised slip where side force peaks: about 6 to 7 degrees of slip for the roster. */
export const PEAK_SLIP_RATIO = 1.2;
/** How quickly side force falls from the peak to the sliding value, in the same normalised slip. */
const SLIDE_FALLOFF_WIDTH = 1.5;
/** Grip lost per unit of extra load: a wheel carrying twice its axle's mean load grips 10% less per newton. */
export const TYRE_LOAD_SENSITIVITY = 0.1;

/**
 * Lateral tyre force with a peak and a slide (G06.01). Below 80% of the grip budget the tyre is
 * linear in slip, exactly as before, so normal driving feels the same. It then rounds over to the
 * full budget at about 6 to 7 degrees of slip and, past that peak, falls towards slidingRatio of
 * the budget as the tyre slides, so a car pushed beyond the limit breaks away instead of holding
 * the limit. Odd in slip; zero budget gives zero force.
 */
export function tyreLateralForce(stiffnessNPerRad: number, slipRad: number, budgetN: number, slidingRatio = SLIDING_GRIP_RATIO): number {
  if (!(budgetN > 0) || !(stiffnessNPerRad > 0) || !Number.isFinite(slipRad)) return 0;
  const x = Math.abs(stiffnessNPerRad * slipRad) / budgetN;
  const shape = x <= LINEAR_SLIP_RATIO ? x
    : x <= PEAK_SLIP_RATIO ? 1 - (PEAK_SLIP_RATIO - x) ** 2 / (2 * (PEAK_SLIP_RATIO - LINEAR_SLIP_RATIO))
    : slidingRatio + (1 - slidingRatio) * Math.exp(-(((x - PEAK_SLIP_RATIO) / SLIDE_FALLOFF_WIDTH) ** 2));
  return Math.sign(slipRad) * budgetN * shape;
}

/**
 * Grip-carrying load of one axle after load sensitivity, in newtons per unit friction coefficient.
 * An evenly loaded axle carries its full load; moving load from one wheel to the other costs grip,
 * because the heavier wheel's friction coefficient falls more than the lighter wheel's rises.
 */
export function axleLoadSensitiveGrip(leftLoadN: number, rightLoadN: number): number {
  const left = Math.max(0, leftLoadN), right = Math.max(0, rightLoadN);
  const mean = (left + right) / 2;
  if (!(mean > 0)) return 0;
  const wheel = (load: number) => load * clamp(1 - TYRE_LOAD_SENSITIVITY * (load / mean - 1), 0.8, 1.15);
  return wheel(left) + wheel(right);
}

/** Friction power at redline as a share of peak power (combustion engines). */
export const ENGINE_FRICTION_FRACTION = 0.1;

/** Speed-sensitive steering with the assist on: full lock when parking, a small fraction at highway speed. */
export function steeringAssistFactor(speedMps: number): number {
  return 1 / (1 + (Math.abs(speedMps) / 19) ** 1.5);
}
