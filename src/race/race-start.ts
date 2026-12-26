/**
 * Standing start of a race (D03/D39/G09/G17). The whole field waits on the start grid, the
 * HUD counts 3, 2, 1 and GO, and the race clock starts at GO. Until GO nobody moves: the
 * player's pedals are held on the brake and every rival is held on its grid slot.
 *
 * The state lives in the campaign (`CampaignState.start`), so a save or the start checkpoint
 * taken on the grid restores to the grid. A campaign without it (Freeplay without rivals, or a save from
 * before the standing start) has already started.
 */
import type { CampaignState, RaceStartState } from './types';

/** The lined-up grid is shown this long before the count begins. */
export const GRID_HOLD_S = 1.5;
/** The count: 3, 2, 1, one second each. */
export const COUNT_FROM = 3;
export const COUNT_STEP_S = 1;
/** Time on the grid from the first frame to GO. */
export const START_HOLD_S = GRID_HOLD_S + COUNT_FROM * COUNT_STEP_S;
/** GO stays on screen for this long after the start; the race is already running. */
export const GO_SHOWN_S = 1;
// Held time is summed in fixed 1/120 s ticks, so allow for the rounding of that sum.
const EPSILON_S = 1e-6;

export type CountdownCue = 'ready' | '3' | '2' | '1' | 'GO';
export interface RaceStartView {
  /** False until GO. An autopilot or other driver should wait for this. */
  started: boolean;
  /** What the HUD shows now, or null when nothing is shown. */
  cue: CountdownCue | null;
  /** Seconds left until GO (0 once the race has started). */
  remainingS: number;
}

export function createRaceStart(): RaceStartState { return { heldS: 0 }; }

/** True once GO has been given, or when this campaign has no standing start. */
export function raceStarted(state: Pick<CampaignState, 'start'>): boolean {
  return !state.start || state.start.heldS >= START_HOLD_S - EPSILON_S;
}

/** One fixed tick on the grid. The race clock does not run while this is called. */
export function advanceRaceStart(start: RaceStartState, dt: number): void {
  if (!Number.isFinite(dt) || dt < 0) throw new Error('Invalid race start step');
  start.heldS = Math.min(START_HOLD_S, start.heldS + dt);
}

export function countdownCue(state: Pick<CampaignState, 'start' | 'elapsedS'>): CountdownCue | null {
  const start = state.start;
  if (!start) return null;
  if (raceStarted(state)) return state.elapsedS < GO_SHOWN_S ? 'GO' : null;
  if (start.heldS < GRID_HOLD_S - EPSILON_S) return 'ready';
  const step = Math.floor((start.heldS - GRID_HOLD_S + EPSILON_S) / COUNT_STEP_S);
  return String(Math.max(1, COUNT_FROM - step)) as CountdownCue;
}

export function raceStartView(state: Pick<CampaignState, 'start' | 'elapsedS'>): RaceStartView {
  const started = raceStarted(state);
  return { started, cue: countdownCue(state), remainingS: started ? 0 : Math.max(0, START_HOLD_S - state.start!.heldS) };
}

/**
 * The drive was interrupted before GO (pause, a menu, photo mode, lost focus): the count
 * starts again from 3, so GO never comes a moment after the player returns. A restored
 * grid save shows the whole grid hold again (`fromGrid`).
 */
export function restartCount(state: Pick<CampaignState, 'start'>, fromGrid = false): void {
  const start = state.start;
  if (!start || raceStarted(state)) return;
  start.heldS = fromGrid ? 0 : Math.min(start.heldS, GRID_HOLD_S);
}

export function validRaceStart(value: unknown): value is RaceStartState {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const heldS = (value as Record<string, unknown>).heldS;
  return typeof heldS === 'number' && Number.isFinite(heldS) && heldS >= 0 && heldS <= START_HOLD_S;
}
