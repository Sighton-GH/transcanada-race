/** How far what stands on the mapped land is drawn at each graphics level (docs/SURROUNDINGS.md). */
import { QUALITY, type QualityProfile } from './quality';

export interface LandReach { /** Woods, far buildings and power lines. */ readonly farM: number; /** Rows of crops and low brush. */ readonly rowsM: number; /** Lamps, poles, parked cars and fences. */ readonly smallM: number; readonly trainsM: number; readonly animalsM: number }
const NOTHING: LandReach = { farM: 0, rowsM: 0, smallM: 0, trainsM: 0, animalsM: 0 };
const AT: Readonly<Record<number, LandReach>> = {
  2: { farM: 2600, rowsM: 160, smallM: 420, trainsM: 1300, animalsM: 300 }, 3: { farM: 5000, rowsM: 230, smallM: 650, trainsM: 1800, animalsM: 420 },
  4: { farM: 7500, rowsM: 300, smallM: 850, trainsM: 2200, animalsM: 480 }, 5: { farM: 10000, rowsM: 340, smallM: 1000, trainsM: 2400, animalsM: 520 },
};
/** Minimum and Low draw the painted ground alone: they are for computers with nothing to spare. The distances follow a render distance set by hand. */
export function landReach(profile: QualityProfile): LandReach {
  const own = AT[profile.detail]; if (!own) return NOTHING;
  const usual = Object.values(QUALITY).find(level => level.detail === profile.detail)?.viewDistance ?? profile.viewDistance, share = Math.min(1.5, Math.max(.45, profile.viewDistance / usual));
  return { farM: Math.min(profile.viewDistance, own.farM * share), rowsM: own.rowsM * share, smallM: own.smallM * share, trainsM: own.trainsM * share, animalsM: own.animalsM * share };
}
