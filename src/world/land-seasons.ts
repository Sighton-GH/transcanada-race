import {districts} from '../world/styles/highway-1.ts'
/**
 * What the year does to the land beside the highway: each crop, grass and wood by season, as the ground map paints it
 * (src/world/land-map.ts). Middle of each season: April, July, October and January. Snow is not painted here: the
 * shared snow line (src/world/snow-line.ts) lays it over whatever is below.
 *
 * What the seasons follow (docs/SURROUNDINGS.md has the sources): the valley's corn is sown in May and cut for silage in
 * September and October; its blueberry fields turn crimson in October and keep red-brown canes all winter; cranberries
 * are flooded and red in October; interior hay is cut to a pale stubble by autumn; bunchgrass is green for a few weeks
 * in April and May and straw for the rest of the year.
 */
import type { Crop, Region } from './land-classes';
import type { SceneryLook } from '../render/scenery-look';

export const LAND_SEASONS = ['spring', 'summer', 'autumn', 'winter'] as const;
export type LandSeason = typeof LAND_SEASONS[number];
/** Christmas is a winter under snow. */
export const landSeason = (look: SceneryLook): LandSeason => look === 'christmas' ? 'winter' : look;

export type Rgb = readonly [number, number, number];
export interface CropLook { readonly rgb: Rgb; readonly between: Rgb; /** Code of the rows in the detail layer (ROWS), 0 for none. */ readonly rows: number }
/** Row patterns the ground material knows, as the code in the detail layer's last byte. */
export const ROWS = { none: 0, furrows: 60, swaths: 120, bushes: 180, trees: 240 } as const;
const look = (rgb: Rgb, between: Rgb, rows: number = ROWS.none): CropLook => ({ rgb, between, rows });

const { furrows, swaths, bushes, trees } = ROWS;
const BARE = look([118, 96, 72], [100, 80, 60], furrows), STUBBLE = look([164, 144, 98], [122, 102, 74], furrows);
export const CROP_LOOKS: Readonly<Record<LandSeason, Readonly<Record<Crop, CropLook>>>> = {
  summer: {
    hay: look([104, 122, 64], [112, 126, 70]), 'cut-hay': look([158, 158, 92], [126, 138, 72], swaths), corn: look([70, 100, 46], [92, 104, 54], furrows),
    blueberry: look([66, 98, 52], [140, 122, 88], bushes), raspberry: look([78, 112, 54], [124, 122, 78], bushes), vegetables: look([86, 122, 56], [112, 92, 68], furrows),
    soil: BARE, alfalfa: look([88, 114, 58], [94, 118, 62]), grain: look([186, 166, 104], [170, 150, 94], furrows),
    nursery: look([76, 104, 58], [128, 118, 94], bushes), orchard: look([84, 110, 52], [112, 130, 68], trees), vineyard: look([92, 114, 56], [140, 128, 88], trees), cranberry: look([112, 78, 60], [104, 84, 62]),
  },
  spring: {
    hay: look([98, 128, 60], [108, 134, 66]), 'cut-hay': look([104, 130, 64], [112, 134, 70]), corn: look([124, 101, 76], [104, 83, 62], furrows),
    blueberry: look([124, 104, 70], [106, 134, 66], bushes), raspberry: look([112, 118, 66], [108, 128, 68], bushes), vegetables: look([120, 98, 72], [102, 82, 60], furrows),
    soil: BARE, alfalfa: look([92, 124, 60], [98, 128, 64]), grain: look([98, 136, 58], [116, 112, 72], furrows),
    nursery: look([84, 116, 58], [130, 118, 92], bushes), orchard: look([196, 178, 168], [106, 140, 66], trees), vineyard: look([124, 116, 82], [112, 134, 72], trees), cranberry: look([116, 74, 58], [104, 84, 62]),
  },
  autumn: {
    hay: look([112, 130, 62], [122, 134, 72]), 'cut-hay': look([130, 134, 74], [138, 134, 82]), corn: STUBBLE,
    blueberry: look([128, 62, 50], [124, 120, 70], bushes), raspberry: look([132, 112, 58], [122, 122, 76], bushes), vegetables: look([98, 108, 60], [112, 92, 68], furrows),
    soil: BARE, alfalfa: look([100, 122, 58], [112, 126, 66]), grain: look([178, 158, 106], [140, 120, 86], furrows),
    nursery: look([112, 104, 58], [128, 118, 92], bushes), orchard: look([152, 126, 58], [116, 126, 68], trees), vineyard: look([170, 134, 56], [140, 126, 84], trees), cranberry: look([136, 44, 38], [122, 56, 44]),
  },
  winter: {
    hay: look([108, 116, 70], [120, 122, 80]), 'cut-hay': look([124, 120, 80], [130, 124, 86]), corn: look([142, 124, 90], [112, 94, 72], furrows),
    blueberry: look([122, 78, 60], [112, 112, 72], bushes), raspberry: look([124, 104, 78], [112, 112, 72], bushes), vegetables: look([110, 100, 70], [104, 84, 62], furrows),
    soil: look([104, 86, 66], [88, 72, 56], furrows), alfalfa: look([124, 118, 78], [128, 120, 82]), grain: look([152, 136, 98], [120, 104, 78], furrows),
    nursery: look([94, 100, 66], [120, 110, 88], bushes), orchard: look([112, 100, 80], [112, 114, 74], trees), vineyard: look([120, 106, 84], [118, 112, 80], trees), cranberry: look([106, 58, 48], [98, 72, 56]),
  },
};
/** Whether this field of corn still stands in autumn: about two in five wait for the combine. */
export const cornStands = (season: LandSeason, fieldShare: number): boolean => season === 'summer' || (season === 'autumn' && fieldShare < .4);
/** Corn left standing in October. */
export const RIPE_CORN = look([158, 138, 86], [120, 102, 72], furrows);

export type GroundKind = 'grass' | 'dryGrass' | 'wood' | 'leafyWood' | 'marsh';
interface Turn { readonly to: Rgb; readonly share: number }
/** The colour each kind of ground turns towards, and by how much, against its colour in July. */
const TURNS: Readonly<Record<Exclude<LandSeason, 'summer'>, Readonly<Record<GroundKind, Turn>>>> = {
  spring: { grass: { to: [92, 134, 52], share: .55 }, dryGrass: { to: [124, 138, 76], share: .62 }, wood: { to: [84, 96, 48], share: .3 }, leafyWood: { to: [104, 122, 54], share: .5 }, marsh: { to: [120, 122, 70], share: .45 } },
  autumn: { grass: { to: [122, 128, 66], share: .45 }, dryGrass: { to: [170, 146, 98], share: .4 }, wood: { to: [112, 88, 46], share: .4 }, leafyWood: { to: [150, 108, 46], share: .72 }, marsh: { to: [150, 124, 72], share: .7 } },
  winter: { grass: { to: [112, 112, 70], share: .6 }, dryGrass: { to: [152, 136, 100], share: .5 }, wood: { to: [84, 74, 50], share: .5 }, leafyWood: { to: [104, 86, 64], share: .8 }, marsh: { to: [134, 116, 80], share: .8 } },
};
/** Grass inland is killed brown by frost; on the coast it stays green all winter. */
const COASTAL: ReadonlySet<Region> = new Set([districts.shore, districts.city, districts.farms, districts.upland]);
export function turnSeason(rgb: number[], kind: GroundKind, season: LandSeason, region: Region): void {
  if (season === 'summer') return;
  const { to, share } = TURNS[season][kind], frost = season === 'winter' && kind === 'grass' && !COASTAL.has(region), t = frost ? .85 : share;
  for (let k = 0; k < 3; k++) rgb[k] = rgb[k]! + ((frost ? [146, 130, 92][k]! : to[k]!) - rgb[k]!) * t;
}

/** Heights of the route are above the ellipsoid; the sea lies about this far under it all along the highway. */
export const SEA_ABOVE_ELLIPSOID_M = 17;
