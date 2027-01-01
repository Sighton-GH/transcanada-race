/**
 * Plans roadside trees from a vegetation specification (see vegetation-spec.ts).
 *
 * The planner works in route space only: chainage, side and distance beyond the verge edge.
 * The renderer turns each planned tree into a world position and then applies the ground
 * checks (terrain present, slope, pavement, water, bridge decks). Plans are made per fixed
 * cell of chainage with a seed derived from the cell, so the same trees appear whichever
 * streamed tile asks for them.
 */
import { TREE_SPECIES, type TreeSpecies, type VegetationLayer, type VegetationOverride, type VegetationSpec, type VegetationStretch, type WaterSpan } from './vegetation-spec';

export const PLAN_CELL_M = 100;

export interface PlannedTree {
  /** Chainage along the route, metres. */
  readonly station: number;
  /** -1 left, 1 right of the direction of travel. */
  readonly side: -1 | 1;
  /** Distance beyond the verge edge, metres. */
  readonly offsetM: number;
  readonly species: TreeSpecies;
  readonly speciesIndex: number;
  /** Height of the tree at maturity as planted, metres. */
  readonly heightM: number;
  /** 0.88 to 1.14: crown width relative to the card. */
  readonly widthScale: number;
  /** Rotation of the card set about the trunk, radians. */
  readonly yaw: number;
}

function hash(...values: number[]) {
  let h = 0x811c9dc5;
  for (const v of values) {
    h = Math.imul(h ^ (v | 0), 16777619);
    h = Math.imul(h ^ (h >>> 15), 2246822519);
    h ^= h >>> 13;
  }
  return h >>> 0;
}
// The planner's physical tree positions are stable across saves. Only the
// rendered orientation/form choice needs a section identity: otherwise
// identical local cells in distinct leg packages repeat the same visual trees.
function visualRouteSalt(id: string): number {
  if(id==='nrn-bc-hope-offline-v1')return 0; // Preserve the established Hope look.
  let h=0x811c9dc5;
  for(let i=0;i<id.length;i++)h=Math.imul(h^id.charCodeAt(i),16777619);
  return h>>>0||1;
}
function seeded(seed: number) {
  let state = seed >>> 0;
  return () => { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; return state / 4294967296; };
}
function pickSpecies(weights: VegetationLayer['species'], u: number): TreeSpecies {
  const entries = (Object.entries(weights) as [TreeSpecies, number][]).filter(([, w]) => w > 0);
  const total = entries.reduce((sum, [, w]) => sum + w, 0);
  let t = u * total;
  for (const [key, w] of entries) { if ((t -= w) < 0) return key; }
  return entries.at(-1)![0];
}
/** A count with the given mean: whole part plus one more with the fractional chance. */
function countFor(mean: number, u: number) { return Math.floor(mean) + (u < mean - Math.floor(mean) ? 1 : 0); }

export function stretchAt(spec: VegetationSpec, chainage: number): VegetationStretch {
  const list = spec.stretches;
  let lo = 0, hi = list.length - 1;
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (list[mid]!.fromM <= chainage) lo = mid; else hi = mid - 1; }
  return list[lo]!;
}

const overridesBySide = new WeakMap<readonly VegetationOverride[], { left: VegetationOverride[]; right: VegetationOverride[] }>();
/** The mapped-land-use override on one side at a chainage, if any (spec.overrides). */
export function overrideAt(spec: VegetationSpec, chainage: number, side: -1 | 1): VegetationOverride | undefined {
  if (!spec.overrides?.length) return undefined;
  let split = overridesBySide.get(spec.overrides);
  if (!split) {
    const byFrom = (a: VegetationOverride, b: VegetationOverride) => a.fromM - b.fromM;
    split = { left: spec.overrides.filter(o => o.side < 0).sort(byFrom), right: spec.overrides.filter(o => o.side > 0).sort(byFrom) };
    overridesBySide.set(spec.overrides, split);
  }
  const list = side < 0 ? split.left : split.right;
  let lo = 0, hi = list.length - 1;
  if (hi < 0 || list[0]!.fromM > chainage) return undefined;
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (list[mid]!.fromM <= chainage) lo = mid; else hi = mid - 1; }
  const found = list[lo]!;
  return chainage < found.toM ? found : undefined;
}

/** The profile planted on one side at a chainage: mapped land use where known, else the stretch. */
export function profileKeyAt(spec: VegetationSpec, chainage: number, side: -1 | 1): string {
  const override = overrideAt(spec, chainage, side);
  if (override) return override.profile;
  const stretch = stretchAt(spec, chainage);
  return side < 0 ? stretch.left : stretch.right;
}

/** The water span that holds a point at `chainage`, `lateralM` from the centreline, if any. */
export function waterSpanAt(spec: VegetationSpec, chainage: number, lateralM: number): WaterSpan | undefined {
  return spec.waterSpans.find(w => chainage >= w.fromM && chainage <= w.toM && Math.abs(lateralM) <= w.halfWidthM);
}

function plantOne(spec: VegetationSpec, layer: VegetationLayer, rand: () => number, station: number, side: -1 | 1, offsetM: number): PlannedTree {
  const species = pickSpecies(layer.species, rand());
  const [low, high] = spec.heightsM[species]!;
  // Heights lean toward the middle of the range (sum of two uniforms).
  const t = (rand() + rand()) / 2;
  return {
    station, side, offsetM, species, speciesIndex: TREE_SPECIES.indexOf(species),
    heightM: (low + (high - low) * t) * (layer.heightScale ?? 1),
    widthScale: .88 + rand() * .26,
    yaw: rand() * Math.PI * 2,
  };
}

/** Trees of one layer whose station falls in cell `cell` (chainage cell*PLAN_CELL_M onward). */
function planLayerCell(spec: VegetationSpec, layer: VegetationLayer, layerIndex: number, cell: number, side: -1 | 1, profileKey: number, out: PlannedTree[]) {
  const rand = seeded(hash(cell, side, layerIndex, profileKey, 7121));
  const from = cell * PLAN_CELL_M, [near, far] = layer.offsetM, band = far - near;
  const cellKm = PLAN_CELL_M / 1000;
  if (layer.arrangement === 'scatter') {
    const n = countFor(layer.perKm * cellKm, rand()), bias = layer.nearBias ?? 1;
    for (let i = 0; i < n; i++) out.push(plantOne(spec, layer, rand, from + rand() * PLAN_CELL_M, side, near + band * rand() ** bias));
  } else if (layer.arrangement === 'clumps') {
    const [minSize, maxSize] = layer.clumpSize ?? [3, 8], radius = layer.clumpRadiusM ?? 12;
    const meanSize = (minSize + maxSize) / 2, n = countFor(layer.perKm * cellKm / meanSize, rand());
    for (let i = 0; i < n; i++) {
      const cs = from + rand() * PLAN_CELL_M, co = near + band * rand(), size = minSize + Math.floor(rand() * (maxSize - minSize + 1));
      for (let k = 0; k < size; k++) {
        const r = radius * Math.sqrt(rand()), a = rand() * Math.PI * 2;
        const offset = Math.min(far, Math.max(near, co + Math.sin(a) * r));
        out.push(plantOne(spec, layer, rand, cs + Math.cos(a) * r, side, offset));
      }
    }
  } else if (layer.arrangement === 'rows-across') {
    const spacing = layer.rowSpacingM ?? 8, gaps = layer.rowGaps ?? 0;
    const perRow = Math.max(1e-6, (band / spacing + 1) * (1 - gaps)), n = countFor(layer.perKm * cellKm / perRow, rand());
    for (let i = 0; i < n; i++) {
      const rs = from + rand() * PLAN_CELL_M, skew = (rand() - .5) * .25;
      for (let o = near + rand() * spacing * .5; o <= far; o += spacing * (.8 + rand() * .4)) {
        if (rand() < gaps) continue;
        out.push(plantOne(spec, layer, rand, rs + (o - near) * skew + (rand() - .5) * 1.5, side, o + (rand() - .5) * 1.5));
      }
    }
  } else {
    // A broken line along the road: runs of trees at one offset, some runs missing.
    const spacing = layer.rowSpacingM ?? 10, gaps = layer.rowGaps ?? 0;
    const full = (1000 / spacing) * (1 - gaps), presence = Math.min(1, layer.perKm / Math.max(1e-6, full));
    if (rand() >= presence) return;
    const offset = near + band * rand();
    for (let s = from + rand() * spacing; s < from + PLAN_CELL_M; s += spacing * (.85 + rand() * .3)) {
      if (rand() < gaps) continue;
      out.push(plantOne(spec, layer, rand, s, side, Math.min(far, Math.max(near, offset + (rand() - .5) * 2))));
    }
  }
}

/**
 * Every planned tree with fromM <= station < toM, both sides, before ground checks.
 * Deterministic: the result for a range is the union of the results for its pieces.
 */
export function planRoadsideTrees(spec: VegetationSpec, fromM: number, toM: number): PlannedTree[] {
  const out: PlannedTree[] = [], profileKeys = Object.keys(spec.profiles), salt=visualRouteSalt(spec.routeId);
  const first = Math.floor(fromM / PLAN_CELL_M) - 1, last = Math.floor(toM / PLAN_CELL_M) + 1;
  for (let cell = first; cell <= last; cell++) {
    if (cell < 0) continue;
    for (const side of [-1, 1] as const) {
      const key = profileKeyAt(spec, (cell + .5) * PLAN_CELL_M, side), profile = spec.profiles[key];
      if (!profile) continue;
      const cellTrees: PlannedTree[] = [];
      profile.layers.forEach((layer, i) => planLayerCell(spec, layer, i, cell, side, profileKeys.indexOf(key), cellTrees));
      if(!salt){
        for(const tree of cellTrees)if(tree.station>=fromM&&tree.station<toM)out.push(tree);
      }else for(let i=0;i<cellTrees.length;i++){
        const tree=cellTrees[i]!;
        if(tree.station<fromM||tree.station>=toM)continue;
        // Do not perturb the physical PRNG stream, heights, crown or trunk
        // dimensions. The yaw drives the forest renderer's form and mirror
        // selection as well as the fallback cards, and never the collider.
        out.push({...tree,yaw:(tree.yaw+(hash(salt,cell,side,i)/4294967296)*Math.PI*2)%(Math.PI*2)});
      }
    }
  }
  return out;
}

/** Planned trees per kilometre on one side over a range, before ground checks. */
export function plannedDensity(spec: VegetationSpec, fromM: number, toM: number, side: -1 | 1) {
  return planRoadsideTrees(spec, fromM, toM).filter(t => t.side === side).length / ((toM - fromM) / 1000);
}
