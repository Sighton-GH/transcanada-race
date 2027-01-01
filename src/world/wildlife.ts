/**
 * Animals of the land beside the highway: wild ones where they live (docs/SURROUNDINGS.md) and cattle
 * and horses on the pastures. Placed in the tile worker, drawn by src/render/land-animals.ts. They graze,
 * wander a few steps and run from cars. They are a picture only: nothing hits them, scores them or saves them.
 */
import type { Vec3 } from './geodesy';
import { LAND, type Region } from './land-classes';
import { landHash as hash } from './land-map';
import { ThingBuilder, type LandThingPart, type Rgb, type ThingsInput } from './land-things';
import type { Ground } from './land-wires';

export const ANIMALS = ['deer', 'elk', 'elk-bull', 'bighorn', 'goat', 'black-bear', 'grizzly', 'coyote', 'cow-black', 'cow-red', 'horse', 'goose'] as const;
export type Animal = typeof ANIMALS[number];
export const POSES = ['graze', 'stand', 'stride-a', 'stride-b'] as const;
/** Points of the way an animal takes when it runs from the road, starting where it stands. */
export const FLIGHT_POINTS = 5;
/** Numbers kept for each animal: kind, a number of its own, then x, y, z of its flight points. */
export const ANIMAL_STRIDE = 2 + FLIGHT_POINTS * 3;

interface Build { /** Height of the back, length of the body, half width, metres. */ back: number; long: number; half: number; leg: number; coat: Rgb; under: Rgb; legs: Rgb; neck: Rgb; head: number; neckUp: number; horns?: 'antlers' | 'curl' | 'spikes'; rump?: Rgb; tail?: number; patches?: Rgb }
const BUILD: Readonly<Record<Animal, Build>> = {
  deer: { back: 1.02, long: 1.35, half: .2, leg: .055, coat: [132, 108, 84], under: [172, 154, 132], legs: [120, 98, 78], neck: [132, 110, 88], head: .3, neckUp: .55, rump: [214, 202, 184] },
  elk: { back: 1.42, long: 1.95, half: .3, leg: .08, coat: [170, 138, 98], under: [118, 92, 68], legs: [88, 66, 48], neck: [92, 66, 46], head: .42, neckUp: .7, rump: [218, 194, 150] },
  'elk-bull': { back: 1.52, long: 2.1, half: .33, leg: .09, coat: [176, 146, 104], under: [112, 86, 62], legs: [82, 60, 44], neck: [78, 56, 40], head: .46, neckUp: .75, rump: [222, 198, 154], horns: 'antlers' },
  bighorn: { back: .98, long: 1.35, half: .26, leg: .065, coat: [134, 108, 82], under: [198, 184, 162], legs: [104, 84, 66], neck: [130, 104, 80], head: .3, neckUp: .34, rump: [226, 218, 200], horns: 'curl' },
  goat: { back: .98, long: 1.25, half: .3, leg: .075, coat: [198, 192, 174], under: [182, 176, 158], legs: [186, 179, 160], neck: [200, 194, 176], head: .3, neckUp: .28, horns: 'spikes' },
  'black-bear': { back: .88, long: 1.4, half: .34, leg: .13, coat: [30, 27, 26], under: [26, 24, 23], legs: [28, 25, 24], neck: [34, 30, 28], head: .32, neckUp: .1 },
  grizzly: { back: 1.08, long: 1.75, half: .4, leg: .16, coat: [108, 80, 54], under: [82, 60, 42], legs: [66, 48, 36], neck: [124, 94, 64], head: .38, neckUp: .12 },
  coyote: { back: .58, long: .82, half: .12, leg: .035, coat: [150, 130, 104], under: [184, 170, 146], legs: [156, 124, 90], neck: [152, 128, 100], head: .22, neckUp: .16, tail: .4 },
  'cow-black': { back: 1.4, long: 1.95, half: .37, leg: .1, coat: [34, 32, 32], under: [30, 28, 28], legs: [32, 30, 30], neck: [34, 32, 32], head: .46, neckUp: .14, tail: .7 },
  'cow-red': { back: 1.4, long: 1.95, half: .37, leg: .1, coat: [100, 62, 46], under: [128, 96, 80], legs: [128, 96, 80], neck: [102, 64, 48], head: .46, neckUp: .14, tail: .7, patches: [220, 212, 202] },
  horse: { back: 1.55, long: 1.9, half: .3, leg: .085, coat: [90, 64, 48], under: [82, 58, 44], legs: [58, 44, 36], neck: [88, 62, 46], head: .52, neckUp: .62, tail: .8 },
  goose: { back: .42, long: .5, half: .13, leg: .02, coat: [124, 108, 92], under: [196, 188, 176], legs: [40, 38, 38], neck: [28, 27, 28], head: .1, neckUp: .36 },
};

/** Depth of the body as a share of the height of the back. */
const DEEP: Partial<Record<Animal, number>> = { goat: .56, bighorn: .5, 'black-bear': .6, grizzly: .6, 'cow-black': .55, 'cow-red': .55, horse: .45, goose: .6 };

/** The shape of one animal in one pose, looking along +x, its feet at the origin's height. */
export function buildAnimal(kind: Animal, pose: typeof POSES[number], eyes=false): LandThingPart {
  const b = BUILD[kind], out = new ThingBuilder(), L = b.long; out.begin(1, 1, true);
  type P = readonly [x: number, y: number, z: number, high: number, wide: number];
  const tube = (points: readonly P[], colour: (ring: number, side: number) => Rgb, sides = 6) => {
    const ring = ([x, y, z, h, w]: P, next: P) => { const dx = next[0] - x, dy = next[1] - y, n = Math.hypot(dx, dy) || 1, ux = -dy / n, uy = dx / n; return Array.from({ length: sides }, (_, k) => { const a = (k + .5) / sides * Math.PI * 2, c = Math.cos(a), s = Math.sin(a); return [x + ux * c * h, y + uy * c * h, z + s * w] as const; }); };
    const rings = points.map((p, k) => ring(p, k < points.length - 1 ? points[k + 1]! : [2 * p[0] - points[k - 1]![0], 2 * p[1] - points[k - 1]![1], p[2], 0, 0]));
    out.skin(rings, colour);
  };
  const deep = b.back * (DEEP[kind] ?? .42), mid = b.back - deep / 2, upper = (k: number) => k < 3 || k > 4;
  const body = (ring: number, k: number): Rgb => ring < 2 && b.rump ? b.rump : b.patches && (ring > 5 && k > 1 && k < 6) ? b.patches : upper(k) ? b.coat : b.under;
  tube([[-L * .535, mid + deep * .16, 0, deep * .1, b.half * .16], [-L * .5, mid + deep * .12, 0, deep * .32, b.half * .62], [-L * .4, mid + deep * .07, 0, deep * .46, b.half * .96], [-L * .2, mid + deep * .06, 0, deep * .43, b.half * .9], [L * .04, mid - deep * .04, 0, deep * .48, b.half], [L * .22, mid - deep * .02, 0, deep * .52, b.half * .96], [L * .37, mid + deep * .05, 0, deep * .48, b.half * .84], [L * .47, mid + deep * .1, 0, deep * .3, b.half * .52]], body, 8);
  if (kind === 'grizzly') tube([[L * .02, b.back - .06, 0, .06, .1], [L * .2, b.back + .04, 0, .14, .18], [L * .36, b.back - .06, 0, .06, .1]], () => b.neck);
  // Legs: a thigh that comes out of the body, a knee, a thin shin and a hoof, swung for a stride.
  const swing = pose === 'stride-a' ? [.34, -.3, -.34, .3] : pose === 'stride-b' ? [-.3, .34, .3, -.34] : [.03, -.05, -.04, .04], top = mid - deep * .02, belly = b.back - deep * .93, hoof: Rgb = [44, 38, 34], paw = kind === 'black-bear' || kind === 'grizzly' || kind === 'coyote';
  ([[L * .33, 1], [L * .33, -1], [-L * .37, 1], [-L * .37, -1]] as const).forEach(([x, side], k) => {
    const a = swing[k]!, z = side * b.half * .5, hind = k > 1 ? 1 : 0, knee = belly * .52, at = (y: number) => x + Math.sin(a) * (top - y), kx = at(knee) - (hind ? b.leg * .9 : -b.leg * .2), fx = at(knee) + Math.sin(a * 1.3 - (Math.abs(a) > .1 ? .12 : 0)) * knee, l = b.leg;
    tube([[x, top, z * .8, l * (hind ? 3 : 2.3), b.half * .36], [at(belly) + (hind ? l * .3 : 0), belly, z, l * (hind ? 2.1 : 1.55), l * 1.35], [kx, knee, z, l * 1.02, l * .9], [(kx + fx) / 2, knee * .5, z * .98, l * .72, l * .66], [fx, .07, z * .97, l * .8, l * .74], [fx + l * .3, 0, z * .97, l * 1.05, l * .85]], ring => ring < 1 ? b.coat : ring > 3 && !paw ? hoof : b.legs, 5);
  });
  const low = pose === 'graze', sx = L * .42, sy = mid + deep * .2, nx = sx + (low ? .42 * L * .5 + b.head * .3 : b.neckUp * .55 + b.head * .25), ny = low ? Math.max(b.head * .5, b.back * .22) : sy + b.neckUp, thick = deep * .3;
  tube([[sx - L * .06, sy, 0, thick * 1.25, b.half * .62], [(sx + nx) / 2, (sy + ny) / 2 + (low ? .02 : 0), 0, thick * .85, b.half * .44], [nx, ny, 0, thick * .62, b.half * .36]], () => b.neck);
  const tilt = low ? -.95 : -.32, hx = nx + Math.cos(tilt) * b.head, hy = ny + Math.sin(tilt) * b.head, hw = Math.max(.03, b.head * .24);
  tube([[nx - .04, ny + .02, 0, hw * 1.1, hw], [nx + (hx - nx) * .5, ny + (hy - ny) * .5, 0, hw * .95, hw * .85], [hx, hy, 0, hw * .55, hw * .55]], ring => ring && kind !== 'goose' ? b.legs : b.neck);
  if (eyes && (kind==='deer'||kind==='elk'||kind==='elk-bull')) for(const side of [-1,1]){
    const x=nx+hw*.53,y=ny+hw*.19,z=hw*side,r=hw*.29;
    out.face([[x-r,y,z],[x,y-r,z],[x+r,y,z],[x,y+r,z]], [119,145,73], 41);
  }
  if (kind !== 'goose') for (const side of [-1, 1]) out.face([[nx - .02, ny + hw * .8, side * hw * .8], [nx + .02, ny + hw * 1.1, side * hw * 1.9], [nx - .06, ny + hw * 2.1, side * hw * 1.5]], b.coat);
  if (b.tail) tube([[-L / 2, mid + deep * .25, 0, .035, .035], [-L / 2 - (kind === 'coyote' ? .2 : .07), mid + deep * .1, 0, .05, .05], [-L / 2 - (kind === 'coyote' ? .4 : .1), mid + deep * .25 - b.tail, 0, .04, .04]], () => kind === 'horse' ? [40, 32, 28] : b.coat, 4);
  const horn: Rgb = [146, 122, 94], bone: Rgb = [178, 156, 124];
  if (b.horns === 'antlers') for (const side of [-1, 1]) { const root: P = [nx, ny + hw, side * hw * .6, .03, .03], out1: P = [nx - .35, ny + .62, side * .42, .025, .025], tip: P = [nx - .2, ny + 1.05, side * .56, .012, .012]; tube([root, out1, tip], () => bone, 4); for (const t of [.35, .62, .85]) { const x = root[0] + (out1[0] - root[0]) * t, y = root[1] + (out1[1] - root[1]) * t, z = root[2] + (out1[2] - root[2]) * t; tube([[x, y, z, .018, .018], [x + .26, y + .2, z + side * .05, .008, .008]], () => bone, 3); } }
  else if (b.horns === 'curl') for (const side of [-1, 1]) tube([[nx, ny + hw, side * hw * .6, .05, .05], [nx - .16, ny + .13, side * .16, .05, .05], [nx - .2, ny - .06, side * .23, .04, .04], [nx - .04, ny - .13, side * .25, .028, .028], [nx + .08, ny - .02, side * .25, .012, .012]], () => horn, 5);
  else if (b.horns === 'spikes') for (const side of [-1, 1]) tube([[nx, ny + hw, side * .04, .02, .02], [nx - .1, ny + .26, side * .07, .008, .008]], () => [38, 36, 34], 4);
  return out.finish()[0]!;
}

interface Herd { kind: Animal | readonly Animal[]; /** Fewest and most. */ size: readonly [number, number]; /** How often it is met beside the others of its region. */ share: number; on: 'wild' | 'open' }
/** Which wild animals are met where, from where they are known to live along the highway. */
const WILD: Readonly<Record<Region, readonly Herd[]>> = {
  'north-shore': [{ kind: 'deer', size: [1, 2], share: 4, on: 'wild' }, { kind: 'black-bear', size: [1, 1], share: 1, on: 'wild' }], metro: [{ kind: 'goose', size: [5, 12], share: 4, on: 'open' }, { kind: 'coyote', size: [1, 1], share: 1, on: 'wild' }],
  valley: [{ kind: 'goose', size: [6, 14], share: 3, on: 'open' }, { kind: 'deer', size: [1, 3], share: 3, on: 'wild' }, { kind: 'coyote', size: [1, 1], share: 1, on: 'open' }], 'valley-east': [{ kind: 'deer', size: [1, 3], share: 3, on: 'wild' }, { kind: 'goose', size: [5, 10], share: 1, on: 'open' }],
  canyon: [{ kind: 'deer', size: [1, 3], share: 3, on: 'wild' }, { kind: 'black-bear', size: [1, 2], share: 1.4, on: 'wild' }], 'thompson-canyon': [{ kind: 'bighorn', size: [4, 9], share: 4, on: 'open' }, { kind: 'deer', size: [2, 4], share: 2, on: 'wild' }],
  'dry-thompson': [{ kind: 'deer', size: [2, 5], share: 3, on: 'open' }, { kind: 'coyote', size: [1, 2], share: 1, on: 'open' }, { kind: 'bighorn', size: [3, 7], share: 1, on: 'open' }], shuswap: [{ kind: 'deer', size: [2, 4], share: 4, on: 'wild' }, { kind: 'goose', size: [5, 12], share: 1, on: 'open' }],
  monashee: [{ kind: 'deer', size: [1, 3], share: 2, on: 'wild' }, { kind: 'black-bear', size: [1, 2], share: 2, on: 'wild' }], selkirk: [{ kind: 'black-bear', size: [1, 2], share: 2, on: 'wild' }, { kind: 'grizzly', size: [1, 2], share: 1, on: 'wild' }, { kind: 'goat', size: [2, 5], share: 1, on: 'wild' }],
  columbia: [{ kind: 'elk', size: [3, 8], share: 2, on: 'open' }, { kind: 'deer', size: [2, 4], share: 3, on: 'wild' }], rockies: [{ kind: ['elk', 'elk', 'elk-bull'], size: [3, 9], share: 4, on: 'wild' }, { kind: 'bighorn', size: [3, 8], share: 2, on: 'wild' }, { kind: 'deer', size: [1, 3], share: 2, on: 'wild' }, { kind: 'grizzly', size: [1, 1], share: .5, on: 'wild' }, { kind: 'goat', size: [2, 4], share: .6, on: 'wild' }],
};
/** Shares of pasture squares with stock on them. */
const STOCKED = .2, WILD_SHARE = .08, EDGE_SHARE = .2, EDGE_M = 22, STEP_M = 115;

/** Herds of one tile, as ANIMAL_STRIDE numbers an animal, relative to the tile's anchor. */
export function placeAnimals({ use, bounds, beyondVerge, toRoad, taken, region: home, anchor }: ThingsInput, ground: Ground): Float32Array {
  const out: number[] = [];
  for (let a = Math.floor(bounds.x0 / STEP_M); a <= bounds.x1 / STEP_M; a++) for (let b = Math.floor(bounds.z0 / STEP_M); b <= bounds.z1 / STEP_M; b++) {
    const x = (a + .2 + .6 * hash(a, b, 401)) * STEP_M, z = (b + .2 + .6 * hash(a, b, 402)) * STEP_M, kind = use.at(x, z), u = hash(a, b, 403), away = beyondVerge(x, z), region = use.region(x, z) ?? home;
    // Banff's game fence stands 17 m out, and they live behind it.
    const from = region === 'rockies' ? 20 : 11, edge = from + EDGE_M; if (away < from || away > 330) continue;
    let herd: Herd | null = null;
    // Mountain meadows are mapped like pasture, but nobody keeps stock there.
    const farmed = region !== 'selkirk' && region !== 'rockies' && region !== 'north-shore';
    if (farmed && (kind === LAND.pasture || (kind === LAND.field && use.field(x, z)?.crop === 'hay'))) { if (u < (kind === LAND.pasture ? STOCKED : STOCKED * .35)) herd = hash(a, b, 404) < .2 ? { kind: 'horse', size: [1, 4], share: 1, on: 'open' } : { kind: hash(a, b, 405) < .5 ? ['cow-black', 'cow-black', 'cow-red'] : ['cow-red', 'cow-red', 'cow-black'], size: [6, 17], share: 1, on: 'open' }; }
    else if (away < 170 && u < (away < edge ? EDGE_SHARE : WILD_SHARE)) {
      const open = kind === LAND.grassland || kind === LAND.field || kind === LAND.lawn || kind === LAND.scrub || kind === LAND.wetland || kind === LAND.pasture, wild = kind === LAND.none || kind === LAND.wood || kind === LAND.coniferWood || kind === LAND.broadleafWood || kind === LAND.scrub || kind === LAND.grassland; if (!open && !wild) continue;
      const list = WILD[region].filter(h => h.on === 'open' ? open || kind === LAND.none : wild); let t = hash(a, b, 406) * list.reduce((s, h) => s + h.share, 0); for (const h of list) if ((t -= h.share) < 0) { herd = h; break; }
      // In a wood they come out to its edge, where they can be seen.
      if (herd && !open && away > edge) continue;
      // Goats keep to the steep ground.
      if (herd?.kind === 'goat') { const p = ground(x - 9, z), q = ground(x + 9, z), r = ground(x, z - 9), t = ground(x, z + 9); if (p === undefined || q === undefined || r === undefined || t === undefined || Math.hypot(q - p, t - r) / 18 < .42) herd = null; }
    }
    if (!herd) continue;
    const [few, many] = herd.size, count = few + Math.floor((many - few + 1) * hash(a, b, 407)), spread = herd.kind === 'goose' ? 1.6 : typeof herd.kind === 'string' ? 4.5 : 8;
    for (let n = 0; n < count; n++) {
      const turn = n * 2.4 + 6.28 * hash(a, b, 408), off = spread * Math.sqrt(n) * (.8 + .4 * hash(a * 31 + n, b, 409)), px = x + Math.cos(turn) * off, pz = z + Math.sin(turn) * off, y = ground(px, pz); if (y === undefined || beyondVerge(px, pz) < from - 1.5 || taken(px, pz)) continue;
      const here = use.at(px, pz); if (here === LAND.water || here === LAND.street || here === LAND.rail) continue;
      const which: Animal = typeof herd.kind === 'string' ? herd.kind : herd.kind[Math.floor(hash(a * 17 + n, b, 410) * herd.kind.length)]!, to = toRoad(px, pz), lean = (hash(a * 13 + n, b, 411) - .5) * 1.1, c = Math.cos(lean), s = Math.sin(lean), dx = -(to.x * c - to.z * s), dz = -(to.x * s + to.z * c), way = [px, y, pz];
      // Test the whole segment, not just its next 13 m waypoint. Once a
      // path is blocked it ends there: a later clear point must not let the
      // animal jump across the obstruction.
      let stopped = false;
      for (let k = 1; k < FLIGHT_POINTS; k++) {
        const qx = px + dx * k * 13, qz = pz + dz * k * 13, i = way.length - 3;
        let qy: number | undefined;
        if (!stopped) for (let sample = 1; sample <= 7; sample++) {
          const t = sample / 7, xx = way[i]! + (qx - way[i]!) * t, zz = way[i + 2]! + (qz - way[i + 2]!) * t, on = use.at(xx, zz);
          if (on === LAND.water || on === LAND.street || on === LAND.rail || beyondVerge(xx, zz) < from - 1.5 || taken(xx, zz)) { stopped = true; break; }
          qy = ground(xx, zz);
          if (qy === undefined) { stopped = true; break; }
        }
        if (stopped) way.push(way[i]!, way[i + 1]!, way[i + 2]!);
        else way.push(qx, qy!, qz);
      }
      out.push(ANIMALS.indexOf(which), hash(a * 7 + n, b, 412)); for (let k = 0; k < FLIGHT_POINTS; k++) out.push(way[k * 3]! - anchor.x, way[k * 3 + 1]!, way[k * 3 + 2]! - anchor.z);
    }
  }
  return Float32Array.from(out);
}
export type AnimalSpot = Readonly<Vec3>;
