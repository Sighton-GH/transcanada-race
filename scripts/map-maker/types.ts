export type From = 'given' | 'default' | 'made';
export interface Note {
  level: 'made' | 'stop' | 'default' | 'left-out' | 'note';
  where: string;
  what: string;
  why: string;
}
/** East and north in metres on the map's own flat grid, height in metres above the map's sea level. */
export interface Ground {
  height(e: number, n: number): number;
  cover(e: number, n: number): string; // words of map-format.md
  /** Level of the river, lake or sea at this place, if there is one. */
  water?(e: number, n: number): number | undefined;
  /** Distance between the given heights here. */
  cellM(e: number, n: number): number;
}
export interface Station {
  s: number;
  e: number;
  n: number;
  z: number; // chainage from 0, place, height of the pavement's middle
  heading: number;
  curvature: number; // 1 / radius, positive to the right
  fall: number; // banking: rise per metre to the right
  widthM: number;
  lanes: number;
  speedKmh: number;
  structure: 'road' | 'bridge' | 'tunnel';
}
export interface Structure {
  above?: boolean;
  kind: 'bridge' | 'tunnel' | 'wall' | 'culvert';
  from: number;
  to: number;
  side?: -1 | 0 | 1;
  over?: string;
  levelM?: number;
}
export interface Crossing {
  s: number;
  other: string;
  how: 'over' | 'under' | 'level' | 'ends' | 'ramps';
  angleDeg: number;
  from: From;
}
export interface Design {
  /** The steepest slope allowed at each station: more than the class has where the land itself climbs more. */
  steep?: number[];
  escapeEnds?: number[];
  roadId: string;
  class: string;
  stations: Station[];
  structures: Structure[];
  crossings: Crossing[];
  /** How far the line had to leave the given one, and where. */
  moved: {
    mostM: number;
    atS: number;
  };
  notes: Note[];
}
export type XY = [
  number,
  number
];
/** What a map says of a thing, in its own words: any JSON, checked by check-map.ts and diagnostics.ts. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Props = Record<string, any>;
export interface Feature {
  id: string;
  layer: string;
  shape: string;
  path: XY[];
  holes?: XY[][];
  p: Props;
}
export interface Grid {
  west: number;
  north: number;
  cell: number;
  dy?: number;
  rows: number;
  cols: number;
  values: ArrayLike<number>;
  legend?: Record<number, string>;
  nodata?: number;
}
export interface Atlas {
  meta: Props;
  grids: Grid[];
  cover: Grid[];
  features: Feature[];
  styles: Props[];
  notes: Note[];
}
export const covers = 'sea lake river beach wetland salt rock snow alpine scrub grassland savannah dry-forest broadleaf-forest conifer-forest rainforest cloud-forest plantation farmland built-up'.split(' ');
export const speeds: Record<string, number> = { motorway: 80, national: 80, regional: 70, scenic: 60, local: 50, track: 30 };
