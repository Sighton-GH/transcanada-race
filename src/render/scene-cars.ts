/** Cars, pickups and vans of the crash scenes, whole or crushed, and the wheels and cabs shared with the trucks. Original shapes, no real model. */
import type { WreckBody, WreckHit } from '../world/road-scene-layout';
import { sceneRandom } from '../world/road-scenes';
import { frameAt, type Shapes, type SwatchName, type Vec } from './scene-shapes';

const smooth = (t: number) => { const u = Math.max(0, Math.min(1, t)); return u * u * (3 - 2 * u); };
/** Smooth curve through (z, value) points. */
function curve(points: readonly (readonly [number, number])[]): (z: number) => number {
  return z => {
    if (z <= points[0]![0]) return points[0]![1]; const last = points.at(-1)!; if (z >= last[0]) return last[1];
    let i = 0; while (z > points[i + 1]![0]) i++;
    const [z0, a] = points[i]!, [z1, b] = points[i + 1]!, t = (z - z0) / (z1 - z0), before = points[i - 1] ?? points[i]!, after = points[i + 2] ?? points[i + 1]!;
    const m0 = (b - before[1]) / Math.max(1e-6, z1 - before[0]) * (z1 - z0), m1 = (after[1] - a) / Math.max(1e-6, after[0] - z0) * (z1 - z0), t2 = t * t, t3 = t2 * t;
    return a * (2 * t3 - 3 * t2 + 1) + m0 * (t3 - 2 * t2 + t) + b * (3 * t2 - 2 * t3) + m1 * (t3 - t2);
  };
}
interface BodyPlan {
  length: number; width: number; wheelbase: number; frontAxle: number; wheelR: number; wheelW: number; sill: number;
  /** Side view: belt line, top surface (bonnet, roof, boot) and roof width share, by z. */
  belt: readonly (readonly [number, number])[]; top: readonly (readonly [number, number])[];
  /** Glass: windscreen from cowl to roof, back glass from roof to deck, pillars between the side windows. */
  cowl: number; roofFront: number; roofRear: number; deck: number; pillars: readonly number[];
  /** Width share by z: the nose and tail taper in plan. */
  plan: readonly (readonly [number, number])[];
}
const PLANS: Record<WreckBody, BodyPlan> = {
  sedan: { length: 4.7, width: 1.84, wheelbase: 2.78, frontAxle: 1.42, wheelR: .335, wheelW: .215, sill: .2,
    belt: [[-2.35, .86], [-1.6, .95], [-.6, .92], [.6, .88], [1.2, .84], [2, .72], [2.35, .62]], top: [[-2.35, .97], [-1.75, 1.06], [-1.45, 1.1], [-.75, 1.39], [-.2, 1.45], [.2, 1.43], [.95, 1.04], [1.2, .97], [1.9, .86], [2.25, .74], [2.35, .66]],
    cowl: 1.0, roofFront: .28, roofRear: -.72, deck: -1.5, pillars: [-.28], plan: [[-2.35, .84], [-2.1, .94], [-1.5, 1], [1.3, 1], [2, .95], [2.25, .86], [2.35, .74]] },
  suv: { length: 4.75, width: 1.93, wheelbase: 2.8, frontAxle: 1.42, wheelR: .375, wheelW: .24, sill: .28,
    belt: [[-2.37, 1.02], [-1.4, 1.08], [.6, 1.04], [1.2, 1.02], [2, .96], [2.25, .9], [2.37, .8]], top: [[-2.37, 1.12], [-2.25, 1.35], [-2.05, 1.62], [-1.2, 1.7], [0, 1.71], [.3, 1.68], [.98, 1.2], [1.2, 1.13], [1.95, 1.07], [2.24, .98], [2.37, .84]],
    cowl: 1.05, roofFront: .36, roofRear: -2.02, deck: -2.35, pillars: [-.3, -1.35], plan: [[-2.37, .9], [-2.1, .97], [-1.5, 1], [1.3, 1], [2, .96], [2.25, .88], [2.37, .78]] },
  pickup: { length: 5.7, width: 1.99, wheelbase: 3.55, frontAxle: 1.85, wheelR: .4, wheelW: .26, sill: .36,
    belt: [[-2.85, 1.12], [-.6, 1.14], [1, 1.13], [1.6, 1.12], [2.5, 1.09], [2.74, 1.05], [2.85, .95]], top: [[-2.85, 1.17], [-.72, 1.18], [-.62, 1.3], [-.42, 1.78], [.2, 1.85], [.55, 1.82], [1.28, 1.24], [1.5, 1.21], [2.4, 1.18], [2.72, 1.12], [2.85, .98]],
    cowl: 1.32, roofFront: .62, roofRear: -.42, deck: -.66, pillars: [.1], plan: [[-2.85, .97], [-1.6, 1], [1.7, 1], [2.5, .99], [2.75, .95], [2.85, .88]] },
  van: { length: 5.4, width: 2.02, wheelbase: 3.3, frontAxle: 1.85, wheelR: .36, wheelW: .235, sill: .28,
    belt: [[-2.7, 1.12], [1.4, 1.12], [2, 1.05], [2.7, .82]], top: [[-2.7, 1.9], [-2.6, 2.02], [-1.5, 2.06], [.9, 2.05], [1.2, 1.98], [2.05, 1.26], [2.2, 1.18], [2.55, 1.0], [2.7, .88]],
    cowl: 2.08, roofFront: 1.24, roofRear: -2.66, deck: -2.69, pillars: [.3, -3], plan: [[-2.7, .97], [-2.3, 1], [1.9, 1], [2.45, .94], [2.7, .82]] },
};
export function carSizeM(body: WreckBody): { length: number; width: number } { return PLANS[body]; }

export function wheel(s: Shapes, x: number, z: number, r: number, w: number, options: { steer?: number; camber?: number; flat?: boolean; lift?: number; rim?: SwatchName; /** A truck's steel disc with hand holes, or a machine's plain dish and lugged tyre. */ kind?: 'car' | 'truck' | 'machine' } = {}): void {
  const side = Math.sign(x) || 1, squash = options.flat ? .8 : 1;
  s.at(x, r * squash + (options.lift ?? 0), z, () => {
    const h = w / 2, rim = r * .64;
    s.use('rubber').lathe('x', 0, 0, 0, s.detail === 0 ? [[-h, rim], [-h, r * .97], [h, r * .97], [h, rim]] : [[-h, rim], [-h, r * .86], [-h * .82, r * .975], [-h * .5, r], [h * .5, r], [h * .82, r * .975], [h, r * .86], [h, rim]], 26, false, true);
    if (options.kind && options.kind !== 'car') {
      const paint = options.rim ?? 'silver', machine = options.kind === 'machine', bolts = machine ? 8 : 10, dish = machine ? rim * 1.02 : r * .6;
      s.use(paint).lathe('x', 0, 0, 0, [[side * h * .98, dish * 1.03], [side * h * 1.02, dish * .96], [side * h * 1.025, dish * .9]], 24, false, true).lathe('x', 0, 0, 0, [[side * h * .35, dish * .85], [side * h * 1.025, dish * .9]], 24, false, true, true);
      s.use(paint, .9).lathe('x', 0, 0, 0, [[side * h * .35, dish * .86], [side * h * (machine ? .36 : .62), dish * .6], [side * h * (machine ? .37 : .66), dish * .42], [side * h * (machine ? .55 : .95), dish * .36], [side * h * (machine ? .6 : 1.04), dish * .3], [side * h * (machine ? .62 : 1.08), .001]], 24, false, true);
      if (s.detail > 0) for (let k = 0; k < bolts; k++) { const a = k / bolts * Math.PI * 2, y = Math.cos(a), z = Math.sin(a); if (!machine) s.use('underbody').lathe('x', side * h * .5, y * dish * .72, z * dish * .72, [[0, dish * .085], [side * .012, dish * .085]], 8); s.use('wornSteel').lathe('x', side * h * (machine ? .3 : .64), y * dish * .5, z * dish * .5, [[0, dish * .045], [side * .03, dish * .035]], 6); }
      s.use('rubber', 1.25); if (machine && s.detail > 0) for (let k = 0; k < 18; k++) for (const half of [-1, 1]) { const a = (k + (half > 0 ? .5 : 0)) / 18 * Math.PI * 2; s.at(half * w * .25, Math.cos(a) * r, Math.sin(a) * r, () => { s.box(w * .52, r * .07, r * .11, 0, 0, 0, .006); }, 0, -a); }
      return;
    }
    if (s.detail === 0) { s.use('machineDark').lathe('x', 0, 0, 0, [[side * h * .9, rim * 1.01], [side * h * .91, .001]], 20, true, true); s.use(options.rim ?? 'silver'); for (let k = 0; k < 5; k++) { const a = k / 5 * Math.PI * 2 + .3, c = Math.cos(a), n = Math.sin(a), q = side * h * .95, R = rim * .97, w2 = r * .09; s.poly([[q, -n * w2, c * w2], [q, c * R - n * w2, n * R + c * w2], [q, c * R + n * w2, n * R - c * w2], [q, n * w2, -c * w2]], [side, 0, 0]); } return; }
    s.use('machineDark').lathe('x', 0, 0, 0, [[side * h * .15, rim * 1.01], [side * h * .1, .001]], 20);
    s.use(options.rim ?? 'silver').lathe('x', 0, 0, 0, [[side * h * .5, rim * 1.0], [side * h * .97, rim * .98], [side * h * .97, rim * .88]], 22, true, true).lathe('x', 0, 0, 0, [[side * h * .15, rim * .84], [side * h * .97, rim * .88]], 22, true, true, true);
    const spokes = 5; for (let k = 0; k < spokes; k++) { const a = k / spokes * Math.PI * 2 + .3; s.beam([side * h * .55, Math.cos(a) * rim * .12, Math.sin(a) * rim * .12], [side * h * .78, Math.cos(a) * rim * .88, Math.sin(a) * rim * .88], r * .17, .025); }
    s.lathe('x', 0, 0, 0, [[side * h * .5, rim * .26], [side * h * .86, rim * .2], [side * h * .92, .001]], 12);
  }, options.steer ?? 0, 0, options.camber ?? 0);
}

/** Smooth repeatable bumps, about -1 to 1, a couple a metre. */
function dents(seed: number): (p: Vec) => Vec {
  const random = sceneRandom(seed), waves = Array.from({ length: 6 }, () => ({ k: [random() * 9 - 4.5, random() * 9 - 4.5, random() * 9 - 4.5] as Vec, at: random() * 6.3, to: [random() * 2 - 1, random() * 2 - 1, random() * 2 - 1] as Vec }));
  return p => { let x = 0, y = 0, z = 0; for (const w of waves) { const v = Math.sin(p[0] * w.k[0] + p[1] * w.k[1] + p[2] * w.k[2] + w.at); x += v * w.to[0]; y += v * w.to[1]; z += v * w.to[2]; } return [x / 3, y / 3, z / 3]; };
}
/** How the bodywork moves in a crash. `crush` 0 to 1. */
function crushOf(plan: BodyPlan, hit: WreckHit, crush: number, seed: number): ((p: Vec) => Vec) | null {
  if (hit === 'none' || crush <= 0) return null;
  const noise = dents(seed), half = plan.length / 2, across = (seed % 100) / 100 * 1.2 - .6;
  const fold = (v: number) => Math.asin(Math.sin(v)) * 2 / Math.PI, phase = (seed % 89) / 14; // Sheet metal folds along lines, in a zigzag, and does not swell.
  if (hit === 'front' || hit === 'rear') {
    const way = hit === 'front' ? 1 : -1, deep = (hit === 'front' ? 1.5 : 1.15) * (.6 + crush * .4), pushed = .5 * crush, hood = hit === 'front' ? .34 : .16;
    return p => {
      const from = half - deep, z = p[2] * way; if (z <= from - .2) return p;
      const t = smooth((z - from + .2) / (deep * .7)), n = noise(p), offset = 1 + p[0] / plan.width * across, along = (z - from) / deep; // Hit off centre: one side goes further in.
      const lid = smooth((p[1] - .6) / .22), peak = Math.max(0, 1 - Math.abs(along - .42) / .42), crease = fold(z * 9.5 + p[0] * 1.6 * across + n[0] * 1.2 + phase), cross = fold(p[0] * 5.2 + z * 3.1 + phase * 2);
      return [p[0] * (1 + t * .035) + t * crush * (.055 * crease * (1 - lid) * Math.sign(p[0]) + n[0] * .05), p[1] + t * crush * (lid * (hood * peak + .055 * crease + .03 * cross) + n[1] * .03) - (p[1] < .5 ? t * .05 * crush : 0), (z - Math.max(0, z - from) * pushed * offset + t * crush * (.06 * cross + n[2] * .05)) * way];
    };
  }
  if (hit === 'side') return p => {
    const n = noise(p), q = (p[2] - .15) / 1.05, along = 1 - smooth((Math.abs(q) - .55) / .55), t = along * smooth((p[0] + .1) / (plan.width / 2 + .1)), low = 1 - smooth((p[1] - 1.0) / .6) * .55, crease = fold(p[2] * 6.5 + p[1] * 3.4 + n[1] + phase); return [p[0] - .62 * crush * t * low + (crease * .05 + n[0] * .04) * t * crush, p[1] + (n[1] * .04 + crease * .02) * t, p[2] + n[2] * .05 * t];
  };
  const beltAt = curve(plan.belt);
  return p => { const n = noise(p), belt = beltAt(p[2]), t = smooth((p[1] - belt) / .35), down = Math.max(0, p[1] - belt) * .5 * crush; return [p[0] + t * .16 * crush + n[0] * .06 * crush, p[1] - down + n[1] * .05 * crush, p[2] + n[2] * .05 * crush - t * .06]; };
}

/** Cracked glass: pale lines out from one or two points and around them, over a pane given by two shares of its sides. */
export function cracks(s: Shapes, spot: (u: number, v: number) => Vec, out: Vec, random: () => number): void {
  if (s.detail === 0) return; s.use('crackedLine'); const inside = (v: number) => v > .02 && v < .98;
  const line = (a: readonly [number, number], b: readonly [number, number], w: number) => { if (![a[0], a[1], b[0], b[1]].every(inside)) return; const p = spot(a[0], a[1]), q = spot(b[0], b[1]), d = Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]) || 1, lift = out.map(v => v * .007), side = [(q[1] - p[1]) / d, -(q[0] - p[0]) / d, 0].map(v => v * w), up = Math.abs(out[2]) > .01 ? -(side[1]! * out[1]) / out[2] : 0; const at = (v: Vec, k: number): Vec => [v[0] + lift[0]! + side[0]! * k, v[1] + lift[1]! + side[1]! * k, v[2] + lift[2]! + up * k]; s.poly([at(p, -1), at(p, 1), at(q, .7), at(q, -.7)], out); };
  for (let hit = 0; hit < 2; hit++) {
    const cu = .22 + random() * .56, cv = .25 + random() * .4, rays = 15 + Math.floor(random() * 6), angles = Array.from({ length: rays }, (_, k) => (k + random() * .7) / rays * Math.PI * 2), rings = [.03, .07, .12, .19], at = (a: number, r: number, wobble: number): readonly [number, number] => [cu + Math.cos(a + wobble) * r * .75, cv + Math.sin(a + wobble) * r * 1.25];
    angles.forEach((a, k) => { let from = at(a, .012, 0), r = .012; const reach = .18 + random() * .5; while (r < reach) { const next = r + .06 + random() * .06, to = at(a, next, (random() - .5) * .16); line(from, to, .0017); from = to; r = next; } const b = angles[(k + 1) % rays]!; for (const ring of rings) if (random() < .8 - ring * 2.4) line(at(a, ring, 0), at(b, ring * (.92 + random() * .16), 0), .0015); });
  }
}
export interface CarLook { body: WreckBody; hit: WreckHit; crush: number; paint: SwatchName; seed: number; hazards?: boolean; lower?: SwatchName }
export function car(s: Shapes, look: CarLook): void {
  if (look.hit !== 'roof') { upright(s, look); return; }
  // On its roof: the crushed roof rests on the road.
  const plan = PLANS[look.body], height = Math.max(...plan.top.map(p => p[1])), belt = plan.belt[Math.floor(plan.belt.length / 2)]![1];
  s.within(frameAt([0, height - (height - belt) * .5 * look.crush - .02, 0], 0, .035, Math.PI), () => upright(s, look));
}
function upright(s: Shapes, look: CarLook): void {
  const plan = PLANS[look.body], random = sceneRandom(look.seed), half = plan.length / 2, w = plan.width / 2, belt = curve(plan.belt), top = curve(plan.top), share = curve(plan.plan), rearAxle = plan.frontAxle - plan.wheelbase, archR = plan.wheelR * 1.17;
  const crushed = crushOf(plan, look.hit, look.crush, look.seed); s.bend = crushed;
  const step = [.5, .14, .085][s.detail]!, stations = new Set<number>(); for (let z = -half; z <= half + 1e-6; z += plan.length / Math.round(plan.length / step)) stations.add(+Math.min(half, z).toFixed(3));
  const arcs = [4, 11, 16][s.detail]!; for (const axle of [plan.frontAxle, rearAxle]) for (let k = 0; k <= arcs; k++) stations.add(+(axle + Math.cos(k / arcs * Math.PI) * archR).toFixed(3));
  for (const z of [plan.cowl, plan.roofFront, plan.roofRear, plan.deck, ...plan.pillars.flatMap(p => [p - .045, p + .045])]) if (Math.abs(z) < half) stations.add(z);
  const zs = [...stations].sort((a, b) => a - b).filter((z, i, all) => i === 0 || z - all[i - 1]! > .012), roofed = (z: number) => z > plan.deck && z < plan.cowl;
  const rows = zs.map(z => {
    const width = w * share(z), b = belt(z), t = Math.max(b + .015, top(z)), arch = Math.max(0, ...[plan.frontAxle, rearAxle].map(a => Math.abs(z - a) < archR ? plan.wheelR + Math.sqrt(archR * archR - (z - a) ** 2) : 0));
    const ends = plan.sill + .1 * smooth((Math.abs(z) - half + .5) / .45), low = Math.max(ends, arch), lower = Math.max(ends + .1, arch), rise = t - b, cabin = smooth(rise / .3), roofW = width * (1 - .24 * cabin), y2 = Math.max(lower + .02, (plan.sill + b) / 2 + .03);
    const halfRow: Vec[] = [[width * .93, low, z], [width * .985, lower, z], [width * 1.0, y2, z], [width * (.985 - .02 * (1 - cabin)), b - .015, z], [width * (.955 - .015 * cabin), b + Math.min(.02, rise * .3), z], [roofW + .015, t - Math.min(.05, rise * .35), z], [roofW * .9, t - .006 - .018 * cabin, z], [roofW * .5, t + .012, z], [0, t + .018, z]];
    return [...halfRow, ...halfRow.slice(0, -1).reverse().map(([x, y, q]) => [-x, y, q] as Vec)];
  });
  const mid = (i: number) => (zs[i]! + zs[Math.min(zs.length - 1, i + 1)]!) / 2, broken = crushed && look.crush > .45;
  s.skin(rows, i => [0, belt(mid(i)) * .72, mid(i)], (i, j) => {
    const z = mid(i), k = j < 8 ? j : 15 - j; // 0..7 from the sill to the middle of the roof, on either side.
    if (k === 0) return 'blackPlastic';
    if (k === 4 && roofed(z)) return z > plan.cowl - .06 || z < plan.deck + .04 || plan.pillars.some(p => Math.abs(z - p) < .046) ? 'blackPlastic' : look.body === 'van' && z < plan.pillars[0]! || z < plan.deck + .05 ? look.paint : 'glass';
    if (k >= 5 && roofed(z) && z > plan.roofFront) return 'glass';
    if (k >= 5 && roofed(z) && z < plan.roofRear && look.body !== 'van') return 'glass';
    return k <= 2 && look.lower ? look.lower : look.paint;
  }, p => p[1] < plan.sill + .3 ? .72 + .28 * smooth((p[1] - plan.sill) / .3) : 1, i => !crushed ? .72 : look.hit === 'front' && mid(i) > half - 1.5 || look.hit === 'rear' && mid(i) < 1.2 - half || look.hit === 'side' && Math.abs(mid(i)) < 1.2 ? .955 : .72);
  // Cracks run out from where something hit the glass.
  if (broken) for (const [z0, z1] of look.hit === 'rear' ? look.body === 'van' ? [] : [[plan.deck + .06, plan.roofRear - .02]] as const : [[plan.cowl - .09, plan.roofFront + .02]] as const) {
    const spot = (u: number, v: number): Vec => { const z = z0 + (z1 - z0) * v, i = Math.max(0, Math.min(zs.length - 2, zs.findIndex(q => q > z) - 1)), f = Math.max(0, Math.min(1, (z - zs[i]!) / (zs[i + 1]! - zs[i]!))), q = 5 + u * 6, j = Math.min(10, Math.floor(q)), g = q - j, a = rows[i]![j]!, b = rows[i]![j + 1]!, c = rows[i + 1]![j]!, d = rows[i + 1]![j + 1]!; return [0, 1, 2].map(k => (a[k]! * (1 - g) + b[k]! * g) * (1 - f) + (c[k]! * (1 - g) + d[k]! * g) * f) as unknown as Vec; };
    cracks(s, spot, look.hit === 'rear' ? [0, .7, -.7] : [0, .7, .7], random);
  }
  // Nose and tail are closed by a panel of their own.
  for (const [i, out] of [[0, -1], [zs.length - 1, 1]] as const) s.use(look.lower ?? look.paint, .9).poly(rows[i]!, [0, 0, out]);
  s.use('underbody').box(plan.width * .8, .1, plan.length * .9, 0, plan.sill + .03, 0, .01);
  s.use('underbody'); for (const axle of [plan.frontAxle, rearAxle]) s.box(plan.width * .74, .42, archR * 1.9, 0, plan.wheelR + .12, axle, .01);
  if (look.body === 'pickup') { // The open box behind the cab.
    s.use('blackPlastic', .8).box(plan.width * .82, .02, 2, 0, 1.196, -1.78, 0); for (const x of [-1, 1]) s.use(look.paint).box(.09, .05, 2.1, x * w * .9, 1.2, -1.78, .015);
    s.use('blackPlastic').box(plan.width * .9, .04, .08, 0, 1.217, -2.784, .01);
  }
  // Bumpers in body colour over a black valance, grille, lamps, plates. What the crash hit hangs loose, is broken or gone.
  const tallNose = look.body === 'pickup' || look.body === 'suv', boxy = look.body === 'pickup' || look.body === 'van', nose = half, front = belt(half) * .8, tail = belt(-half), wide = w * share(half), wideRear = w * share(-half), hitFront = !!crushed && look.hit === 'front', hitRear = !!crushed && look.hit === 'rear', lostSide = look.seed % 2 ? 1 : -1, cover: SwatchName = look.body === 'pickup' ? 'chrome' : look.lower ?? look.paint;
  const plate = (y: number, z: number, way: number) => { s.use('sheetingWhite', .95).box(.3, .15, .012, 0, y, z, .002); s.use('machineDark', 2.2); if (s.detail > 0) for (let c = 0; c < 6; c++) { const n = (look.seed + c * 7) % 5; s.box(.008, .06, .003, -.11 + c * .04 + (c > 2 ? .012 : 0), y, z + way * .008, 0); if (n < 4) s.box(.022, .008, .003, -.103 + c * .04 + (c > 2 ? .012 : 0), y + [.026, 0, -.026, .012][n]!, z + way * .008, 0); if (n > 1) s.box(.008, .03, .003, -.094 + c * .04 + (c > 2 ? .012 : 0), y + .014 * (n - 3), z + way * .008, 0); } };
  const frontBumper = () => { s.use(cover).box(wide * 2.02, .2, .17, 0, plan.sill + .27, nose - .02, .07); s.use('blackPlastic').box(wide * 1.86, .14, .14, 0, plan.sill + .12, nose - .02, .04).box(wide * 1.2, .09, .03, 0, plan.sill + .27, nose + .06, .02); plate(plan.sill + .26, nose + .082, 1); };
  const rearBumper = () => { s.use(cover).box(wideRear * 2.02, .24, .17, 0, plan.sill + .31, -nose + .02, .07); s.use('blackPlastic').box(wideRear * 1.86, .13, .14, 0, plan.sill + .13, -nose + .02, .04); };
  s.use('machineDark').box(wide * 1.7, .3, .08, 0, plan.sill + .26, nose - .03, .02).box(wideRear * 1.7, .26, .08, 0, plan.sill + .27, -nose + .03, .02); s.use('bareMetal', .7).box(wide * 1.5, .09, .04, 0, plan.sill + .29, nose + .001, .01).box(wideRear * 1.5, .09, .07, 0, plan.sill + .32, -nose - .02, .01);
  if (tallNose) s.use('chrome').box(wide * 1.2, .035, .06, 0, front + .115, nose + .012, .01);
  s.use('blackPlastic').box(wide * 1.12, tallNose ? .286 : .14, .05, 0, front - (tallNose ? .04 : -.04), nose + .013, .011); s.use('machineDark', 1.5); if (s.detail > 0) for (let g = 0; g < (tallNose ? 5 : 3); g++) s.box(wide * 1.06, .012, .012, 0, front + (tallNose ? -.15 : -.01) + g * .052, nose + .041, 0);
  if (!hitFront) frontBumper(); if (!hitRear) rearBumper(); else plate(boxy ? plan.sill + .5 : tail * .84, -nose - .012, -1);
  if (!hitRear) plate(boxy ? plan.sill + .34 : tail * .82, boxy ? -nose - .075 : -nose - .012, -1);
  s.use('blackPlastic', .7).box(wideRear * 1.5, .006, .006, 0, tail * (boxy ? .52 : .64), -nose - .002, 0); s.use('steel').cylinder('z', .16, .032, wideRear * .55, plan.sill + .03, -nose - .02, 10);
  for (const x of [-1, 1]) {
    const lost = hitFront && look.crush > .4 && x === lostSide, out = hitRear && look.crush > .4 && x === lostSide, tall = tallNose ? .2 : .14;
    s.use('machineDark').box(wide * .44, tall + .03, .1, x * wide * .78, front + .05, nose - .035, .02); if (!lost) { s.use('lampClear').box(wide * .41, tall, .1, x * wide * .79, front + .05, nose - .015, .035); s.use('chrome', .8).lathe('z', x * wide * .74, front + .05, nose + .036, [[0, tall * .36], [.004, tall * .34]], 12); s.use('lampAmber').box(.05, tall * .8, .16, x * (wide * .985), front + .05, nose - .07, .015); s.use('lampClear').box(.15, .06, .03, x * wide * .78, plan.sill + .13, nose + .05, .012); }
    s.use('underbody').box(wideRear * (boxy ? .19 : .4), boxy ? .4 : .18, .07, x * wideRear * .82, tail * (look.body === 'van' ? .95 : .87), -nose + .01, .02);
    if (!out) { s.use('lampRed').box(wideRear * (boxy ? .17 : .37), boxy ? .36 : .15, .08, x * wideRear * .825, tail * (look.body === 'van' ? .95 : .87), -nose - .009, .03); if (!boxy) s.box(.05, .14, .24, x * wideRear * 1.015, tail * .87, -nose + .1, .02); s.use('lampClear').box(wideRear * .13, .05, .02, x * wideRear * (boxy ? .83 : .7), tail * (boxy ? .72 : .84), -nose - .046, .006); }
    if (look.hit !== 'side' || x < 0) s.use(look.paint).box(.2, .13, .1, x * (w + .06), belt(plan.cowl) + .1, plan.cowl - .32, .03);
    s.use('chrome'); for (const z of look.body === 'van' ? [.95] : [plan.pillars[0]! + .15, plan.pillars[0]! - .75]) s.box(.022, .028, .15, x * (w + .004), belt(z) - .09, z, .006);
    // Shut lines of the doors.
    s.use('blackPlastic', .7); for (const z of [plan.cowl - .1, plan.pillars[0]!, plan.pillars[0]! - .95]) if (z > rearAxle + archR * .6 && look.body !== 'van') s.box(.006, belt(z) - plan.sill - .2, .008, x * (w * share(z) + .001), (belt(z) + plan.sill) / 2 + .05, z, 0);
    if (look.hazards && !(crushed && look.hit === 'rear')) s.lamp(x * wideRear * .9, tail * .88, -nose - .05, [1, .42, .03], .05, 'hazard', 0, 2.5);
    if (look.hazards && !(crushed && look.hit === 'front')) s.lamp(x * wide * .95, front + .05, nose + .05, [1, .42, .03], .045, 'hazard', 0, 2.5);
  }
  s.bend = null;
  if (hitFront || hitRear) { // The bumper: one end on the road, the other still on the car, or torn right off.
    const at = crushed!([0, plan.sill + .27, hitFront ? nose : -nose])[2], off = look.crush > .7, way = hitFront ? 1 : -1;
    s.at(off ? lostSide * .35 : lostSide * .1, off ? -plan.sill - .1 : -.12, at + way * (off ? .75 : .1), () => { s.at(0, plan.sill + .27, 0, () => s.at(0, -plan.sill - .27, -way * nose, hitFront ? frontBumper : rearBumper), 0, off ? .5 * way : 0, lostSide * (off ? .02 : .13)); }, lostSide * (off ? .5 : .1));
  }
  for (const axle of [plan.frontAxle, rearAxle]) for (const x of [-1, 1]) {
    const hurt = crushed && (look.hit === 'front' && axle === plan.frontAxle || look.hit === 'rear' && axle === rearAxle || look.hit === 'side' && x > 0), bad = !!hurt && random() < .55 * look.crush + .2;
    const moved = crushed ? crushed([x * w, plan.wheelR, axle]) : [0, 0, axle] as Vec;
    wheel(s, x * (w - plan.wheelW * .52), crushed ? axle + (moved[2] - axle) * .55 : axle, plan.wheelR, plan.wheelW, { steer: axle === plan.frontAxle ? (crushed ? (random() - .5) * .7 : 0) + (bad ? x * .35 : 0) : 0, camber: bad ? x * -.22 : 0, flat: bad });
  }
}
/** Belt height, half width and length of a body, for what is mounted on it. */
export function bodyPoints(body: WreckBody) { const p = PLANS[body]; return { half: p.length / 2, w: p.width / 2, belt: curve(p.belt), top: curve(p.top), plan: p }; }
