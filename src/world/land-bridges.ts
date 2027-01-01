/**
 * Bridges of the streets beside the highway where the map carries one over a river: a deck from bank to bank with
 * parapets, on girders and concrete piers. The tile that holds a bridge's middle draws all of it.
 */
import { LAND_STEP_M } from './land-map';
import { FACE, type Rgb, type ThingBuilder, type ThingsInput } from './land-things';
import { CAR_REACH_M } from './solid-land';
import { walk, type Ground } from './land-wires';

const BANK_M = 40, STEP_M = 9, PIER_M = 36, DECK_M = .5, GIRDER_M = 1.7, PARAPET_M = .95, PARAPET_WIDE_M = .35;
const ASPHALT: Rgb = [74, 74, 76], GRAVEL: Rgb = [140, 130, 114], CONCRETE: Rgb = [156, 152, 144], GIRDER: Rgb = [96, 100, 98];

export function layStreetBridges({ cells, bounds, anchor, beyondVerge }: ThingsInput, out: ThingBuilder, ground: Ground): void {
  for (const cell of cells) for (const [half10, gravel, flat] of cell.data.bridges ?? []) {
    const n = flat.length / 2, line = { x: new Float64Array(n), z: new Float64Array(n) }; let u = 0, v = 0;
    for (let k = 0; k < n; k++) { u += flat[k * 2]!; v += flat[k * 2 + 1]!; line.x[k] = cell.x + u * LAND_STEP_M; line.z[k] = cell.z + v * LAND_STEP_M; }
    const at = [...walk(line, STEP_M, 0)].map(p => ({ ...p, s: p.n * STEP_M })), before = at.at(-1); if (!before) continue;
    const rest = Math.hypot(line.x[n - 1]! - before.x, line.z[n - 1]! - before.z); if (rest > .5) at.push({ ...before, x: line.x[n - 1]!, z: line.z[n - 1]!, s: before.s + rest });
    const middle = at[at.length >> 1]!; if (middle.x < bounds.x0 || middle.x >= bounds.x1 || middle.z < bounds.z0 || middle.z >= bounds.z1 || ground(middle.x, middle.z) === undefined) continue;
    // Straight between the banks. Where an end lies on the next tile, or right at this one's edge, where its ground hangs down, the bank goes on as it rose before; one far beyond is taken to be as high as the one here.
    const bank = (k: number, step: 1 | -1) => {
      const p = at[k]!, inner = (m: number) => ground(p.x + (step > 0 ? p.dx : -p.dx) * m, p.z + (step > 0 ? p.dz : -p.dz) * m), y = ground(p.x, p.z); let m = 3; while (m < BANK_M && inner(m) === undefined) m += 3;
      const near = inner(m), far = inner(m + 6); if (near === undefined || far === undefined) return y;
      const goesOn = near + Math.max(-1.5, Math.min(2.5, (near - far) * m / 6)); return y === undefined || m < 4 && y < goesOn - 1.2 && y < near - .5 ? goesOn : y;
    };
    const a = bank(0, 1), b = bank(at.length - 1, -1); if (a === undefined && b === undefined) continue;
    const from = a ?? b!, to = b ?? a!, length = at.at(-1)!.s, half = Math.max(2, half10 / 10), wide = half + PARAPET_WIDE_M, X = middle.x - anchor.x, Z = middle.z - anchor.z;
    const deck = at.map(p => ({ x: p.x - anchor.x, z: p.z - anchor.z, y: from + (to - from) * p.s / length + .06, dx: p.dx, dz: p.dz, s: p.s, bed: ground(p.x, p.z) }));
    // A bridge may reach an accessible street even when the tile-owning
    // midpoint is far away. Test its whole deck, with width/sample margin.
    const near = at.some(p => beyondVerge(p.x, p.z) < CAR_REACH_M + wide + STEP_M / 2);
    out.begin(X, Z, false, near);
    /** A beam along the whole deck between two offsets, its underside and top this far from the deck's surface. */
    const beam = (o0: number, o1: number, h0: number, h1: number, rgb: Rgb) => {
      const at = (p: (typeof deck)[number], off: number, h: number) => [p.x - p.dz * off, p.y + h, p.z + p.dx * off] as const;
      for (let k = 1; k < deck.length; k++) {
        const p = deck[k - 1]!, q = deck[k]!;
        for (const [f, g, h, i] of [[o0, h1, o1, h1], [o1, h1, o1, h0], [o1, h0, o0, h0], [o0, h0, o0, h1]] as const) out.face([at(p, f, g), at(p, h, i), at(q, h, i), at(q, f, g)], rgb);
      }
      const p = deck[0]!, q = deck.at(-1)!; out.face([at(p, o0, h0), at(p, o1, h0), at(p, o1, h1), at(p, o0, h1)], rgb); out.face([at(q, o0, h0), at(q, o0, h1), at(q, o1, h1), at(q, o1, h0)], rgb);
    };
    const elevated=out.overhang();
    beam(-half, half, -DECK_M, 0, gravel ? GRAVEL : ASPHALT); beam(-half * .7, half * .7, -DECK_M - GIRDER_M, -DECK_M, GIRDER);
    for (const side of [-1, 1]) beam(side * half - (side < 0 ? PARAPET_WIDE_M : 0), side * half + (side > 0 ? PARAPET_WIDE_M : 0), -DECK_M, PARAPET_M, CONCRETE);
    elevated();
    let pier = PIER_M * .5;
    for (let k = 1; k < deck.length; k++) {
      const p = deck[k - 1]!, q = deck[k]!, l = Math.hypot(q.x - p.x, q.z - p.z); if (l < .5) continue;
      const angle = Math.atan2(q.z - p.z, q.x - p.x), c = Math.cos(angle), n = Math.sin(angle);
      // What stops a car stands level: short lengths follow a deck that climbs.
      for (let j = 0, m = Math.ceil(Math.max(l / 1.5, Math.abs(q.y - p.y) / .2)); near && j < m; j++) {
        const t = (j + .5) / m, x = p.x + (q.x - p.x) * t, y = p.y + (q.y - p.y) * t, z = p.z + (q.z - p.z) * t; out.solid(x, y - DECK_M - GIRDER_M, z, l / m / 2 + .02, wide, DECK_M + GIRDER_M, 0, angle);
        for (const side of [-1, 1]) { const off = side * (half + PARAPET_WIDE_M / 2); out.solid(x - off * n, y, z + off * c, l / m / 2 + .02, PARAPET_WIDE_M / 2, PARAPET_M, .1, angle); }
      }
      if (q.s < pier || q.s > length - 8) continue; pier = q.s + PIER_M;
      const under = q.y - DECK_M - GIRDER_M, foot = q.bed ?? under - 8; if (under - foot < 1.5) continue;
      // The centre can be high on a sloping bank while the wide pier's
      // outer foot hangs in air. Sample the actual footprint, and bury both
      // the visible foundation and its collider below its lowest ground.
      const halfWidth=half*.75, steps=Math.max(2,Math.ceil(halfWidth*2/1.5));let low=foot;
      for(const along of [-.8,0,.8])for(let i=0;i<=steps;i++){
        const off=halfWidth*(2*i/steps-1);
        const bed=ground(q.x+anchor.x+along*c-off*n,q.z+anchor.z+along*n+off*c);
        if(bed!==undefined)low=Math.min(low,bed);
      }
      const sink=Math.max(3,foot-low+.35);
      out.box(q.x, foot, q.z, 1.6, half * 1.5, under - foot, angle, CONCRETE, CONCRETE, FACE.plain, 0, 0, sink); if (near) out.solid(q.x, foot, q.z, .8, halfWidth, under - foot, sink, angle);
    }
  }
}
