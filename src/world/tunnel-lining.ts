/**
 * Tunnel linings for undivided Highway 1 legs (RoutePackage.undivided), such as the seven
 * Fraser Canyon tunnels between Yale and Boston Bar. The source data marks the tunnel
 * stations only; the cross-section is modelled on a two-lane highway tunnel: vertical walls
 * at the paved edge rising 4.6 m, a semi-elliptic crown 7.2 m above the pavement, and a
 * concrete portal frame at each true portal. The builder (scripts/hwy1/build-leg.mjs) closes
 * the terrain over the tunnel at least TUNNEL_COVER_M above the pavement, so the lining sits
 * inside the hillside. Lining faces have both windings, so they collide from either side.
 */
export const TUNNEL_WALL_M = 4.6;
export const TUNNEL_CROWN_M = 7.2;
/** Lowest terrain over a tunnel, metres above the pavement (scripts/hwy1/build-leg.mjs). */
export const TUNNEL_COVER_M = 8.7;
/** Portal frame: margin around the opening, metres. */
export const PORTAL_MARGIN_M = 2.6;
const ARCH_SEGMENTS = 8;

/** Lined stretches of a route: from its first to its last station marked tunnel (the
 * builder closes the terrain over exactly those stations). */
const spansByRoute = new WeakMap<object, Array<[number, number]>>();
export function tunnelSpans(route: { points: ReadonlyArray<{ chainage: number; structure?: string }> }): ReadonlyArray<readonly [number, number]> {
  let spans = spansByRoute.get(route);
  if (!spans) {
    spans = [];
    let open: [number, number] | undefined;
    for (const p of route.points) {
      if (p.structure === 'tunnel') { if (open) open[1] = p.chainage; else spans.push(open = [p.chainage, p.chainage]); } else open = undefined;
    }
    spansByRoute.set(route, spans);
  }
  return spans;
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
    if (row.portal) strip(profile.map(p => point(row, p)), portalOutline(row.halfSpanM, profile).map(p => point(row, p)), 0, PORTAL_MARGIN_M / 3, along(profile).map(u => u / 3));
  }
  return faces;
}
