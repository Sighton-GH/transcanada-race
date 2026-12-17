import type {RivalStatus} from '../race/types';

/** Rivals are drawn within this distance of the player. */
export const RIVAL_DRAW_RANGE_M = 450;

/**
 * Picks the pose a rival is drawn with. A rival with a Rapier body is drawn from
 * that body whenever the body is in range, measured from the body's real position,
 * whatever its race status or reported route progress. An undrawn body still blocks
 * and hits the player, so parked, totalled and finished rivals must stay visible,
 * and a stale progress figure must not hide a car that is beside the player.
 */
export function rivalVisualSource(rival: {status: RivalStatus; progressM: number}, playerProgressM: number,
  bodyDistanceM: number | null, savedPoseEligible: boolean): 'body' | 'saved' | null {
  if (bodyDistanceM !== null) return bodyDistanceM <= RIVAL_DRAW_RANGE_M ? 'body' : null;
  if (!['racing', 'servicing'].includes(rival.status) || Math.abs(rival.progressM - playerProgressM) > RIVAL_DRAW_RANGE_M) return null;
  return savedPoseEligible ? 'saved' : null;
}
