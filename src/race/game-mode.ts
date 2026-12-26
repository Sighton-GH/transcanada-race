/**
 * The two ways to play. A race is the competition: always against the field, always with police, driven by the player and
 * from the start line on. Freeplay is for the road itself: the autopilot may drive, police and other racers are a choice, and
 * the player may go on from any place on the map (src/race/jump.ts). It never gives a race result.
 *
 * In saves a race is `campaign` and Freeplay is `free-drive`, the names they had before; free drives from before Freeplay
 * have neither police nor racers, and go on so.
 */
import type { CampaignState } from './types';

type Drive = Pick<CampaignState, 'mode' | 'police'>;
export const MODE_NAMES: Readonly<Record<CampaignState['mode'], string>> = { campaign: 'Race', 'free-drive': 'Freeplay' };
export function isRace(drive: Pick<CampaignState, 'mode'>): boolean { return drive.mode === 'campaign'; }
export function hasPolice(drive: Drive): boolean { return isRace(drive) || drive.police === true; }
export function mayUseAutopilot(drive: Pick<CampaignState, 'mode'>): boolean { return !isRace(drive); }
/** A Freeplay drive that is under way, or has come to the end of the road. */
export function mayJump(drive: Pick<CampaignState, 'mode' | 'status'>): boolean { return !isRace(drive) && (drive.status === 'racing' || drive.status === 'coverage-end'); }
/** Police on or off from here, in Freeplay. The actor manager retires units when it is off (src/ai/world-actors.ts). */
export function setPolice(drive: CampaignState, on: boolean): void {
  if (isRace(drive)) return;
  if (on) drive.police = true; else delete drive.police;
}
