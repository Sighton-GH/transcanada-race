/**
 * The start grid of a race (D03/D39/G09): all sixteen cars line up on the road before the
 * countdown, two abreast in staggered rows like a real standing start, the player at the back
 * so the whole field is in view ahead. Every rival is placed as a real car on its slot; none
 * is released later from a queue.
 */
import { eastHasExtra } from '../world/lane-survey';
import type { CampaignState, RivalState } from '../race/types';
import { addRivalHistory } from './rivals';
import { createRaceStart } from '../race/race-start';
import { getVehicleDefinition } from '../vehicles';
import type { VehicleState } from '../vehicles';
import { carriagewayLayout, twoWayLaneCentres } from '../world/carriageway';
import { ROAD_SURFACE_RISE_M } from '../world/road-surface';
import type { RouteSample } from '../world/route';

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
export interface GridPose { position: { x: number; y: number; z: number }; heading: number; rotation: NonNullable<VehicleState['rotation']> }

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

/** Level on the road surface at the slot, facing along the road. */
export function gridPose(route: GridRoute, slot: GridSlot, carId: string): GridPose {
  const s = route.sample(slot.chainageM), def = getVehicleDefinition(carId);
  const pitch = -Math.atan(s.grade), ps = Math.sin(pitch / 2), pc = Math.cos(pitch / 2);
  return {
    position: { x: s.x + Math.cos(s.heading) * slot.lateralM, y: s.y + ROAD_SURFACE_RISE_M + def.cogHeightM, z: s.z - Math.sin(s.heading) * slot.lateralM },
    heading: s.heading,
    rotation: { x: Math.cos(s.heading / 2) * ps, y: Math.sin(s.heading / 2) * pc, z: -Math.sin(s.heading / 2) * ps, w: Math.cos(s.heading / 2) * pc },
  };
}

/** Fastest drivers at the front, so the field does not start by passing itself. */
export function gridOrder(rivals: readonly RivalState[]): RivalState[] {
  return [...rivals].sort((a, b) => b.traits.pace - a.traits.pace || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/**
 * Puts a new race's field on the grid behind the start, the player in the back slot at
 * `backM`, and arms the countdown. Each rival becomes a racer on its own slot at once (no
 * start queue); the caller makes every one a physical car before the first frame is drawn.
 * Returns the player's slot.
 */
export function lineUpField(campaign: CampaignState, route: GridRoute, backM: number): GridSlot {
  if (!campaign.rivals.length || campaign.elapsedS !== 0) throw new Error('Only a new race lines up on the start grid');
  const slots = startGridSlots(route, backM, campaign.rivals.length + 1);
  gridOrder(campaign.rivals).forEach((rival, place) => {
    const slot = slots[place]!, pose = gridPose(route, slot, rival.carId), vehicle = rival.vehicle;
    vehicle.position = pose.position; vehicle.heading = pose.heading; vehicle.rotation = pose.rotation;
    rival.progressM = slot.chainageM; rival.lane = slot.lane; rival.releaseS = 0; rival.status = 'racing';
    rival.history = rival.history.filter(entry => entry.kind !== 'grid');
    addRivalHistory(rival, 'grid', `Lined up in grid position ${place + 1} of ${slots.length}.`);
  });
  campaign.start = createRaceStart();
  return slots.at(-1)!;
}

/**
 * A save from before the standing start that was made on the start line (nobody had moved and
 * every rival was still in the old start queue) lines up on the grid instead, around the
 * player's saved position. Anything else is left as it is.
 */
export function migrateQueuedStart(campaign: CampaignState, route: GridRoute): boolean {
  if (campaign.mode !== 'campaign' || campaign.start || campaign.elapsedS !== 0 || campaign.status !== 'racing') return false;
  if (!campaign.rivals.length || campaign.rivals.some(rival => rival.status !== 'queued' || rival.vehicle.distanceM !== 0 || rival.progressM > campaign.progressM + 1e-6)) return false;
  lineUpField(campaign, route, campaign.progressM);
  return true;
}
