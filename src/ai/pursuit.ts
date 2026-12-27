import type { OffenceKind, PlayerTelemetry, PursuitDifficulty, PursuitState, WantedState } from '../race/types';
import { clamp } from '../race/random';
import { LEVEL_HEAT, LEVEL_UNITS, responseLevel } from './police-tactics';
/**
 * Wanted level, per difficulty:
 * - offenceThreshold: offences on record before police respond with one unit.
 * - offencesPerUnit: further offences for each extra unit.
 * - speedingFactor: speeding is this multiple of the posted limit, held for SPEEDING_GRACE_S.
 * - repeatS: a continuing offence (speeding, failing to stop) counts again after this; wrong way after 20 s.
 * - fadeS: clean driving, unseen by police, that forgives one offence.
 * - escapeS: out of police sight during a chase for this long and they lose you.
 */
export const PURSUIT_PRESETS = {
  relaxed: { label: 'Touring', description: 'More forgiving fictional escalation and longer capture warning.', incidentGain: .7, cooling: .24, captureS: 14,
    offenceThreshold: 4, offencesPerUnit: 3, speedingFactor: 1.6, repeatS: 60, fadeS: 25, escapeS: 20 },
  balanced: { label: 'Rival', description: 'Balanced fictional pursuit pressure and clear escalation warnings.', incidentGain: 1, cooling: .16, captureS: 10,
    offenceThreshold: 3, offencesPerUnit: 2, speedingFactor: 1.5, repeatS: 45, fadeS: 35, escapeS: 25 },
  relentless: { label: 'Endurance', description: 'Higher fictional incident pressure with the same vehicle physics.', incidentGain: 1.35, cooling: .1, captureS: 8,
    offenceThreshold: 2, offencesPerUnit: 2, speedingFactor: 1.4, repeatS: 30, fadeS: 50, escapeS: 35 },
} as const;
/** Seconds an ongoing offence must last before it counts, so a moment over the line is not one. */
export const SPEEDING_GRACE_S = 3, WRONG_WAY_GRACE_S = 3, EVADING_GRACE_S = 8, COLLISION_COOLDOWN_S = 3;
/** Wrong-way driving counts again sooner than other continuing offences. */
const FAST_REPEAT_S = 20;
/** A chase whose units never once see the player ends after this long. */
const UNFOUND_ESCAPE_S = 120;
/** Pressure per second while a unit watches the player race past: about two and a half seconds in view starts a chase on Balanced. */
const PATROL_NOTICE_HEAT = 10;
/** After getting away the player has this long before a passing patrol can start a new chase on sight. */
const ESCAPE_GRACE_S = 12;
/** Heat at which the helicopter joins: response level 3. */
const HELICOPTER_HEAT = 55;
/** Speeding at twice the posted limit counts as two offences, at three times as three: a car at 350 km/h is not one that nudged past the limit. */
export function speedingOffences(speedMps: number, limitMps: number): number { return clamp(Math.floor(Math.abs(speedMps) / Math.max(1, limitMps)), 1, 3); }
/** Smallest hit (as a share of 25 m/s change in speed) that counts as a collision offence. */
const COLLISION_MIN_SEVERITY = .08;
export const OFFENCE_LABELS: Record<OffenceKind, string> = {
  ramming: 'Ramming a vehicle', 'hit-run': 'Hit and run', 'cut-off': 'Cutting off a driver',
  'dangerous-pass': 'Dangerous passing', 'closed-lane': 'Driving in a closed lane', tailgating: 'Tailgating',
  speeding: 'Speeding', 'wrong-way': 'Driving the wrong way', collision: 'Dangerous driving', 'ramming-police': 'Ramming a police car', evading: 'Failing to stop for police',
};
export function createWanted(): WantedState {
  return { offences: 0, total: 0, serial: 0, lastEvent: null, speedingS: 0, wrongWayS: 0, evadingS: 0, collisionCooldownS: 0, fadeS: 0, unseenS: 0, spotted: false };
}
export function createPursuit(difficulty: PursuitDifficulty): PursuitState {
  return { difficulty, heat: 0, stage: 'calm', quietS: 0, captureS: 0, requestedGroundUnits: 0, helicopterRequested: false, lastIncidentS: 0, incidents: 0, wanted: createWanted() };
}
/** Ground units the offences on record call for: none below the threshold, one at it, one more per offencesPerUnit, up to the most there are at the last response level. */
export function wantedUnits(difficulty: PursuitDifficulty, offences: number): number {
  const tuning = PURSUIT_PRESETS[difficulty];
  if (offences < tuning.offenceThreshold) return 0;
  return Math.min(LEVEL_UNITS[difficulty][5]!, 1 + Math.floor((offences - tuning.offenceThreshold) / tuning.offencesPerUnit));
}
/** Pursuit pressure a wanted level holds the heat at: 25 (a chase) for one unit, 15 more per extra unit. */
export function wantedHeat(units: number): number { return units > 0 ? Math.min(100, 25 + 15 * (units - 1)) : 0; }
/** One line for the HUD toast about the latest offence or escape, or null. */
export function wantedMessage(state: PursuitState): string | null {
  const wanted = state.wanted; if (!wanted?.lastEvent) return null;
  if (wanted.lastEvent === 'withdrew') return 'A police unit gave up.';
  if (wanted.lastEvent === 'escaped') return 'You lost the police. Your record is mostly cleared.';
  if (wanted.lastEvent === 'chase') return state.requestedGroundUnits > 1 ? `The police are after you: ${state.requestedGroundUnits} units.` : 'The police are after you.';
  if (wanted.lastEvent === 'cleared') return 'Offence record cleared.';
  const threshold = PURSUIT_PRESETS[state.difficulty].offenceThreshold, units = wantedUnits(state.difficulty, wanted.offences);
  const label = OFFENCE_LABELS[wanted.lastEvent];
  if (units === 0) return `${label}: offence ${wanted.offences} of ${threshold} before police respond.`;
  return `${label}: ${wanted.offences} offences, ${units} police unit${units === 1 ? '' : 's'} after you.`;
}
/** HUD line: the response level during a chase and the stage otherwise, then offences towards the threshold, or how many units are after the player. */
export function pursuitStatusLabel(state: PursuitState): string {
  const level = responseLevel(state.heat), stage = `PURSUIT · ${level && state.stage !== 'caught' ? `LEVEL ${level}` : state.stage.toUpperCase()}`, offences = state.wanted?.offences ?? 0;
  if (state.stage === 'caught') return stage;
  const tuning = PURSUIT_PRESETS[state.difficulty];
  if (state.activeUnits && state.captureS <= .5) return `${stage} · ${state.activeUnits} UNIT${state.activeUnits === 1 ? '' : 'S'} · ${state.wanted?.unseenS ? 'OUT OF SIGHT' : 'IN SIGHT'}`;
  // The two things a player in a chase has to know: a stop is being counted, or the police cannot see them.
  if (state.captureS > .5) return `PURSUIT · BEING STOPPED · ${Math.max(1, Math.ceil(tuning.captureS - state.captureS))}S`;
  if (state.requestedGroundUnits > 0 && state.wanted?.spotted && state.wanted.unseenS > 3) return `PURSUIT · OUT OF SIGHT · ${Math.max(1, Math.ceil(tuning.escapeS - state.wanted.unseenS))}S`;
  if (state.requestedGroundUnits > 0) return `${stage} · ${state.requestedGroundUnits} UNIT${state.requestedGroundUnits === 1 ? '' : 'S'}`;
  return offences > 0 ? `${stage} · ${offences}/${PURSUIT_PRESETS[state.difficulty].offenceThreshold} OFFENCES` : stage;
}
function offence(wanted: WantedState, kind: OffenceKind, count = 1): void {
  wanted.offences += count; wanted.total += count; wanted.serial++; wanted.lastEvent = kind; wanted.fadeS = 0;
}
/**
 * Advances an ongoing-offence timer; returns true on the step it counts (first after grace, then every repeat).
 * With nobody there to see it the timer waits at the threshold, and the offence counts as soon as someone does.
 */
function ongoing(timerS: number, active: boolean, dt: number, graceS: number, repeatS: number, witnessed = true): [number, boolean] {
  if (!active) return [0, false];
  const next = timerS + dt;
  if (!witnessed) return [Math.min(next, graceS - 1e-6), false];
  return next >= graceS ? [graceS - repeatS, true] : [next, false];
}
function stepWanted(state: PursuitState, wanted: WantedState, dt: number, player: PlayerTelemetry, speedLimitMps: number | undefined): void {
  const tuning = PURSUIT_PRESETS[state.difficulty], speed = Math.abs(player.speedMps);
  const speeding = speedLimitMps !== undefined && speedLimitMps > 0 && speed > speedLimitMps * tuning.speedingFactor;
  const wrongWay = player.wrongWay === true && speed > 8, witnessed = player.witness !== 'none';
  let counted: boolean;
  [wanted.speedingS, counted] = ongoing(wanted.speedingS, speeding, dt, SPEEDING_GRACE_S, tuning.repeatS, witnessed);
  const grade = speedingOffences(speed, speedLimitMps ?? speed);
  if (counted) { offence(wanted, 'speeding', grade); wanted.speedingCount = grade; } else if (!speeding) delete wanted.speedingCount;
  // Going on to twice or three times the limit does not have to wait for the next count.
  else if (witnessed && wanted.speedingCount && grade > wanted.speedingCount) { offence(wanted, 'speeding', grade - wanted.speedingCount); wanted.speedingCount = grade; }
  [wanted.wrongWayS, counted] = ongoing(wanted.wrongWayS, wrongWay, dt, WRONG_WAY_GRACE_S, FAST_REPEAT_S, witnessed); if (counted) offence(wanted, 'wrong-way');
  [wanted.evadingS, counted] = ongoing(wanted.evadingS, player.failingToStop === true, dt, EVADING_GRACE_S, tuning.repeatS); if (counted) offence(wanted, 'evading');
  wanted.collisionCooldownS = Math.max(0, wanted.collisionCooldownS - dt);
  const severity = player.impactAtFault === false ? 0 : clamp(player.collisionSeverity ?? 0, 0, 1);
  if (witnessed && severity >= COLLISION_MIN_SEVERITY && wanted.collisionCooldownS === 0 && (player.collisionWith === 'vehicle' || player.collisionWith === 'police')) {
    if (player.collisionWith === 'police') offence(wanted, 'ramming-police', 2); else if (severity >= .55) offence(wanted, 'ramming', 2); else offence(wanted, 'collision');
    if (severity >= .12) wanted.crashM = player.progressM;
    wanted.collisionCooldownS = COLLISION_COOLDOWN_S;
  } else if (!witnessed && severity >= .12 && player.collisionWith === 'vehicle' && wanted.collisionCooldownS === 0) {
    // No police about, but the other driver was there, and reports it if the player drives on.
    wanted.crashM = player.progressM; wanted.collisionCooldownS = COLLISION_COOLDOWN_S;
  } else if (wanted.crashM !== undefined) {
    if (speed < 2) delete wanted.crashM;
    else if (Math.abs(player.progressM - wanted.crashM) > 100 && !wanted.collisionCooldownS) {
      offence(wanted, 'hit-run', 3);
      delete wanted.crashM;
    }
  } else if (witnessed && player.drivingEvent && !wanted.collisionCooldownS) offence(wanted, player.drivingEvent);
  const seen = player.seenByPolice === true || player.failingToStop === true || player.raceIncident === true || (player.nearbyPursuers ?? 0) > 0;
  const chased = wantedUnits(state.difficulty, wanted.offences) > 0 || state.heat >= 25;
  if (seen && chased) wanted.spotted = true;
  // Losing the police: out of sight for escapeS after they have seen you ends the chase. A chase whose
  // units never find you at all (none could be dispatched, say) ends after UNFOUND_ESCAPE_S.
  if (chased && !seen) {
    wanted.unseenS += dt;
    // The response comes down step by step while nobody sees the car: about a level at a time, down to the first, until they give up.
    const stepS = tuning.escapeS / 4;
    if (wanted.spotted && Math.floor(wanted.unseenS / stepS) > Math.floor((wanted.unseenS - dt) / stepS)) {
      wanted.offences = Math.max(Math.min(wanted.offences, tuning.offenceThreshold), wanted.offences - tuning.offencesPerUnit);
      state.heat = Math.max(Math.min(state.heat, LEVEL_HEAT[0]), state.heat - 20);
    }
    if (!state.activeUnits && wanted.unseenS >= (wanted.spotted ? tuning.escapeS : UNFOUND_ESCAPE_S)) {
      wanted.offences = Math.min(wanted.offences, Math.max(0, tuning.offenceThreshold - 2));
      state.heat = Math.min(state.heat, 20); state.quietS = Math.max(state.quietS, 15);
      wanted.spotted = false; wanted.unseenS = 0; wanted.fadeS = 0; wanted.serial++; wanted.lastEvent = 'escaped';
      // A clean break: the speeding still going on counts again only after a full repeat, and a patrol needs a moment too.
      wanted.graceS = ESCAPE_GRACE_S; wanted.speedingS = Math.min(wanted.speedingS, SPEEDING_GRACE_S - tuning.repeatS); wanted.evadingS = 0;
    }
  } else wanted.unseenS = 0;
  if (!chased) { wanted.spotted = false; wanted.unseenS = 0; }
  // Outside a chase, clean driving unseen by police slowly forgives offences; a continuing offence
  // holds the record. During a chase the way out is losing the police.
  if (wanted.offences > 0 && !chased && !speeding && !wrongWay && !seen && severity === 0) {
    wanted.fadeS += dt;
    if (wanted.fadeS >= tuning.fadeS) {
      wanted.offences--; wanted.fadeS = 0;
      if (wanted.offences === 0) { wanted.serial++; wanted.lastEvent = 'cleared'; }
    }
  } else if (speeding || wrongWay || seen) wanted.fadeS = 0;
}
export function stepPursuit(state: PursuitState, dt: number, elapsedS: number, player: PlayerTelemetry, enabled: boolean, speedLimitMps?: number): void {
  if (!enabled) { state.heat = 0; state.stage = 'calm'; state.requestedGroundUnits = 0; state.helicopterRequested = false; state.captureS = 0; if (state.wanted) state.wanted = createWanted(); return; }
  if (state.stage === 'caught') return;
  const tuning = PURSUIT_PRESETS[state.difficulty];
  const wanted = state.wanted ??= createWanted();
  const severity = player.impactAtFault === false ? 0 : clamp(player.collisionSeverity ?? 0, 0, 1);
  if (severity > 0 && player.witness !== 'none' && player.collisionWith !== 'object') {
    state.heat = clamp(state.heat + (8 + 45 * severity) * tuning.incidentGain, 0, 100);
    state.incidents++; state.lastIncidentS = elapsedS; state.quietS = 0;
  } else if (state.activeUnits === undefined && player.raceIncident && !((wanted.graceS ?? 0) > 0)) {
    // Seen racing by a patrol: passing one at speed is enough to start a fictional response.
    state.heat = clamp(state.heat + dt * PATROL_NOTICE_HEAT * tuning.incidentGain, 0, 100);
    state.lastIncidentS = elapsedS; state.quietS = 0;
  } else if (player.failingToStop) {
    // Not pulling over for a unit on the player's bumper: the response grows, more slowly than racing past a patrol.
    state.heat = clamp(state.heat + dt * 1.2 * tuning.incidentGain, 0, 100);
    state.quietS = 0;
  } else {
    state.quietS += dt;
    if (state.quietS > 15) state.heat = Math.max(0, state.heat - tuning.cooling * dt);
  }
  if (wanted.graceS) wanted.graceS = Math.max(0, wanted.graceS - dt);
  const oldUnits = state.requestedGroundUnits, oldSerial = wanted.serial;
  stepWanted(state, wanted, dt, player, speedLimitMps);
  // The offences on record hold the pressure up: enough of them and a chase starts, more bring more units.
  const lawUnits = wantedUnits(state.difficulty, wanted.offences);
  state.heat = Math.max(state.heat, wantedHeat(lawUnits), state.activeUnits ? 25 : 0);
  const oldStage = state.stage;
  if (state.heat >= 75) state.stage = 'intense';
  else if (state.heat >= 50) state.stage = 'escalated';
  else if (state.heat >= 25) state.stage = 'active';
  else if (state.heat > 3) state.stage = state.quietS > 15 && oldStage !== 'calm' ? 'cooldown' : 'noticed';
  else state.stage = 'calm';
  state.requestedGroundUnits = Math.max(LEVEL_UNITS[state.difficulty][responseLevel(state.heat)]!, lawUnits);
  // A chase that starts without a new offence (a patrol saw the player) says so, in place of an older message such as an escape.
  if (oldUnits === 0 && state.requestedGroundUnits > 0 && wanted.serial === oldSerial) { wanted.serial++; wanted.lastEvent = 'chase'; }
  state.helicopterRequested = state.heat >= HELICOPTER_HEAT;
  // Stopped beside a unit, or crawling while boxed in by two, for the preset's capture time.
  const nearby = player.nearbyPursuers ?? 0, speed = Math.abs(player.speedMps);
  if (state.heat >= 25 && nearby > 0 && (speed < 2 || (nearby >= 2 && speed < 6))) state.captureS += dt;
  else state.captureS = Math.max(0, state.captureS - dt * 2);
  if (state.captureS >= tuning.captureS) state.stage = 'caught';
}
