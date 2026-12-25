import type { Vec3 } from '../vehicles';
import { assertStep, clamp } from '../race/random';
export interface HelicopterState {
  id: string;
  position: Vec3; velocity: Vec3; home: Vec3;
  heading: number; bankRad: number; rotorAngleRad: number; rotorSpeedRadS: number;
  phase: 'arriving' | 'tracking' | 'departing' | 'disabled';
  searchlight: boolean; lineOfSight: boolean;
  elapsedS: number; fuelL: number; nextVisibilityCheckS: number;
  /** Seconds since the crew last had a clear view of the player; the searchlight keeps sweeping for a moment. */
  lostS?: number;
}
export interface HelicopterEnvironment {
  playerPosition: Vec3; playerVelocity: Vec3; requested: boolean;
  /** Where the crew believes the player is; defaults to the player's position. */
  targetPosition?: Vec3;
  terrainHeightAt: (x: number, z: number) => number | undefined;
  lineOfSight?: (from: Vec3, to: Vec3) => boolean;
}
export const HELICOPTER_LIMITS = { speedMps: 92, accelerationMps2: 6, climbMps: 11, verticalAccelerationMps2: 4, clearanceM: 55, fuelCapacityL: 320, fuelRateLps: .03 } as const;
/** Faster than the car it follows it sits this many seconds behind it; slower, it flies up to this many ahead and lets the car come through. */
const TRAIL_S = 1.2, LEAD_MAX_S = 4;
/** How far away the crew can keep a car in view. */
const VIEW_M = 900;
/** The searchlight stays on this long after the view is lost, so a tree or a sign does not switch it off and on. */
export const SEARCHLIGHT_HOLD_S = 2;
/** Around a car that has stopped the aircraft circles at this radius instead of hanging still above it. */
const ORBIT_RADIUS_M = 48, ORBIT_RAD_S = .22;
const length = (v: Vec3) => Math.hypot(v.x, v.y, v.z);
const limit = (v: Vec3, maximum: number): Vec3 => { const factor = Math.min(1, maximum / Math.max(1e-9, length(v))); return { x: v.x * factor, y: v.y * factor, z: v.z * factor }; };
const angle = (value: number) => Math.atan2(Math.sin(value), Math.cos(value));
/** `flying`: it comes into the area already on its way, along the road. */
export function createHelicopter(id: string, position: Vec3, flying?: { heading: number; speedMps: number }): HelicopterState {
  if (!/^[a-zA-Z0-9_-]{1,80}$/.test(id) || !Object.values(position).every(Number.isFinite)) throw new Error('Invalid fictional aircraft spawn');
  return { id, position: { ...position }, velocity: { x: Math.sin(flying?.heading ?? 0) * (flying?.speedMps ?? 0), y: 0, z: Math.cos(flying?.heading ?? 0) * (flying?.speedMps ?? 0) }, home: { ...position }, heading: angle(flying?.heading ?? 0), bankRad: 0, rotorAngleRad: 0, rotorSpeedRadS: 36,
    phase: 'arriving', searchlight: false, lineOfSight: false, elapsedS: 0, fuelL: HELICOPTER_LIMITS.fuelCapacityL, nextVisibilityCheckS: 0 };
}
/** A bounded, continuous fictional aircraft controller. No teleport, catch-up speed or ground capture authority. */
export function stepHelicopter(state: HelicopterState, dt: number, environment: HelicopterEnvironment): void {
  assertStep(dt); if (dt === 0) return;
  state.elapsedS += dt;
  if (state.phase === 'disabled') { state.rotorSpeedRadS = Math.max(0, state.rotorSpeedRadS - dt * 2);state.searchlight = false;state.lineOfSight = false;state.rotorAngleRad = (state.rotorAngleRad + state.rotorSpeedRadS * dt) % (2 * Math.PI);return; }
  state.fuelL = Math.max(0, state.fuelL - dt * HELICOPTER_LIMITS.fuelRateLps);
  if (!environment.requested || state.fuelL < 30) state.phase = 'departing';
  const player = environment.playerPosition, believed = environment.targetPosition ?? player;
  const slow = clamp(1 - Math.hypot(environment.playerVelocity.x, environment.playerVelocity.z) / 8, 0, 1) * (state.phase === 'tracking' ? ORBIT_RADIUS_M : 0), orbit = state.elapsedS * ORBIT_RAD_S;
  const pace = Math.hypot(environment.playerVelocity.x, environment.playerVelocity.z), lead = clamp((pace - HELICOPTER_LIMITS.speedMps * .8) * .2, -TRAIL_S, LEAD_MAX_S);
  const target = state.phase === 'departing' ? state.home : { x: believed.x + environment.playerVelocity.x * lead + Math.sin(orbit) * slow, y: believed.y + HELICOPTER_LIMITS.clearanceM, z: believed.z + environment.playerVelocity.z * lead + Math.cos(orbit) * slow };
  const distanceToPlayer = Math.hypot(player.x - state.position.x, player.z - state.position.z);
  if (state.phase === 'arriving' && distanceToPlayer < 180) state.phase = 'tracking';
  let highestGround = environment.terrainHeightAt(state.position.x, state.position.z);
  let covered = highestGround !== undefined;
  // Look along the whole distance it needs to stop, with a second to respond and a fixed buffer, and fly no faster than
  // it can stop inside the terrain that is known: it eases off towards an edge instead of running into it.
  const previewSpeed = Math.hypot(state.velocity.x,state.velocity.z),towardX=target.x-state.position.x,towardZ=target.z-state.position.z,towardLength=Math.hypot(towardX,towardZ);
  const previewX=previewSpeed>.01?state.velocity.x/previewSpeed:towardX/Math.max(1e-9,towardLength),previewZ=previewSpeed>.01?state.velocity.z/previewSpeed:towardZ/Math.max(1e-9,towardLength);
  const stoppingDistance=previewSpeed*previewSpeed/(2*HELICOPTER_LIMITS.accelerationMps2)+previewSpeed+25;
  const previewDistance=Math.max(previewSpeed*4,stoppingDistance),previewSteps=Math.max(1,Math.ceil(previewDistance/40));
  let knownM = Infinity;
  for (let step = 1; step <= previewSteps; step++) {
    const distance=previewDistance*step/previewSteps;
    const height = environment.terrainHeightAt(state.position.x + previewX * distance, state.position.z + previewZ * distance);
    if (height === undefined) { knownM = previewDistance * (step - 1) / previewSteps; break; }
    highestGround = Math.max(highestGround ?? height, height);
  }
  if (knownM < 40) covered = false;
  const clearance = state.position.y - (highestGround ?? state.position.y);
  const targetHeight = highestGround === undefined ? state.position.y : Math.max(target.y, highestGround + HELICOPTER_LIMITS.clearanceM);
  const dx = target.x - state.position.x, dz = target.z - state.position.z;
  const horizontalTarget = limit({ x: dx * .23 + (state.phase !== 'departing' ? environment.playerVelocity.x : 0), y: 0, z: dz * .23 + (state.phase !== 'departing' ? environment.playerVelocity.z : 0) }, covered && clearance > 16 ? Math.min(HELICOPTER_LIMITS.speedMps, Math.sqrt(2 * HELICOPTER_LIMITS.accelerationMps2 * .7 * Math.max(0, knownM - 25))) : 0);
  const desiredVertical = state.fuelL > 0 ? clamp((targetHeight - state.position.y) * .45, -HELICOPTER_LIMITS.climbMps, HELICOPTER_LIMITS.climbMps) : -2;
  const acceleration = limit({ x: (horizontalTarget.x - state.velocity.x) * 1.5, y: 0, z: (horizontalTarget.z - state.velocity.z) * 1.5 }, HELICOPTER_LIMITS.accelerationMps2);
  const old = { ...state.position }, oldVelocity = { ...state.velocity };
  state.velocity.x += acceleration.x * dt;state.velocity.z += acceleration.z * dt;
  state.velocity.y += clamp(desiredVertical - state.velocity.y, -HELICOPTER_LIMITS.verticalAccelerationMps2 * dt, HELICOPTER_LIMITS.verticalAccelerationMps2 * dt);
  state.position.x += (oldVelocity.x + state.velocity.x) * .5 * dt;
  state.position.y += (oldVelocity.y + state.velocity.y) * .5 * dt;
  state.position.z += (oldVelocity.z + state.velocity.z) * .5 * dt;
  const ground = environment.terrainHeightAt(state.position.x, state.position.z);
  if (ground !== undefined && state.position.y < ground + 3) {
    // Resolve first surface contact along this tick's actual segment, never move farther than the integrated flight path.
    let low = 0, high = 1;
    for (let i = 0; i < 12; i++) { const t = (low + high) * .5,x = old.x + (state.position.x - old.x) * t,z = old.z + (state.position.z - old.z) * t,y = old.y + (state.position.y - old.y) * t;const surface = environment.terrainHeightAt(x,z);if (surface !== undefined && y < surface + 3) high = t;else low = t; }
    state.position = { x: old.x + (state.position.x - old.x) * low, y: old.y + (state.position.y - old.y) * low, z: old.z + (state.position.z - old.z) * low };
    state.velocity = { x: 0, y: 0, z: 0 };state.phase = 'disabled';state.searchlight = false;state.lineOfSight = false;
  }
  const horizontalSpeed = Math.hypot(state.velocity.x, state.velocity.z);
  if (horizontalSpeed > .2) {
    const desiredHeading = Math.atan2(state.velocity.x, state.velocity.z),turn = clamp(angle(desiredHeading - state.heading), -.65 * dt, .65 * dt);
    state.heading = angle(state.heading + turn);state.bankRad += (clamp(turn / Math.max(dt,1e-6) * -.35,-.32,.32) - state.bankRad) * Math.min(1,dt*3);
  } else state.bankRad *= Math.max(0,1-dt*3);
  state.rotorSpeedRadS = state.fuelL > 0 ? 36 : Math.max(0,state.rotorSpeedRadS-dt*2);
  state.rotorAngleRad = (state.rotorAngleRad + state.rotorSpeedRadS * dt) % (2 * Math.PI);
  if (state.elapsedS >= state.nextVisibilityCheckS) {
    state.nextVisibilityCheckS = state.elapsedS + .1;
    state.lineOfSight = state.phase !== 'disabled' && distanceToPlayer < VIEW_M && covered && !!environment.lineOfSight?.(state.position, player);
  }
  if (state.lineOfSight) state.lostS = 0; else if (state.lostS !== undefined) state.lostS = Math.min(1e6, state.lostS + dt);
  state.searchlight = state.phase === 'tracking' && (state.lineOfSight || (state.lostS ?? Infinity) < SEARCHLIGHT_HOLD_S);
}
