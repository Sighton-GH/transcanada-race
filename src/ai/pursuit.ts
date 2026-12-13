import type { PlayerTelemetry, PursuitDifficulty, PursuitState } from '../race/types';
import { clamp } from '../race/random';
export const PURSUIT_PRESETS = {
  relaxed: { label: 'Touring', description: 'More forgiving fictional escalation and longer capture warning.', incidentGain: .7, cooling: .24, captureS: 14, maximumUnits: 2 },
  balanced: { label: 'Rival', description: 'Balanced fictional pursuit pressure and clear escalation warnings.', incidentGain: 1, cooling: .16, captureS: 10, maximumUnits: 4 },
  relentless: { label: 'Endurance', description: 'Higher fictional incident pressure with the same vehicle physics.', incidentGain: 1.35, cooling: .1, captureS: 8, maximumUnits: 6 },
} as const;
export function createPursuit(difficulty: PursuitDifficulty): PursuitState {
  return { difficulty, heat: 0, stage: 'calm', quietS: 0, captureS: 0, requestedGroundUnits: 0, helicopterRequested: false, lastIncidentS: 0, incidents: 0 };
}
export function stepPursuit(state: PursuitState, dt: number, elapsedS: number, player: PlayerTelemetry, enabled: boolean): void {
  if (!enabled) { state.heat = 0; state.stage = 'calm'; state.requestedGroundUnits = 0; state.helicopterRequested = false; state.captureS = 0; return; }
  if (state.stage === 'caught') return;
  const tuning = PURSUIT_PRESETS[state.difficulty];
  const severity = clamp(player.collisionSeverity ?? 0, 0, 1);
  if (severity > 0) {
    state.heat = clamp(state.heat + (8 + 45 * severity) * tuning.incidentGain, 0, 100);
    state.incidents++; state.lastIncidentS = elapsedS; state.quietS = 0;
  } else if (player.raceIncident) {
    // Seen racing by a patrol: passing one at speed is enough to start a fictional response.
    state.heat = clamp(state.heat + dt * 4 * tuning.incidentGain, 0, 100);
    state.lastIncidentS = elapsedS; state.quietS = 0;
  } else if (player.failingToStop) {
    // Not pulling over for a unit on the player's bumper: the response grows, more slowly than racing past a patrol.
    state.heat = clamp(state.heat + dt * 1.2 * tuning.incidentGain, 0, 100);
    state.quietS = 0;
  } else {
    state.quietS += dt;
    if (state.quietS > 15) state.heat = Math.max(0, state.heat - tuning.cooling * dt);
  }
  const oldStage = state.stage;
  if (state.heat >= 75) state.stage = 'intense';
  else if (state.heat >= 50) state.stage = 'escalated';
  else if (state.heat >= 25) state.stage = 'active';
  else if (state.heat > 3) state.stage = state.quietS > 15 && oldStage !== 'calm' ? 'cooldown' : 'noticed';
  else state.stage = 'calm';
  state.requestedGroundUnits = state.heat >= 25 ? Math.min(tuning.maximumUnits, Math.max(1, Math.floor(state.heat / 20))) : 0;
  state.helicopterRequested = state.heat >= 65;
  // Stopped beside a unit, or crawling while boxed in by two, for the preset's capture time.
  const nearby = player.nearbyPursuers ?? 0, speed = Math.abs(player.speedMps);
  if (state.heat >= 25 && nearby > 0 && (speed < 2 || (nearby >= 2 && speed < 6))) state.captureS += dt;
  else state.captureS = Math.max(0, state.captureS - dt * 2);
  if (state.captureS >= tuning.captureS) state.stage = 'caught';
}
