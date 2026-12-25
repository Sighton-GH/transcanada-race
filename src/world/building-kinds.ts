/**
 * What kind of building a mapped footprint is drawn as (docs/TOWN-BUILDINGS.md).
 *
 * The footprint, its position and its measured or mapped height come from the sources. The kind
 * is chosen from the OpenStreetMap use where it is tagged, else from the mapped land use, the
 * footprint's size and shape and the height; the same building always gets the same answer.
 * Heights are only corrected where the source cannot be a roof height of that kind (NRCan's
 * maximum can be a tree branch or chimney) or is a default rather than a measurement.
 */

/** The words scripts/osm/build-roadside.mjs `buildingUse` writes. */
export const BUILDING_USES = ['house', 'terrace', 'mobile', 'apartments', 'garage', 'shed', 'barn', 'farm', 'greenhouse', 'industrial', 'office', 'civic',
  'retail', 'commercial', 'hotel', 'motel', 'church', 'tank', 'canopy'] as const;

export type BuildingKind = 'house' | 'townhouse' | 'mobile' | 'garage' | 'shed' | 'apartment' | 'tower' | 'retail' | 'bigbox' | 'warehouse' | 'office'
  | 'motel' | 'hotel' | 'civic' | 'church' | 'barn' | 'farmshed' | 'greenhouse' | 'canopy' | 'tank';

export interface FootprintShape {
  areaM2: number;
  /** The tightest rectangle around the footprint: centre, unit direction of its long side, half length and half width. */
  cx: number; cz: number; ux: number; uz: number; halfLengthM: number; halfWidthM: number;
  /** Share of that rectangle the footprint covers. */
  fill: number;
}
type Point = { readonly x: number; readonly z: number };

/** Area and tightest rectangle (over the footprint's own edge directions) of a footprint. */
export function footprintShape(ring: readonly Point[]): FootprintShape {
  let area2 = 0;
  const n = ring.length;
  for (let i = 0; i < n; i++) { const a = ring[i]!, b = ring[(i + 1) % n]!; area2 += a.x * b.z - b.x * a.z; }
  const areaM2 = Math.abs(area2) / 2;
  let best = Infinity, out: FootprintShape = { areaM2, cx: ring[0]!.x, cz: ring[0]!.z, ux: 1, uz: 0, halfLengthM: .5, halfWidthM: .5, fill: 1 };
  // Skip edges too short to give a direction, unless the footprint has nothing else (a round tank).
  let longest = 0;
  for (let i = 0; i < n; i++) { const a = ring[i]!, b = ring[(i + 1) % n]!; longest = Math.max(longest, Math.hypot(b.x - a.x, b.z - a.z)); }
  for (let i = 0; i < n; i++) {
    const a = ring[i]!, b = ring[(i + 1) % n]!, length = Math.hypot(b.x - a.x, b.z - a.z);
    if (length < Math.min(1, longest * .5) || length < 1e-6) continue;
    const ux = (b.x - a.x) / length, uz = (b.z - a.z) / length;
    let l0 = Infinity, l1 = -Infinity, w0 = Infinity, w1 = -Infinity;
    for (const p of ring) {
      const l = (p.x - a.x) * ux + (p.z - a.z) * uz, w = (p.z - a.z) * ux - (p.x - a.x) * uz;
      if (l < l0) l0 = l; if (l > l1) l1 = l; if (w < w0) w0 = w; if (w > w1) w1 = w;
    }
    const size = (l1 - l0) * (w1 - w0);
    if (size >= best - 1e-6) continue;
    best = size;
    const l = (l0 + l1) / 2, w = (w0 + w1) / 2, cx = a.x + ux * l - uz * w, cz = a.z + uz * l + ux * w, across = w1 - w0 > l1 - l0;
    out = { areaM2, cx, cz, ux: across ? -uz : ux, uz: across ? ux : uz, halfLengthM: Math.max(l1 - l0, w1 - w0) / 2, halfWidthM: Math.max(.05, Math.min(l1 - l0, w1 - w0) / 2), fill: size > 0 ? Math.min(1, areaM2 / size) : 1 };
  }
  return out;
}

/** A number 0..1 fixed by a building's id and a salt (FNV-1a), so its look never changes between visits. */
export function buildingRandom(id: string, salt = 0): number {
  let h = (2166136261 ^ Math.imul(salt + 1, 0x9e3779b1)) >>> 0;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619) >>> 0;
  h ^= h >>> 15; h = Math.imul(h, 0x85ebca6b) >>> 0; h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35) >>> 0; h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

export interface BuildingHints { id: string; heightM: number; use?: string; land?: string; modelledHeight?: boolean }

export function buildingKind(b: BuildingHints, shape: FootprintShape): BuildingKind {
  const { areaM2: area } = shape, pick = buildingRandom(b.id, 1), long = shape.halfLengthM / shape.halfWidthM;
  const measured = !b.modelledHeight, tall = measured && b.heightM > 21 && area > 260 && area < 3000;
  switch (b.use) {
    case 'house': return area > 620 ? 'apartment' : 'house';
    case 'terrace': return 'townhouse';
    case 'mobile': return 'mobile';
    case 'apartments': return tall ? 'tower' : area < 170 ? 'townhouse' : 'apartment';
    case 'garage': return area > 160 ? 'warehouse' : 'garage';
    case 'shed': return area > 120 ? 'warehouse' : 'shed';
    case 'barn': return 'barn';
    case 'farm': return 'farmshed';
    case 'greenhouse': return 'greenhouse';
    case 'industrial': return 'warehouse';
    case 'office': return tall ? 'tower' : 'office';
    case 'civic': return 'civic';
    case 'retail': return area > 1500 ? 'bigbox' : 'retail';
    case 'commercial': return area > 2200 ? 'bigbox' : tall ? 'tower' : area > 600 && pick < .35 ? 'warehouse' : area > 350 && pick > .8 ? 'office' : 'retail';
    case 'hotel': return tall ? 'tower' : 'hotel';
    case 'motel': return 'motel';
    case 'church': return 'church';
    case 'tank': return 'tank';
    case 'canopy': return 'canopy';
    default:
  }
  if (area < 26) return 'shed';
  if (area < 58) return shape.fill > .8 ? 'garage' : 'shed';
  if (b.land === 'built') {
    if (tall) return 'tower';
    if (area < 170) return pick < .55 ? 'retail' : 'warehouse';
    if (measured && b.heightM > 10.5 && area < 2500 && pick < .5) return 'office';
    if (area > 1800) return pick < .45 ? 'bigbox' : 'warehouse';
    return pick < .5 ? 'retail' : 'warehouse';
  }
  if (b.land === 'farmland') {
    if (area < 280 && !(long > 3)) return pick < .72 ? 'house' : 'barn';
    if (long > 3 || area > 900) return 'farmshed';
    return pick < .6 ? 'barn' : 'farmshed';
  }
  // A single- or double-wide home on its own narrow footprint.
  if (long > 3.2 && shape.halfWidthM < 2.9 && area < 130) return 'mobile';
  if (area < 360) return 'house';
  if (tall) return 'tower';
  if (area < 700) return long > 2.1 ? 'townhouse' : measured && b.heightM > 11 ? 'apartment' : b.land === 'residential' || measured && b.heightM > 6 ? 'house' : 'retail';
  if (b.land === 'residential') return measured && b.heightM < 7 || area > 3000 ? 'civic' : 'apartment';
  if (measured && b.heightM > 9 && area < 2600 && pick < .5) return 'apartment';
  return area > 1800 && pick < .4 ? 'bigbox' : 'warehouse';
}

/** Lowest and highest believable roof top of each kind above its lowest ground, metres. */
const HEIGHTS: Readonly<Record<BuildingKind, readonly [number, number]>> = {
  house: [4.6, 10.2], townhouse: [6.8, 11.5], mobile: [3.5, 4.2], garage: [3.2, 5], shed: [2.5, 3.8], apartment: [7, 21], tower: [18, 60], retail: [4.8, 9], bigbox: [7, 12],
  warehouse: [4.8, 14], office: [6.5, 24], motel: [4, 8], hotel: [7, 24], civic: [4.8, 13], church: [6, 14], barn: [5.5, 11.5], farmshed: [4, 8.5], greenhouse: [3.5, 6], canopy: [3.2, 5.4], tank: [4, 18],
};

/** Roof height above the lowest ground a building of this kind is drawn at. */
export function plausibleHeightM(b: BuildingHints, kind: BuildingKind, shape: FootprintShape): number {
  const [low, high] = HEIGHTS[kind], pick = buildingRandom(b.id, 2);
  let h = b.heightM;
  if (b.modelledHeight) switch (kind) {
    // A default height says nothing about storeys: spread them as streets of that kind have them.
    case 'house': h = shape.areaM2 < 85 ? 4.9 : pick < .45 ? 5.1 + pick : 7.4 + pick; break;
    case 'apartment': h = 10.5 + 3 * Math.floor(pick * 2.6); break;
    case 'townhouse': h = 8 + pick * 1.6; break;
    case 'hotel': h = 10 + 3 * Math.floor(pick * 2.5); break;
    case 'motel': h = pick < .5 ? 4.6 : 7.2; break;
    case 'office': h = 7.4 + 3.6 * Math.floor(pick * 2.4); break;
    case 'warehouse': h = 5.6 + Math.min(4, shape.halfWidthM * .18) + pick; break;
    case 'bigbox': h = 7.6 + pick * 1.8; break;
    default:
  }
  if (kind === 'house' && shape.areaM2 < 75) return Math.min(7, Math.max(low, h));
  return Math.min(high, Math.max(low, h));
}

export function insideRing(ring: readonly Point[], x: number, z: number): boolean {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i]!, b = ring[j]!;
    if ((a.z > z) !== (b.z > z) && x < (b.x - a.x) * (z - a.z) / (b.z - a.z) + a.x) hit = !hit;
  }
  return hit;
}

/** Half the width of a canopy's posts, and where they stand (drawn and collided with at the same places). */
export const CANOPY_POST_M = .16;
export function canopyPosts(ring: readonly Point[], s: FootprintShape): Point[] {
  const out: Point[] = [], n = Math.max(1, Math.round(2 * s.halfLengthM / 8)), inset = Math.min(1.2, s.halfWidthM * .4, s.halfLengthM * .4);
  for (let i = 0; i <= n; i++) for (const side of s.halfWidthM < 1.6 ? [0] : [-1, 1]) {
    const l = (s.halfLengthM - inset) * (2 * i / n - 1), q = side * (s.halfWidthM - inset), p = { x: s.cx + s.ux * l - s.uz * q, z: s.cz + s.uz * l + s.ux * q };
    if (insideRing(ring, p.x, p.z)) out.push(p);
  }
  return out;
}
