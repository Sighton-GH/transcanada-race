// Types for scripts/race-legs.mjs, so the tests can call it with checking.
import type { RaceLeg } from '../src/race/legs';

export const DEFAULT_LEGS: string;
export const LEGS_SCHEMA: string;
export const MAX_SURVEY_OFFSET_M: number;
export const MAX_COMMUNITY_OFFSET_M: number;
export const MIN_START_CLEARANCE_M: number;
export const MIN_FINISH_CLEARANCE_M: number;
export const MIN_RUNOUT_M: number;
export const MIN_LATER_GRID_M: number;
export const MAX_GRID_M: number;
export const RIGID_FRAME_LIMIT_LON: number;
export const MAX_JOIN_ASIDE_M: number;
export const MAX_JOIN_STEP_M: number;
export const MAX_JOIN_GAP_M: number;
export function joinChainage(hitM: number, nationalM: number, beforeLengthM: number): number;
export function generatedLegsPath(specPath: string): string;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function worldRoute(world: string): any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function resolveLegs(spec: any, worlds?: (leg: any) => any): { errors: string[]; legs: RaceLeg[] };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function renderLegsModule(spec: any, legs: RaceLeg[], specPath: string): string;
export function legsAreCurrent(specPath?: string): { ok: boolean; errors: string[] };
