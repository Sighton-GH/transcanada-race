import type { WorldRouteSection } from './route';
import { fraserRoute, portals } from './generated/canyon-tunnels';
/**
 * Tunnel linings for undivided Highway 1 legs (RoutePackage.undivided), such as the seven
 * Fraser Canyon tunnels between Yale and Boston Bar. The source data marks the tunnel
 * stations only; the cross-section is modelled on a two-lane highway tunnel: vertical walls
 * at the paved edge rising 4.6 m, a semi-elliptic crown 7.2 m above the pavement, and a
 * concrete portal frame at each true portal. The builder (scripts/hwy1/build-leg.mjs) closes
 * the terrain over the tunnel at least TUNNEL_COVER_M above the pavement, so the lining sits
 * inside the hillside. Lining faces have both windings, so they collide from either side.
 */
import { UNDIVIDED_SHOULDER_M } from './carriageway';
import { passRoute, sheds } from './generated/active-inventory';

export const TUNNEL_WALL_M = 4.6;
export const TUNNEL_CROWN_M = 7.2;
/** Lowest terrain over a tunnel, metres above the pavement (scripts/hwy1/build-leg.mjs). */
export const TUNNEL_COVER_M = 8.7;
/** Portal frame: margin around the opening, metres. */
export const PORTAL_MARGIN_M = 2.6;
/** The portal stands in the hillside as a concrete box this deep, its walls this high above the pavement. */
export const PORTAL_BOX_M = 6;
export const PORTAL_TOP_M = TUNNEL_CROWN_M + PORTAL_MARGIN_M + .4;
const ARCH_SEGMENTS = 8;

/** Lined two-way stretches of a route: from the first to the last station marked tunnel (the
 * builder closes the terrain over exactly those stations). Covered stretches of divided highway
 * have a bore for each direction instead (highway-structures.ts). */
const spansByRoute = new WeakMap<object, Array<[number, number]>>();
export function tunnelSpans(route: { sections?: readonly WorldRouteSection[]; id?: string; points: ReadonlyArray<{ chainage: number; structure?: string }>; undividedAt?: (chainage: number) => boolean; undivided?: boolean }): ReadonlyArray<readonly [number, number]> {
  let spans = spansByRoute.get(route);
  if (!spans) {
    // Lighting and physics use the joined route, while geometry is streamed
    // per leg. Share exactly the same single-bore intervals between them.
    if (route.sections?.length) {
      spans = [];
      for (const section of route.sections) {
        if (!section.route.undivided) continue;
        // The joined light and camera queries still need the shadow under
        // the shed roof. Only the streamed leg omits the closed lining.
        if (section.route.id === passRoute) {
          for (const d of sheds) spans.push([d.from + section.offsetM,d.to + section.offsetM]);
          continue;
        }
        for (const [a,b] of tunnelSpans(section.route)) {
          const from = Math.max(section.startM, a + section.offsetM);
          const to = Math.min(section.endM, b + section.offsetM);
          if (from < to) spans.push([from,to]);
        }
      }
      spansByRoute.set(route, spans);
      return spans;
    }
    spans = [];
    let open: [number, number] | undefined;
    for (const p of route.points) {
      if (p.structure === 'tunnel') { if (open) open[1] = p.chainage; else spans.push(open = [p.chainage, p.chainage]); } else open = undefined;
    }
    if (route.undivided) spans = spans.filter(([a, b]) => route.undividedAt!((a + b) / 2));
    if (route.id === passRoute) spans = spans.filter(([a,b]) => !sheds.some(d => d.from < b && d.to > a));
    if (route.id === fraserRoute) spans = portals.map(p => [p.from,p.to]);
    spansByRoute.set(route, spans);
  }
  return spans;
}
/** Share of a lined span that has to be flagged `tunnel` on the route's stations for the world to
 * treat the bore as a tunnel (scripts/audit-highway.mjs). */
export const TUNNEL_STRUCTURE_COVERAGE = .7;
export interface TunnelStructureGap { from: number; to: number; covered: number; samples: number }
/** A route as far as the structure flags go: the stations, and what they report at a chainage. */
export interface StructureSource {
  points: ReadonlyArray<{ chainage: number; structure?: string }>;
  length: number;
  sample(chainage: number): { structure?: string };
  id?: string;
  undivided?: boolean;
  undividedAt?: (chainage: number) => boolean;
  sections?: readonly WorldRouteSection[];
}
/** Lined spans whose station flags stop short of the lining. The lining, the corridor grading and
 * the tunnel crown read the lined span, while the terrain cover (scripts/hwy1/build-leg.mjs), road
 * signs, scenes, rock pieces and passing zones read the station structure: where the two disagree
 * the bore is lined but drawn and treated as open road. */
export function tunnelStructureGaps(route: StructureSource, spans: ReadonlyArray<readonly [number, number]> = tunnelSpans(route), coverage = TUNNEL_STRUCTURE_COVERAGE): TunnelStructureGap[] {
  const gaps: TunnelStructureGap[] = [];
  for (const [a, b] of spans) {
    let samples = 0, covered = 0;
    for (let s = a + .5; s < b; s += 5) { samples++; if (route.sample(s).structure === 'tunnel') covered++; }
    if (samples && covered / samples < coverage) gaps.push({ from: a, to: b, covered: covered / samples, samples });
  }
  return gaps;
}

/** The lined span holding `chainage` (half a metre of tolerance for projections). */
export function tunnelSpanAt(spans: ReadonlyArray<readonly [number, number]>, chainage: number): readonly [number, number] | undefined {
  return spans.find(([a, b]) => chainage >= a - .5 && chainage <= b + .5);
}

/** Cross-section from the left foot to the right foot: [lateral from centre, height above pavement]. */
export function tunnelProfile(halfSpanM: number): Array<[number, number]> {
  const out: Array<[number, number]> = [[-halfSpanM, -.3], [-halfSpanM, TUNNEL_WALL_M]];
  for (let k = 1; k < ARCH_SEGMENTS; k++) {
    const angle = Math.PI * (1 - k / ARCH_SEGMENTS);
    out.push([halfSpanM * Math.cos(angle), TUNNEL_WALL_M + (TUNNEL_CROWN_M - TUNNEL_WALL_M) * Math.sin(angle)]);
  }
  out.push([halfSpanM, TUNNEL_WALL_M], [halfSpanM, -.3]);
  return out;
}

/** The portal frame's outline around each profile point (same order). */
function portalOutline(halfSpanM: number, profile: ReadonlyArray<[number, number]>): Array<[number, number]> {
  const outer = halfSpanM + PORTAL_MARGIN_M, rise = TUNNEL_CROWN_M + PORTAL_MARGIN_M - TUNNEL_WALL_M;
  return profile.map(([l, h]) => [l * outer / halfSpanM, h <= TUNNEL_WALL_M ? h : TUNNEL_WALL_M + (h - TUNNEL_WALL_M) * rise / (TUNNEL_CROWN_M - TUNNEL_WALL_M)]);
}

/** Half the width of the portal's box, from the pavement centre of a road of this width. */
export function portalHalfWidth(roadWidthM: number): number { return roadWidthM / 2 + UNDIVIDED_SHOULDER_M + PORTAL_MARGIN_M; }

export interface LiningRow {
  chainage: number;
  /** Pavement centre (tile-anchored), right-of-travel unit vector, half the lined span. */
  centre: readonly [number, number, number];
  right: readonly [number, number];
  halfSpanM: number;
  /** Portal at this row: -1 the tunnel starts here (portal faces backwards), +1 it ends here. */
  portal?: -1 | 1;
}

/** Append lining strips and portal frames for consecutive tunnel rows (runs split by gaps). */
export function appendTunnelLining(rows: readonly LiningRow[], positions: number[], uvs: number[], indices: number[]): number {
  let faces = 0;
  const point = (row: LiningRow, [l, h]: readonly [number, number]): number[] =>
    [row.centre[0] + row.right[0] * l, row.centre[1] + h, row.centre[2] + row.right[1] * l];
  const strip = (a: number[][], b: number[][], va: number, vb: number, us: number[]) => {
    for (let winding = 0; winding < 2; winding++) {
      const base = positions.length / 3;
      for (let k = 0; k < a.length; k++) { positions.push(...a[k]!, ...b[k]!); uvs.push(us[k]!, va, us[k]!, vb); }
      for (let k = 1; k < a.length; k++) {
        const p0 = base + (k - 1) * 2, p1 = p0 + 1, q0 = base + k * 2, q1 = q0 + 1;
        if (winding === 0) indices.push(p0, q0, p1, p1, q0, q1); else indices.push(p0, p1, q0, p1, q1, q0);
        faces += 2;
      }
    }
  };
  const along = (profile: ReadonlyArray<[number, number]>) => {
    const us = [0];
    for (let k = 1; k < profile.length; k++) us.push(us[k - 1]! + Math.hypot(profile[k]![0] - profile[k - 1]![0], profile[k]![1] - profile[k - 1]![1]));
    return us;
  };
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]!, previous = rows[i - 1], profile = tunnelProfile(row.halfSpanM);
    if (previous && row.chainage - previous.chainage < 30) {
      const before = tunnelProfile(previous.halfSpanM);
      strip(before.map(p => point(previous, p)), profile.map(p => point(row, p)), previous.chainage / 3, row.chainage / 3, along(profile).map(u => u / 3));
    }
    if (!row.portal) continue;
    const outline = portalOutline(row.halfSpanM, profile);
    strip(profile.map(p => point(row, p)), outline.map(p => point(row, p)), 0, PORTAL_MARGIN_M / 3, along(profile).map(u => u / 3));
    // The headwall from the frame out to the box's corners, and the box's sides and top back into the hillside.
    const outer = row.halfSpanM + PORTAL_MARGIN_M, corner = (l: number, h: number): [number, number] => {
      const top = h - TUNNEL_WALL_M, scale = Math.min(outer / Math.max(1e-6, Math.abs(l)), top > 0 ? (PORTAL_TOP_M - TUNNEL_WALL_M) / top : Infinity);
      return h <= TUNNEL_WALL_M ? [Math.sign(l) * outer, h] : [l * scale, TUNNEL_WALL_M + top * scale];
    };
    const rim: Array<[number, number]> = [], inner: Array<[number, number]> = [];
    outline.forEach(([l, h], k) => {
      const at = corner(l, h), before = rim.at(-1);
      // Keep the box's own corner where the rim turns from a side to the top.
      if (before && (Math.abs(before[0]) > outer - 1e-6) !== (Math.abs(at[0]) > outer - 1e-6)) { const side = Math.abs(before[0]) > outer - 1e-6 ? before[0] : at[0]; rim.push([Math.sign(side) * outer, PORTAL_TOP_M]); inner.push(outline[k]!); }
      rim.push(at); inner.push([l, h]);
    });
    strip(inner.map(p => point(row, p)), rim.map(p => point(row, p)), 0, 1, along(rim).map(u => u / 3));
    const into = [row.right[1] * row.portal, -row.right[0] * row.portal] as const, back = (p: number[]) => [p[0]! + into[0] * (PORTAL_BOX_M + .15), p[1]!, p[2]! + into[1] * (PORTAL_BOX_M + .15)];
    const walls: Array<[number, number]> = [[-outer, -1], [-outer, PORTAL_TOP_M], [outer, PORTAL_TOP_M], [outer, -1]];
    strip(walls.map(p => point(row, p)), walls.map(p => back(point(row, p))), 0, PORTAL_BOX_M / 3, along(walls).map(u => u / 3));
    for(const sign of [-1,1]){
      const foot=[point(row,[sign*row.halfSpanM,-.3]),point(row,[sign*outer,-1])];
      strip(foot,foot.map(back),0,PORTAL_BOX_M/3,[0,1]);
    }
    // Its back, round the lining, where the ground is cut away.
    strip(profile.map(p => back(point(row, p))), outline.map(p => back(point(row, p))), 0, PORTAL_MARGIN_M / 3, along(profile).map(u => u / 3));
    strip(inner.map(p => back(point(row, p))), rim.map(p => back(point(row, p))), 0, 1, along(rim).map(u => u / 3));
  }
  return faces;
}
