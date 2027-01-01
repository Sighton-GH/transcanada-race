/**
 * Steel barriers in a grass median, as BC builds them (modelled dimensions):
 *
 * - High-tension cable barrier: three steel wire ropes on slender posts about 0.85 m tall,
 *   the ropes about 0.53, 0.64 and 0.75 m above the ground, posts every 5 m.
 * - W-beam guardrail (double-sided in a median): a corrugated steel rail 0.31 m deep with its
 *   top about 0.79 m above the ground, on posts every 2 m.
 *
 * The geometry goes in the corridor's `rail` surface (galvanised steel, collides). Every face
 * has both windings with its own vertices, like the concrete barrier, so it collides from
 * either side and lights the same from both. Ropes are drawn 5 cm thick so they still read
 * at a distance; the real ropes are about 19 mm.
 */
export interface RailRow {
  chainage: number;
  /** Ground point on the barrier's line (tile-local). */
  base: readonly [number, number, number];
  /** Unit horizontal direction across the road (either way). */
  across: readonly [number, number];
}
export type MedianRailKind = 'cable' | 'w-beam';
export type RailKind = MedianRailKind | 'bridge-cap';
/** Visually modeled rectangular galvanized cap rail on a concrete parapet. */
export const BRIDGE_CAP = Object.freeze({heightM:.28,depthM:.075,spacingM:2.5,postSizeM:.07});

export const CABLE_HEIGHTS_M = [.53, .64, .75] as const;
export const CABLE_THICKNESS_M = .05;
export const CABLE_POST = Object.freeze({ heightM: .85, sizeM: .09, spacingM: 5 });
export const W_BEAM = Object.freeze({ bottomM: .48, topM: .79, depthM: .2, spacingM: 2, postHeightM: .75, postSizeM: .15 });

/** Appends one continuous run of rail along `rows` (sorted by chainage). */
export function appendRailRun(kind: RailKind, rows: readonly RailRow[], positions: number[], uvs: number[], indices: number[], solid?: number[]): void {
  for (const _ of railRunSteps(kind, rows, positions, uvs, indices, solid)) { /* Drain for synchronous callers. */ }
}

/** Appends the same rail in bounded groups of posts and band sections. `solid` gets the faces that cars meet: a smooth wall as high and as wide as the rail, for a car's nose slips under the beam itself and stops dead at a post. */
export interface RailContinuity {readonly preceding?:boolean;readonly following?:boolean}
export function* railRunSteps(kind: RailKind, rows: readonly RailRow[], positions: number[], uvs: number[], indices: number[], solid?: number[],continuity:RailContinuity={}): Generator<void, void> {
  if (rows.length < 2) return;
  const quad = (a: readonly number[], b: readonly number[], c: readonly number[], d: readonly number[], u0: number, u1: number) => {
    for (let winding = 0; winding < 2; winding++) {
      const n = positions.length / 3;
      positions.push(...a, ...b, ...c, ...d);
      uvs.push(0, u0, 1, u0, 1, u1, 0, u1);
      if (winding === 0) indices.push(n, n + 1, n + 3, n + 1, n + 2, n + 3); else indices.push(n, n + 3, n + 1, n + 1, n + 3, n + 2);
    }
  };
  const lift = (p: readonly number[], across: readonly [number, number], offset: number, up: number) => [p[0]! + across[0] * offset, p[1]! + up, p[2]! + across[1] * offset];
  // Rails or ropes: a closed tube of four faces between consecutive rows.
  function* band(bottom: number, top: number, half: number, centre = 0) {
    for (let i = 1; i < rows.length; i++) {
      if (i % 64 === 0) yield;
      const p = rows[i - 1]!, q = rows[i]!;
      const ring = (r: RailRow) => [lift(r.base, r.across, centre - half, bottom), lift(r.base, r.across, centre - half, top), lift(r.base, r.across, centre + half, top), lift(r.base, r.across, centre + half, bottom)];
      const a = ring(p), b = ring(q);
      if(i===1&&!continuity.preceding)quad(a[3],a[2],a[1],a[0],0,1);
      if(i===rows.length-1&&!continuity.following)quad(b[0],b[1],b[2],b[3],0,1);
      for (let f = 0; f < 4; f++) quad(a[f]!, a[(f + 1) % 4]!, b[(f + 1) % 4]!, b[f]!, p.chainage, q.chainage);
    }
  }
  // Posts at a fixed spacing along the run, interpolated between rows.
  function* posts(spacing: number, height: number, size: number) {
    const first = Math.ceil((rows[0]!.chainage-1e-6) / spacing) * spacing;
    let j = 1, count = 0;
    const start=rows[0]!.chainage,end=rows.at(-1)!.chainage;
    const stations:number[]=[];
    // A tile boundary is not a rail terminal. The global spacing
    // continues through it, and the following tile owns any lattice post
    // exactly on the boundary. Only true run ends add terminal posts.
    for(let s=first;s<=end+1e-6&&(!continuity.following||s<end-1e-6);s+=spacing)stations.push(Math.max(start,Math.min(end,s)));
    if(!continuity.preceding&&(!stations.length||stations[0]!-start>size))stations.unshift(start);
    if(!continuity.following&&(!stations.length||end-stations.at(-1)!>size))stations.push(end);
    for (const s of stations) {
      if (++count % 64 === 0) yield;
      while (j < rows.length - 1 && rows[j]!.chainage < s) j++;
      const p = rows[j - 1]!, q = rows[j]!, t = Math.max(0, Math.min(1, (s - p.chainage) / Math.max(1e-6, q.chainage - p.chainage)));
      const base = [0, 1, 2].map(k => p.base[k]! + (q.base[k]! - p.base[k]!) * t);
      const ax=p.across[0]+(q.across[0]-p.across[0])*t,az=p.across[1]+(q.across[1]-p.across[1])*t,n=Math.hypot(ax,az);
      const across:readonly [number,number]=n>1e-6?[ax/n,az/n]:p.across,along: [number, number] = [-across[1], across[0]], h = size / 2;
      const corner = (x: number, z: number, y: number) => [base[0]! + across[0] * x + along[0] * z, base[1]! + y, base[2]! + across[1] * x + along[1] * z];
      quad(corner(-h,-h,height),corner(h,-h,height),corner(h,h,height),corner(-h,h,height),0,size);
      const ring = [[-h, -h], [h, -h], [h, h], [-h, h]] as const;
      for (let f = 0; f < 4; f++) {
        const [x0, z0] = ring[f]!, [x1, z1] = ring[(f + 1) % 4]!;
        quad(corner(x0, z0, height), corner(x1, z1, height), corner(x1, z1, -.3), corner(x0, z0, -.3), 0, height);
      }
    }
  }
  if (solid) {
    const half = kind === 'bridge-cap' ? BRIDGE_CAP.depthM/2 : kind === 'cable' ? CABLE_POST.sizeM / 2 : W_BEAM.postSizeM / 2 + W_BEAM.depthM / 2 + .02, top = kind === 'bridge-cap' ? BRIDGE_CAP.heightM : kind === 'cable' ? CABLE_POST.heightM : W_BEAM.topM, first = positions.length / 3;
    for (const row of rows) { positions.push(...lift(row.base, row.across, -half, -.3), ...lift(row.base, row.across, -half, top), ...lift(row.base, row.across, half, top), ...lift(row.base, row.across, half, -.3)); uvs.push(0, row.chainage, 0, row.chainage, 0, row.chainage, 0, row.chainage); }
    for (let i = 1; i < rows.length; i++) for (let f = 0; f < 3; f++) { const a = first + (i - 1) * 4 + f, b = a + 4; solid.push(a, b, a + 1, a + 1, b, b + 1); }
    for (const end of [...(continuity.preceding?[]:[first]),...(continuity.following?[]:[first+(rows.length-1)*4])]) solid.push(end, end + 1, end + 2, end, end + 2, end + 3);
    yield;
  }
  if (kind === 'bridge-cap') {
    yield* posts(BRIDGE_CAP.spacingM,BRIDGE_CAP.heightM,BRIDGE_CAP.postSizeM);
    yield* band(BRIDGE_CAP.heightM-.06,BRIDGE_CAP.heightM,BRIDGE_CAP.depthM/2);
  } else if (kind === 'cable') {
    yield* posts(CABLE_POST.spacingM, CABLE_POST.heightM, CABLE_POST.sizeM);
    for (const h of CABLE_HEIGHTS_M) yield* band(h - CABLE_THICKNESS_M / 2, h + CABLE_THICKNESS_M / 2, CABLE_THICKNESS_M / 2);
  } else {
    yield* posts(W_BEAM.spacingM, W_BEAM.postHeightM, W_BEAM.postSizeM);
    // Double-sided: a beam (shown 4 cm thick) on blockouts each side of the posts.
    const out = W_BEAM.postSizeM / 2 + W_BEAM.depthM / 2;
    for (const side of [-1, 1]) yield* band(W_BEAM.bottomM, W_BEAM.topM, .02, side * out);
  }
}
