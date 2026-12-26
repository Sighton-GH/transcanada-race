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

/** Lined stretches of a route: from its first to its last station marked tunnel (the
 * builder closes the terrain over exactly those stations). */
const spansByRoute = new WeakMap<object, Array<[number, number]>>();
interface TunnelRoute { points: ReadonlyArray<{ chainage: number; structure?: string }>; /** The baked line of the race road (road-line.ts), read instead of `points`. */ line?: { count: number; chainage: ArrayLike<number>; structureOf(i: number): string | undefined } | null; data?: { corridor?: unknown; dividedSpans?: ReadonlyArray<readonly [number, number]> } }
/** Whether a tunnel is a twin box over both carriageways (highway-structures.ts) and not a lined bore:
 * beyond Banff, one in a divided span (the Louis-H.-La Fontaine Tunnel). */
const twin = (route: TunnelRoute, [from, to]: readonly [number, number]) => route.data?.corridor !== undefined && !!route.data.dividedSpans?.some(([a, b]) => from >= a && to <= b);
export function tunnelSpans(route: TunnelRoute): ReadonlyArray<readonly [number, number]> {
  let spans = spansByRoute.get(route);
  if (!spans) {
    spans = stationsInTunnel(route).filter(span => !twin(route, span));
    spansByRoute.set(route, spans);
  }
  return spans;
}
function stationsInTunnel(route: TunnelRoute): Array<[number, number]> {
  const spans: Array<[number, number]> = [];
  let open: [number, number] | undefined;
  const next = (chainage: number, structure: string | undefined) => {
    if (structure === 'tunnel') { if (open) open[1] = chainage; else spans.push(open = [chainage, chainage]); } else open = undefined;
  };
  if (route.line) for (let i = 0; i < route.line.count; i++) next(route.line.chainage[i]!, route.line.structureOf(i));
  else for (const p of route.points) next(p.chainage, p.structure);
  return spans;
}
/** The twin-box tunnels of a section beyond Banff. */
export function twinTunnelSpans(route: TunnelRoute): Array<[number, number]> { return stationsInTunnel(route).filter(span => twin(route, span)); }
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
    // Its back, round the lining, where the ground is cut away.
    strip(profile.map(p => back(point(row, p))), outline.map(p => back(point(row, p))), 0, PORTAL_MARGIN_M / 3, along(profile).map(u => u / 3));
    strip(inner.map(p => back(point(row, p))), rim.map(p => back(point(row, p))), 0, 1, along(rim).map(u => u / 3));
  }
  return faces;
}
