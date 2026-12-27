import { eastHasExtra } from './lane-survey';
import { carriagewayLayout, twoWayLaneCentres } from './carriageway';
import type { RouteSample } from './route';

/** Same lane, one row to the next: about 7 m between bumpers for a 5 m car, so every row can
 * pull away at GO together instead of waiting for the gap ahead to open (measured on the
 * packaged road: the whole field moves 1.2 to 1.5 m in the first second). */
export const GRID_ROW_M = 12;
/** The left column stands this far ahead of the right one in each row. */
export const GRID_STAGGER_M = 6;
export const GRID_SIZE = 16;

export interface GridRoute { readonly id?: string; sample(chainageM: number): RouteSample; readonly undivided: boolean; readonly length: number; twoWayAt?(chainageM: number): boolean }
export interface GridSlot {
  /** 0 is pole position; the last slot is the player's. */
  index: number; chainageM: number; lateralM: number;
  /** Travel lane counted from the right (slow) lane, as `RivalState.lane`. */
  lane: number;
}

/** Travel-direction lane centres (positive right), slow lane first, on this road. */
function travelLanes(route: GridRoute, chainageM: number): number[] {
  const width = route.sample(chainageM).width;
  return (route.twoWayAt?.(chainageM) ?? route.undivided) ? twoWayLaneCentres(width, eastHasExtra(route, chainageM)).ours : carriagewayLayout(width).laneCentresM;
}

/**
 * Grid slots from pole (index 0) to the back (the player's slot at `backM`). Two columns where
 * the road has two travel lanes, single file where it has one (a two-way stage).
 */
export function startGridSlots(route: GridRoute, backM: number, count = GRID_SIZE): GridSlot[] {
  if (!Number.isInteger(count) || count < 1 || !Number.isFinite(backM) || backM < 0) throw new Error('Invalid start grid');
  const twoAbreast = travelLanes(route, backM).length >= 2;
  const slots: GridSlot[] = [];
  for (let index = 0; index < count; index++) {
    const fromBack = count - 1 - index;
    // Two abreast: the back row is the last two slots; the player's (last) slot is the right lane.
    const row = twoAbreast ? Math.floor(fromBack / 2) : fromBack, left = twoAbreast && fromBack % 2 === 1;
    const chainageM = Math.min(route.length, backM + row * GRID_ROW_M + (left ? GRID_STAGGER_M : 0));
    const lanes = travelLanes(route, chainageM), lane = left ? Math.min(1, lanes.length - 1) : 0;
    slots.push({ index, chainageM, lateralM: lanes[lane]!, lane });
  }
  return slots;
}
