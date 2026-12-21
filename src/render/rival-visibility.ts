import type {RivalStatus} from '../race/types';

/** A rival without a Rapier body (a restored saved pose) is drawn within this distance of the player. */
export const RIVAL_DRAW_RANGE_M = 450;

/**
 * Picks the pose a rival is drawn with. A rival with a Rapier body is always drawn from that
 * body, whatever its race status, reported route progress or distance: an undrawn body still
 * blocks and hits the player, and a car must not vanish or appear on an open road in plain
 * view. Bodies exist only near the player (src/ai/physical-agents.ts adds and removes them out
 * of sight), so at the far end a car simply shrinks into the distance.
 */
export function rivalVisualSource(rival: {status: RivalStatus; progressM: number}, playerProgressM: number,
  bodyDistanceM: number | null, savedPoseEligible: boolean): 'body' | 'saved' | null {
  if (bodyDistanceM !== null) return 'body';
  if (!['racing', 'servicing'].includes(rival.status) || Math.abs(rival.progressM - playerProgressM) > RIVAL_DRAW_RANGE_M) return null;
  return savedPoseEligible ? 'saved' : null;
}
