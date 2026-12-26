/**
 * The machines, traffic control devices and emergency vehicles of the roadworks and crash scenes, modelled from simple
 * shapes at real sizes. All original and unmarked: no maker, contractor, ambulance service or police force is shown (the
 * police car is the game's own Aca Police patrol).
 */
import type { SceneModel, SignFace } from '../world/road-scene-layout';
import { sceneRandom } from '../world/road-scenes';
import { bodyPoints, car, cracks, wheel } from './scene-cars';
import type { Shapes, SwatchName, Vec } from './scene-shapes';

const AMBER: Vec = [1, .5, .04], RED: Vec = [1, .05, .03], BLUE: Vec = [.08, .25, 1], WHITE: Vec = [1, .96, .86], GREEN: Vec = [.1, 1, .45];
const PAINTS: readonly SwatchName[] = ['paint0', 'paint1', 'paint2', 'paint3', 'paint4', 'paint5', 'paint6', 'paint7'];
export const paintSwatch = (i: number): SwatchName => PAINTS[Math.abs(i) % PAINTS.length]!;
export interface FaceSize { w: number; h: number; diamond?: boolean; lit?: boolean }
export const FACE_SIZE: Record<SignFace, FaceSize> = {
  'works-ahead': { w: 1.2, h: 1.2, diamond: true }, 'crash-ahead': { w: 1.2, h: 1.2, diamond: true }, 'left-lane-closed': { w: 1.2, h: 1.2, diamond: true }, 'right-lane-closed': { w: 1.2, h: 1.2, diamond: true },
  'single-lane': { w: 1.2, h: 1.2, diamond: true }, 'signals-ahead': { w: 1.2, h: 1.2, diamond: true }, 'be-prepared-to-stop': { w: 1.2, h: 1.2, diamond: true }, 'lane-ends-left': { w: 1.2, h: 1.2, diamond: true }, 'lane-ends-right': { w: 1.2, h: 1.2, diamond: true },
  'stop-here': { w: .75, h: .9 }, 'end-works': { w: 1.2, h: .6 }, 'max-50': { w: .75, h: .9 }, 'max-60': { w: .75, h: .9 }, 'max-70': { w: .75, h: .9 },
};

export function drawModel(s: Shapes, model: SceneModel, seed: number): void {
  const random = sceneRandom(seed), fine = s.detail > 0;
  switch (model.kind) {
    case 'cone': cone(s); return;
    case 'drum': drum(s); return;
    case 'barricade': barricade(s); return;
    case 'barrier': barrier(s, seed); return;
    case 'flare': s.use('lampRed').cylinder('x', .22, .014, 0, .016, 0, 6); s.lamp(.12, .05, 0, [1, .16, .05], .045, 'flare', random(), 3.2); return;
    case 'sign': sign(s, model.face); return;
    case 'signal': signal(s, model.toward); return;
    case 'arrow-board': s.at(0, 0, 0, () => { trailer(s, 1.5); arrowBoard(s, 0, 2.05, 0, model.points); }); return;
    case 'message-board': messageBoard(s, model.lines); return;
    case 'light-tower': lightTower(s); return;
    case 'excavator': excavator(s, random); return;
    case 'paver': paver(s); return;
    case 'roller': roller(s); return;
    case 'loader': loader(s); return;
    case 'dump-truck': dumpTruck(s, model.raised); return;
    case 'crash-truck': crashTruck(s, model.points); return;
    case 'work-pickup': car(s, { body: 'pickup', hit: 'none', crush: 0, paint: 'machineWhite', seed }); beaconBar(s, 1.0, 1.9, .1); s.use('orange').box(.5, .35, .5, .4, 1.38, -1.2, .02); return;
    case 'pipes': pipes(s, random); return;
    case 'earth': earth(s, model.lengthM, random); return;
    case 'barrier-stack': for (const [x, y] of [[-.34, .1], [.34, .1], [0, .95]] as const) s.at(x, y, 0, () => barrier(s, seed + Math.round(x * 100))); s.use('timber'); for (const z of [-1, 1]) s.box(1.5, .1, .1, 0, .05, z).box(1, .09, .1, 0, .93, z); return;
    case 'fresh-asphalt': mat(s, model.lengthM, model.widthM, 'asphaltHot', .035); return;
    case 'milled': mat(s, model.lengthM, model.widthM, 'asphaltMilled', .012); return;
    case 'car': car(s, { body: model.body, hit: model.hit, crush: model.crush, paint: paintSwatch(model.paint), seed, hazards: model.hit === 'none' || random() < .5 }); return;
    case 'crashed-truck': crashedTruck(s, paintSwatch(model.paint), seed, random); return;
    case 'police': police(s); return;
    case 'ambulance': ambulance(s); return;
    case 'fire-engine': fireEngine(s); return;
    case 'tow-truck': towTruck(s); return;
    case 'debris': debris(s, model.spreadM, random, fine ? 46 : 16); return;
    case 'skid': skid(s, model.lengthM, random); return;
    case 'spill': spill(s, model.radiusM, random); return;
  }
}

function cone(s: Shapes): void {
  s.use('blackPlastic').box(.36, .035, .36, 0, .018, 0, .012);
  s.use('coneOrange').lathe('y', 0, 0, 0, [[.034, .135], [.27, .1]], 16).lathe('y', 0, 0, 0, [[.38, .083], [.47, .069]], 16).lathe('y', 0, 0, 0, [[.54, .058], [.7, .032]], 16);
  s.use('sheetingWhite').lathe('y', 0, 0, 0, [[.27, .101], [.38, .084]], 16).lathe('y', 0, 0, 0, [[.47, .07], [.54, .059]], 16);
}
function drum(s: Shapes): void {
  s.use('rubber').lathe('y', 0, 0, 0, [[0, .36], [.07, .35], [.09, .3]], 18);
  const bands: readonly (readonly [number, number, SwatchName])[] = [[.09, .24, 'coneOrange'], [.24, .39, 'sheetingWhite'], [.39, .54, 'sheetingOrange'], [.54, .69, 'sheetingWhite'], [.69, .84, 'sheetingOrange'], [.84, .98, 'coneOrange']], r = (y: number) => .285 - y * .055;
  for (const [a, b, name] of bands) s.use(name).lathe('y', 0, 0, 0, [[a, r(a)], [b, r(b)]], 20);
  s.use('coneOrange').lathe('y', 0, 0, 0, [[.98, .231], [1, .2]], 20).box(.22, .1, .035, 0, 1.04, 0, .015);
}
/** Alternating stripes on a board, leaning toward the open side. */
function stripes(s: Shapes, w: number, h: number, x: number, y: number, z: number, a: SwatchName, b: SwatchName, lean = 1): void {
  const n = Math.max(3, Math.round(w / .2)), step = w / n, d = h * .7 * lean;
  for (let i = -Math.ceil(h / step) - 1; i <= n + Math.ceil(h / step); i++) {
    const x0 = -w / 2 + i * step, clip = (from: readonly (readonly [number, number])[], side: number) => from.flatMap((p, k) => { const q = from[(k + 1) % from.length]!, a = side * p[0] - w / 2, b = side * q[0] - w / 2, cut = (): readonly [number, number] => { const t = a / (a - b); return [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]; }; return a <= 0 ? b <= 0 ? [q] : [cut()] : b <= 0 ? [cut(), q] : []; });
    const shape = clip(clip([[x0 - d / 2, -h / 2], [x0 + step - d / 2, -h / 2], [x0 + step + d / 2, h / 2], [x0 + d / 2, h / 2]], 1), -1); if (shape.length > 2) s.use((i & 1) === 0 ? a : b).poly(shape.map(([px, py]) => [x + px, y + py, z] as const), [0, 0, -1]);
  }
}
function barricade(s: Shapes): void {
  for (const y of [.55, 1, 1.45]) { s.use('machineWhite').box(2.4, .2, .03, 0, y, .02, .004); stripes(s, 2.38, .19, 0, y, .002, 'sheetingOrange', 'sheetingWhite'); }
  s.use('steel'); for (const x of [-.95, .95]) s.box(.05, 1.5, .05, x, .78, .06).box(.06, .05, 1.2, x, .03, .06);
  s.use('sheetingOrange'); for (const x of [-.95, .95]) { s.box(.2, .2, .06, x, 1.66, .05, .02); s.lamp(x, 1.68, 0, AMBER, .06, 'hazard', x > 0 ? .5 : 0, 2); }
}
/** One 3 m length of precast barrier, along z. */
function barrier(s: Shapes, seed: number): void {
  const shade = .88 + (seed % 97) / 97 * .16, L = 1.48, side: readonly (readonly [number, number])[] = [[.3, 0], [.3, .075], [.155, .33], [.085, .8], [.075, .84]];
  s.use('concrete', shade);
  for (const x of [-1, 1]) for (let i = 0; i + 1 < side.length; i++) { const [x0, y0] = side[i]!, [x1, y1] = side[i + 1]!; s.poly([[x * x0, y0, -L], [x * x0, y0, L], [x * x1, y1, L], [x * x1, y1, -L]], [x * (y1 - y0), x0 - x1, 0], i < 2 ? [.72, .72, .9, .9] : [.9, .9, 1, 1]); }
  s.poly([[-.075, .84, -L], [.075, .84, -L], [.075, .84, L], [-.075, .84, L]], [0, 1, 0]);
  for (const z of [-1, 1]) { s.use('concreteDark', shade); for (let i = 0; i + 1 < side.length; i++) { const [x0, y0] = side[i]!, [x1, y1] = side[i + 1]!; s.poly([[-x0, y0, z * L], [x0, y0, z * L], [x1, y1, z * L], [-x1, y1, z * L]], [0, 0, z]); } }
  if (s.detail > 0) { s.use('concreteDark', .8); for (const z of [-.75, .75]) for (const x of [-1, 1]) s.box(.02, .09, .34, x * .296, .05, z, .004); s.use('steel').cylinder('x', .1, .03, 0, .9, 0, 8); }
  s.use('sheetingOrange').box(.016, .12, .09, 0, .9, 0, .003);
}
function sign(s: Shapes, face: SignFace): void {
  const size = FACE_SIZE[face], reach = size.diamond ? size.w / Math.SQRT2 : size.h / 2, y = (size.diamond ? .55 : .75) + reach;
  // A folding stand with sandbags on its feet.
  s.use('steel'); for (const x of [-1, 1]) { s.beam([0, .3, .06], [x * .62, .03, .06 + .55], .035, .025); s.beam([0, .3, .06], [x * .62, .03, .06 - .5], .035, .025); }
  s.box(.05, y + reach * .55, .035, 0, (y + reach * .55) / 2 + .12, .035, .006).beam([-reach * .55, y, .03], [reach * .55, y, .03], .02, .03);
  s.use('earth', .9); for (const [x, z] of [[-.5, .5], [.5, .5], [0, .02]] as const) s.lathe('x', x, .1, z, [[-.2, .02], [-.16, .085], [0, .1], [.16, .085], [.2, .02]], 9, false);
  if (size.diamond) {
    const r = reach; s.use('silver', .7).poly([[0, y - r, .012], [r, y, .012], [0, y + r, .012], [-r, y, .012]], [0, 0, 1]);
    s.at(0, y, 0, () => { s.panel(face, size.w, size.h, 0, 0, 0); }, 0, 0, Math.PI / 4);
    s.use('orange'); for (const x of [-.32, .32]) s.at(x, y + r * .93, .01, () => { s.box(.24, .24, .012, 0, .1, 0, .002); }, 0, 0, x > 0 ? .7 : -.7);
  } else { s.use('silver', .7).box(size.w, size.h, .008, 0, y, .01, .002); s.panel(face, size.w, size.h, 0, y, -.004); }
}
function trailer(s: Shapes, length: number, engine = true): void {
  s.use('orange').box(1.3, .12, length, 0, .56, 0, .02); if (engine) s.box(1, .5, length * .72, 0, .86, -.02, .04); s.use('machineDark').beam([0, .5, length / 2], [0, .44, length / 2 + 1.1], .1, .1).box(.05, .4, .05, 0, .22, length / 2 + .95);
  for (const x of [-1, 1]) { wheel(s, x * .78, -.05, .31, .19, {}); s.use('machineDark').box(.28, .05, .78, x * .78, .66, -.05, .02).box(.05, .45, .05, x * .6, .25, -length / 2 + .08); s.use('lampRed').box(.16, .08, .04, x * .52, .6, -length / 2 - .01, .01); }
}
function arrowBoard(s: Shapes, x: number, y: number, z: number, points: 'left' | 'right'): void {
  const W = 2.2, H = 1.12; s.use('blackPlastic').box(W, H, .06, x, y + .35, z - .1, .02); s.use('machineDark'); for (const dx of [-.55, .55]) s.box(.07, 1.3, .07, x + dx, y - .45, z);
  s.use('sheetingOrange').box(W + .06, .035, .07, x, y + .35 + H / 2, z - .1, .01).box(W + .06, .035, .07, x, y + .35 - H / 2, z - .1, .01);
  const way = points === 'left' ? -1 : 1; let n = 0;
  // Three chevrons that light up one after the other toward the open lane.
  for (let c = 0; c < 3; c++) for (const [dx, dy] of [[0, 0], [-.17, .17], [-.17, -.17], [-.34, .34], [-.34, -.34]] as const) { s.lamp(x + way * (-.42 + c * .55 + dx + .1), y + .35 + dy, z - .15, AMBER, .052, 'arrow', c / 3, n++ === 0 ? 5 : undefined); s.use('machineDark').lathe('z', x + way * (-.42 + c * .55 + dx + .1), y + .35 + dy, z - .16, [[0, .075], [.03, .07]], 10); }
}
function messageBoard(s: Shapes, lines: readonly string[]): void {
  trailer(s, 2); s.use('machineDark').box(.14, 1.5, .14, 0, 1.55, 0, .01); s.use('blackPlastic').box(2.3, 1.45, .14, 0, 2.6, -.04, .02); s.use('orange').box(2.36, .05, .16, 0, 3.34, -.04, .01).box(2.36, .05, .16, 0, 1.86, -.04, .01);
  s.panel(`board:${lines.join('|')}`, 2.2, 1.35, 0, 2.6, -.115); s.at(0, 3.75, .1, () => { s.use('paint3', .5).box(1.5, .03, .8, 0, 0, 0, .008); s.use('steel').box(1.54, .02, .84, 0, -.02, 0, .005); }, 0, .5);
}
function lightTower(s: Shapes): void {
  trailer(s, 1.9, false); s.use('machineYellow').box(1.15, .85, 1.35, 0, 1.05, -.05, .05); s.use('blackPlastic'); for (let i = 0; i < 6; i++) s.box(.012, .035, .7, .585, .85 + i * .08, -.05, 0);
  s.use('steel').box(.11, 3, .11, 0, 2.6, -.72).box(.08, 3.1, .08, 0, 5, -.72).box(.055, 1.6, .055, 0, 7.1, -.72).beam([-.95, 7.85, -.72], [.95, 7.85, -.72], .06, .06);
  for (const x of [-.8, -.28, .28, .8]) { s.at(x, 7.75, -.8, () => { s.use('machineDark').box(.42, .3, .12, 0, 0, .06, .03); s.use('lampClear').box(.37, .25, .02, 0, 0, -.01, .005); }, 0, -.5); s.lamp(x, 7.72, -.86, WHITE, .17, 'work', 0, x === .28 ? 17 : undefined); }
}
function signal(s: Shapes, toward: 'ours' | 'theirs'): void {
  s.use('machineYellow').box(.85, .16, 1, 0, .22, .1, .02).box(.6, .55, .55, 0, .55, .25, .03); for (const x of [-1, 1]) wheel(s, x * .5, .1, .24, .15);
  s.use('steel').box(.08, 2.2, .08, 0, 1.6, 0); s.use('blackPlastic').box(.36, .82, .2, 0, 2.62, -.08, .04); s.box(.52, 1, .02, 0, 2.62, .02, .01);
  const go = toward === 'ours' ? 'signal-ours-go' as const : 'signal-theirs-go' as const, stop = toward === 'ours' ? 'signal-ours-stop' as const : 'signal-theirs-stop' as const;
  for (const [y, name] of [[2.86, 'lampRed'], [2.62, 'lampAmber'], [2.38, 'culvert']] as const) { s.use(name, .5).lathe('z', 0, y, -.19, [[-.005, .1], [.02, .1]], 18); s.use('blackPlastic').lathe('z', 0, y, -.19, [[-.16, .118], [0, .118]], 16).lathe('z', 0, y, -.19, [[0, .112], [-.16, .112]], 16); }
  s.lamp(0, 2.86, -.2, RED, .1, stop, 0, 4); s.lamp(0, 2.38, -.2, GREEN, .1, go, 0, 4);
}
function beaconBar(s: Shapes, w: number, y: number, z: number): void {
  s.use('machineDark').box(w, .05, .24, 0, y + .03, z, .01); s.use('lampAmber'); for (const x of [-1, 1]) { s.box(w * .36, .1, .2, x * w * .3, y + .1, z, .03); s.lamp(x * w * .3, y + .11, z, AMBER, .11, 'beacon', x > 0 ? .5 : 0, 6); }
}

/** A rounded mudguard over a wheel, from in front of it to behind. */
function guard(s: Shapes, x: number, z: number, r: number, width: number, paint: SwatchName, from = -.1, to = 1.1): void {
  const n = [5, 9, 14][s.detail]!, at = (k: number): readonly [number, number] => { const a = (from + (to - from) * k / n) * Math.PI; return [z + Math.cos(a) * r, r * .92 + Math.sin(a) * r]; };
  s.use(paint); for (let k = 0; k < n; k++) { const [z0, y0] = at(k), [z1, y1] = at(k + 1), out: Vec = [0, (y0 + y1) / 2 - r * .92, (z0 + z1) / 2 - z], L = x - width / 2, R = x + width / 2; s.poly([[L, y0, z0], [R, y0, z0], [R, y1, z1], [L, y1, z1]], out).poly([[L, y0 - out[1] * .05, z0 - out[2] * .05], [R, y0 - out[1] * .05, z0 - out[2] * .05], [R, y1 - out[1] * .05, z1 - out[2] * .05], [L, y1 - out[1] * .05, z1 - out[2] * .05]], [0, -out[1], -out[2]]); for (const side of [-1, 1]) { const q = x + side * width / 2; s.poly([[q, y0, z0], [q, y1, z1], [q, y1 - out[1] * .22, z1 - out[2] * .22], [q, y0 - out[1] * .22, z0 - out[2] * .22]], [side, 0, 0]); } }
}
/** Loose material heaped in a box, a bucket or a hopper: highest in the middle, uneven. */
function heap(s: Shapes, name: SwatchName, w: number, l: number, h: number, y: number, z: number, seed: number): void {
  const n = [6, 14, 22][s.detail]!, m = [5, 10, 16][s.detail]!, rows: Vec[][] = []; for (let i = 0; i <= n; i++) { const t = i / n * 2 - 1, row: Vec[] = []; for (let j = 0; j <= m; j++) { const u = j / m * 2 - 1, k = Math.max(0, 1 - Math.max(Math.abs(u), Math.abs(t)) ** 2.2) * (1 - .35 * Math.hypot(u, t)); row.push([u * w / 2, y + h * k + (k > 0 ? h * .09 * (Math.sin(u * 5.1 + seed) * Math.sin(t * 6.3 + seed * 1.7) + .6 * Math.sin(u * 11 + t * 9 + seed)) : 0), z + t * l / 2]); } rows.push(row); }
  s.skin(rows, () => [0, y - 5, z], () => name, () => 1, .3);
}
/** Road wheels, frame, mudguards and lamps of a truck along z; returns nothing, bodies go on top at about 1.05 m. */
function truckChassis(s: Shapes, front: number, rear: number, axles: readonly number[], r = .5): void {
  s.use('machineDark').box(.85, .26, front - rear - .3, 0, .93, (front + rear) / 2, .02); s.box(2.4, .22, .12, 0, .62, rear + .06, .02);
  axles.forEach((z, i) => { for (const x of [-1, 1]) { if (i === 0) wheel(s, x * 1.03, z, r, .3, { kind: 'truck' }); else { wheel(s, x * 1.07, z, r, .26, { kind: 'truck' }); s.use('rubber').cylinder('x', .26, r, x * .78, r, z, 22); } } });
  s.use('blackPlastic'); for (const z of axles.slice(-1)) for (const x of [-1, 1]) s.box(.6, .55, .02, x * .95, .55, z - r - .16, .004);
  s.use('steel').cylinder('z', .95, .27, -.88, .78, axles[0]! - 1.25, 18); s.use('machineDark').box(.5, .5, .7, .885, .78, axles[0]! - 1.2, .03);
  for (const x of [-1, 1]) { s.use('lampRed').box(.32, .13, .05, x * .95, .82, rear - .02, .015); s.use('sheetingRed').box(.3, .06, .01, x * .5, .66, rear - .005, 0); }
}
/** A cab-over or conventional cab, its front at `front`. */
function cab(s: Shapes, front: number, paint: SwatchName, options: { /** Where the front axle is from the windscreen, and the mudguards' size. */ axle?: number; wheelR?: number; bonnet?: number; crew?: number; broken?: boolean; height?: number; w?: number; lower?: SwatchName } = {}): void {
  const nose = options.bonnet ?? 0, W = options.w ?? 2.3, top = options.height ?? 2.85, back = front - nose - 1.55 - (options.crew ?? 0), wind = front - nose, half = W / 2;
  if (nose) {
    s.use(paint).slab([[wind + .02, 1.95], [front - .12, 1.62], [front, 1.5], [front, .95], [wind - .1, .95], [wind - .1, 1.95]], 0, W * .66); s.box(W * .95, .5, nose * .95, 0, 1.12, front - nose * .5, .12);
    s.use('chrome').box(W * .44, .57, .05, 0, 1.246, front + .01, .02); s.use('blackPlastic'); for (let i = 0; i < 7; i++) s.box(W * .4, .025, .02, 0, 1.02 + i * .075, front + .038, .003);
  } else { s.use('blackPlastic').box(W * .62, .42, .05, 0, 1.28, front + .01, .02); s.use('machineDark'); for (let i = 0; i < 4; i++) s.box(W * .58, .03, .02, 0, 1.16 + i * .085, front + .04, .004); }
  // Shell with a raked windscreen, side windows and doors.
  const rake = .26, outline: [number, number][] = [[back, .95], [back, top], [wind - rake - .12, top], [wind - rake, top - .06], [wind, 1.78], [wind, .95]];
  s.use(paint).slab(outline, 0, W); if (options.lower) s.use(options.lower).box(W + .02, .5, wind - back + .02, 0, 1.2, (wind + back) / 2, .02);
  const glaze = options.broken ? .062 : .016, pane = (u: number, v: number): Vec => [half * (.88 - .04 * v) * (u * 2 - 1), 1.86 + (top - 2) * v, wind - .032 + glaze + (.051 - rake) * v];
  s.use('glass').poly([pane(0, 0), pane(1, 0), pane(1, 1), pane(0, 1)], [0, .27, 1]); if (options.broken) cracks(s, pane, [0, .26, .96], sceneRandom(11));
  const rows = options.crew ? 2 : 1, doorL = options.crew ? (wind - rake - back - .15) / 2 : wind - rake - back - .3;
  for (const x of [-1, 1]) {
    for (let i = 0; i < rows; i++) {
      const z1 = wind - rake - .04 - i * (doorL + .06), z0 = z1 - doorL + .1; s.use('glass').poly([[x * (half + .004), 1.86, z0], [x * (half + .004), 1.86, z1 + (i ? 0 : .14)], [x * (half + .004), top - .24, z1 - .02], [x * (half + .004), top - .24, z0]], [x, 0, 0]);
      s.use('blackPlastic', .7); for (const z of [z0 - .06, z1 + .1]) s.box(.008, top - 1.35, .014, x * (half + .003), (top + 1.1) / 2 - .06, z, 0); s.use('chrome').box(.03, .035, .2, x * (half + .014), 1.62, z0 + .14, .008);
    }
    s.use('blackPlastic').box(.06, .55, .2, x * (half + .3), 2.12, wind - .16, .03).beam([x * half, 2.38, wind - .2], [x * (half + .3), 2.36, wind - .16], .03, .03).beam([x * half, 1.88, wind - .2], [x * (half + .3), 1.9, wind - .16], .03, .03);
    s.use('steel').box(.36, .05, .5, x * (half - .16), .62, wind - .72, .01).box(.3, .05, .5, x * (half - .13), .95, wind - .72, .01);
    s.use('lampClear').box(.36, .2, .06, x * half * .76, 1.06, front + .02, .03); s.use('lampAmber').box(.09, .16, .08, x * half * .98, 1.06, front - .02, .02);
  }
  if (nose) for (const x of [-1, 1]) guard(s, x * (half - .17), wind + (options.axle ?? -.25), options.wheelR ?? .62, .42, paint);
  s.use('glass').box(W * .5, .42, .02, 0, top - .55, back - (options.broken ? .028 : .005), .005); s.use('blackPlastic', .8).box(W * .54, .025, .03, 0, top - .33, back - (options.broken ? .03 : .006), .004).box(W * .54, .025, .03, 0, top - .77, back - (options.broken ? .03 : .006), .004);
  // Sun visor, wipers and grab handles.
  s.use('machineDark').box(W * .86, .03, .2, 0, top - .06, wind - rake + .1, .01); for (const x of [-.42, .3]) s.beam([x * half, 1.84, wind + .012], [x * half + .36, 1.98, wind - .02], .018, .012); s.use('chrome'); for (const x of [-1, 1]) s.bar([x * (half + .035), 1.3, back + .12], [x * (half + .035), 2.2, back + .12], .014, 6);
  s.use('chrome').box(W * 1.02, .3, .22, 0, .72, front + .04, .05); s.use('lampAmber'); for (const x of [-.7, -.35, 0, .35, .7]) s.box(.12, .05, .06, x, top + .02, wind - rake - .08, .012);
}
function dumpTruck(s: Shapes, raised: boolean): void {
  truckChassis(s, 4, -4, [2.75, -1.75, -3.05], .52); cab(s, 4.05, 'machineWhite', { bonnet: 1.05, w: 2.3, axle: -.25 }); beaconBar(s, .9, 2.86, 1.8);
  const box = () => {
    s.use('machineDark').box(2.1, .16, 4.9, 0, .1, 2.45, .02); s.use('orange').box(.08, 1.35, 4.9, -1.18, .85, 2.45, .02).box(.08, 1.35, 4.9, 1.18, .85, 2.45, .02).box(2.42, 1.75, .08, 0, 1.05, 4.92, .02).box(2.42, .06, .85, 0, 1.92, 5.3, .02);
    s.at(0, 1.5, .02, () => { s.use('orange').box(2.42, 1.35, .07, 0, -.68, 0, .02); s.use('machineDark'); for (const x of [-.8, 0, .8]) s.box(.07, 1.3, .05, x, -.68, -.05); }, 0, raised ? .5 : 0);
    s.use('orange', .82); for (let i = 0; i < 6; i++) for (const x of [-1, 1]) s.box(.07, 1.3, .09, x * 1.24, .85, .25 + i * .88, .01);
    heap(s, 'asphaltHot', 2.28, raised ? 3 : 4.8, raised ? .4 : .55, raised ? .35 : 1.25, raised ? 1.55 : 2.46, 3);
  };
  s.at(0, 1.1, -4, box, 0, raised ? .62 : 0);
  if (raised) s.use('chrome').bar([0, 1.05, -.2], [0, 2.75, .05], .09, 12);
}
function crashTruck(s: Shapes, points: 'left' | 'right'): void {
  s.at(0, 0, 1.4, () => { truckChassis(s, 3.7, -3.4, [2.5, -2.2], .5); cab(s, 3.75, 'machineYellow', { w: 2.2, height: 2.75 }); s.use('machineDark').box(2.35, .12, 4.9, 0, 1.14, -.75, .02); s.use('concrete', .9).box(1.5, .8, 1.6, 0, 1.6, .3, .03); s.use('machineYellow'); for (const x of [-1, 1]) s.box(.05, .45, 4.87, x * 1.16, 1.4, -.75, .01); beaconBar(s, 1.1, 2.77, 2.4); });
  arrowBoard(s, 0, 2.75, -1.55, points);
  // The crash cushion folded down behind it, with chevrons to the traffic.
  s.use('machineYellow').box(2.2, .62, 2.9, 0, .68, -3.6, .04); s.use('machineDark').box(2.3, .1, 2.95, 0, .36, -3.6, .02); s.use('blackPlastic', .8); for (let i = 1; i < 4; i++) s.box(2.215, .64, .02, 0, .68, -5.05 + i * .72, 0);
  for (const x of [-1, 1]) { stripes(s, 1.08, .6, x * .55, .68, -5.062, 'sheetingRed', 'sheetingWhite', x); s.lamp(x * .98, 1.02, -5.05, RED, .05, 'steady', 0); }
}

function tracks(s: Shapes, x: number, length: number, height: number, width: number): void {
  const r = height / 2, half = length / 2 - r, n = [22, 40, 54][s.detail]!, around = 4 * half + 2 * Math.PI * r;
  const at = (d: number): readonly [number, number, number] => { const t = ((d % around) + around) % around; if (t < 2 * half) return [-half + t, 2 * r, 0]; if (t < 2 * half + Math.PI * r) { const a = (t - 2 * half) / r; return [half + Math.sin(a) * r, r + Math.cos(a) * r, a]; } if (t < 4 * half + Math.PI * r) return [half - (t - 2 * half - Math.PI * r), 0, Math.PI]; const a = (t - 4 * half - Math.PI * r) / r; return [-half - Math.sin(a) * r, r - Math.cos(a) * r, Math.PI + a]; };
  s.use('wornSteel', .55); for (let i = 0; i < n; i++) { const [z, y, a] = at(i / n * around); s.at(x, y, z, () => { s.box(width, .05, around / n * .86, 0, -.03, 0, .008).box(width, .045, .035, 0, .01, 0, 0); }, 0, a === 0 ? 0 : -a); }
  s.use('machineDark').box(width * .7, height * .55, length - height * 1.1, x, r, 0, .04); s.use('machineDark', 1.3); for (const z of [-half, half]) s.cylinder('x', width * .62, r * .84, x, r, z, 18); for (let i = 1; i < 6; i++) s.cylinder('x', width * .6, r * .36, x, r * .42, -half + i * half / 3, 10);
}
function excavator(s: Shapes, random: () => number): void {
  for (const x of [-1, 1]) tracks(s, x * 1.12, 4.2, .92, .6); s.use('machineDark').box(1.6, .4, 2.2, 0, .72, 0, .04).cylinder('y', .22, .62, 0, 1.0, 0, 20);
  const slew = -.35 + random() * .7;
  s.at(0, 1.1, 0, () => {
    s.use('machineYellow').box(2.7, .22, 3.1, 0, .12, -.45, .04).slab([[-2.35, .2], [-2.45, .7], [-2.35, 1.32], [-1.1, 1.42], [-1.1, .2]], 0, 2.72).box(1.1, 1.05, 1.9, .8, .72, -.15, .1); s.use('blackPlastic'); for (let i = 0; i < 7; i++) s.box(.012, .04, .85, 1.365, .5 + i * .09, -1.7, 0).box(.012, .04, .85, -1.365, .5 + i * .09, -1.7, 0);
    s.use('machineDark').cylinder('y', .45, .06, .9, 1.6, -1.6, 10);
    // Cab with glass on every side.
    s.use('machineYellow').box(.98, .42, 1.75, -.82, .42, .35, .05).box(.98, 1.2, .62, -.82, 1.2, -.22, .05).box(1.02, .09, 1.82, -.82, 2.02, .33, .04); s.use('glass').slab([[.02, .66], [1.2, .66], [1.22, 1.35], [1.02, 1.98], [.02, 1.98]], -.82, .92); s.use('machineDark'); for (const x of [-1.29, -.35]) s.beam([x, .62, 1.2], [x, 1.35, 1.23], .06, .06).beam([x, 1.33, 1.23], [x, 2, 1.03], .06, .06).box(.05, 1.35, .07, x, 1.32, .08, .01).box(.05, .05, 1.15, x, 1.18, .62, .01); s.use('chrome').box(.03, .04, .2, -1.33, 1.1, .24, .008); s.use('machineDark').bar([-1.36, 1.25, 1.1], [-1.36, 1.9, 1.1], .02, 6).box(.05, .3, .18, -1.46, 1.9, 1.16, .02);
    // Handrail, steps, exhaust and work lamps.
    s.use('machineDark').bar([1.3, 1.25, .75], [1.3, 1.75, .75], .02, 6).bar([1.3, 1.75, .75], [1.3, 1.75, -.9], .02, 6).bar([1.3, 1.75, -.9], [1.3, 1.35, -.9], .02, 6); s.use('lampClear'); for (const x of [-1.05, -.6]) s.box(.16, .1, .06, x, 2.12, 1.2, .02); s.use('sheetingRed').box(.5, .08, .01, -.9, .9, -2.44, 0).box(.5, .08, .01, .9, .9, -2.44, 0);
    beaconBar(s, .42, 2.06, -.1);
    // Boom, stick and bucket, resting on the ground ahead.
    const knee: Vec = [.12, 3.35, 3], tip: Vec = [.12, 1.05, 4.9];
    s.use('machineYellow').beam([.12, .55, .75], [.12, 2.75, 1.75], .42, .56).beam([.12, 2.6, 1.6], knee, .4, .52).beam([.12, 3.62, 2.66], tip, .3, .42); s.at(.12, 2.72, 1.72, () => { s.cylinder('x', .43, .33, 0, 0, 0, 20); }); s.use('machineDark').cylinder('x', .55, .13, knee[0], knee[1], knee[2], 14).cylinder('x', .5, .1, tip[0], tip[1], tip[2], 12);
    s.use('machineDark'); for (const x of [-.24, .48]) s.bar([x, .6, 1.15], [x, 1.75, 1.7], .085, 10); s.use('chrome'); for (const x of [-.24, .48]) s.bar([x, 1.7, 1.68], [x, 2.6, 2.05], .05, 10); s.use('machineDark').bar([.12, 3.12, 1.62], [.12, 3.62, 2.2], .085, 10); s.use('chrome').bar([.12, 3.6, 2.18], [.12, 3.84, 2.46], .045, 8); s.use('machineYellow').box(.2, .36, .3, .12, 3.76, 2.56, .04); s.use('machineDark').bar([.12, 3.54, 3.17], [.12, 2.55, 4.03], .075, 10); s.use('chrome').bar([.12, 2.6, 3.99], [.12, 1.88, 4.62], .045, 8); s.use('machineYellow').box(.2, .2, .2, .12, 3.44, 3.06, .03).beam([.02, 1.62, 4.45], [.02, 1.86, 4.66], .06, .12).beam([.22, 1.62, 4.45], [.22, 1.86, 4.66], .06, .12); s.use('machineDark').beam([.12, 1.84, 4.64], [.12, 1.0, 5.12], .1, .1);
    s.at(.12, 1.0, 4.9, () => { // The bucket: a curved back between two cheeks, open toward the machine, teeth on its lip.
      const back: readonly (readonly [number, number])[] = [[-.12, .1], [.26, .12], [.5, -.12], [.58, -.45], [.48, -.78], [.2, -1.02], [-.2, -1.06], [-.52, -.92]];
      s.use('wornSteel'); for (let i = 0; i + 1 < back.length; i++) { const [z0, y0] = back[i]!, [z1, y1] = back[i + 1]!, out: Vec = [0, z0 - z1, y1 - y0]; const n: Vec = out[1] * (y0 + .45) + out[2] * (z0 - .1) < 0 ? [0, -out[1], -out[2]] : out; const q: Vec[] = [[-.58, y0, z0], [.58, y0, z0], [.58, y1, z1], [-.58, y1, z1]]; s.poly(q, n).poly(q, [0, -n[1], -n[2]], [.55, .55, .55, .55]); }
      for (const x of [-.58, .58]) for (const side of [-1, 1]) s.use('wornSteel', side * x > 0 ? 1 : .55).poly(back.map(([z, y]) => [x + side * .015, y, z] as const), [side, 0, 0]);
      s.use('steel', .8).box(1.18, .05, .16, 0, -.93, -.55, .01); for (let i = 0; i < 5; i++) s.slab([[-.84, -.88], [-.56, -.98], [-.5, -.86], [-.6, -.84]], -.48 + i * .24, .1); s.use('machineDark').cylinder('x', .42, .07, 0, 0, 0, 12); for (const x of [-.16, .16]) s.box(.05, .3, .34, x, .06, .1, .01);
    });
  }, slew);
}
function paver(s: Shapes): void {
  for (const x of [-1, 1]) tracks(s, x * .95, 3, .72, .36); s.use('machineYellow').box(2.3, .95, 2.9, 0, 1.12, -.2, .06).box(2.36, .1, 2.2, 0, 1.66, -.5, .03);
  // Hopper in front, taking the mix from the truck.
  s.use('machineYellow', .9); for (const x of [-1, 1]) s.poly([[x * .75, .72, 1.25], [x * .75, .72, 3], [x * 1.5, 1.35, 3], [x * 1.5, 1.35, 1.25]], [-x, 1, 0]).poly([[x * .75, .71, 1.25], [x * .75, .71, 3], [x * 1.5, 1.34, 3], [x * 1.5, 1.34, 1.25]], [x, -1, 0]).box(.05, .3, 1.75, x * 1.5, 1.48, 2.12, .01);
  s.use('machineDark').box(1.6, .1, 1.8, 0, .68, 2.1, .02); heap(s, 'asphaltHot', 2.15, 1.66, .62, .84, 2.12, 2); s.use('machineDark'); for (const x of [-.7, .7]) s.beam([x, .55, 2.6], [x, .5, 3.08], .1, .16); s.use('machineDark').cylinder('x', 2.1, .1, 0, .5, 3.1, 12);
  // Screed, auger and walkway behind.
  s.use('machineDark').box(3.1, .45, .7, 0, .3, -2.35, .03).box(3.1, .05, .5, 0, .55, -2.95, .01); s.use('steel').cylinder('x', 2.8, .16, 0, .32, -1.85, 12); s.use('machineYellow').box(3.12, .3, .3, 0, .72, -2.3, .03);
  // Operator's platform with a canopy, seats and rails.
  s.use('machineDark'); for (const x of [-1.05, 1.05]) for (const z of [-1.5, .4]) s.box(.06, 1.75, .06, x, 2.5, z, .01); s.use('machineWhite').box(2.5, .07, 2.4, 0, 3.4, -.55, .03); s.use('seat'); for (const x of [-.75, .75]) s.box(.45, .12, .45, x, 2.05, -.75, .04).box(.45, .5, .1, x, 2.32, -1, .04); s.use('machineDark').box(1.9, .35, .3, 0, 2.05, -.1, .04).cylinder('y', .5, .05, .5, 2, .7, 10);
  beaconBar(s, .5, 3.44, -.4);
}
function roller(s: Shapes): void {
  for (const z of [1.65, -1.65]) { s.use('steel', .62).lathe('x', 0, .62, z, [[-.98, .6], [-.96, .62], [.96, .62], [.98, .6]], 34); s.use('machineDark').cylinder('x', 1.99, .24, 0, .62, z, 16); s.use('machineYellow'); for (const x of [-1, 1]) s.beam([x * 1.04, .62, z], [x * 1.0, 1.32, z - Math.sign(z) * .35], .09, .34); s.box(2.15, .3, .5, 0, 1.4, z - Math.sign(z) * .2, .05); s.use('blackPlastic').box(1.9, .04, .06, 0, 1.12, z + Math.sign(z) * .52, .005); }
  s.use('machineYellow').box(1.5, .75, 1.5, 0, 1.1, 1.1, .08).box(1.45, .55, 1.7, 0, 1.05, -.8, .06); s.use('machineDark').box(.7, .5, .5, 0, .85, .12, .03).box(1.7, .08, 1.6, 0, 1.38, -.55, .02); s.use('seat').box(.5, .14, .48, 0, 1.7, -.75, .04).box(.5, .55, .12, 0, 2, -1.02, .04); s.use('machineDark').box(.6, .55, .25, 0, 1.75, .1, .05).lathe('y', 0, 2.05, -.12, [[0, .2], [.025, .2]], 16);
  for (const x of [-.75, .75]) for (const z of [-1.35, .2]) s.box(.06, 1.6, .06, x, 2.15, z, .01); s.use('machineWhite').box(1.85, .07, 2.05, 0, 2.95, -.55, .03); beaconBar(s, .42, 2.98, -.5);
}
function loader(s: Shapes): void {
  for (const z of [1.5, -1.5]) for (const x of [-1, 1]) wheel(s, x * 1.02, z, .76, .55, { rim: 'machineYellow', kind: 'machine' });
  s.use('machineYellow').slab([[-3.1, 1.05], [-3.1, 1.75], [-2.8, 1.95], [-1.1, 2.05], [-.9, 1.05]], 0, 1.55); s.use('machineDark').box(2.0, .5, .5, 0, .95, -3.15, .06).box(1, .5, 1.5, 0, .95, .3, .04); s.use('blackPlastic'); for (let i = 0; i < 6; i++) s.box(1.2, .035, .012, 0, 1.2 + i * .09, -3.11, 0);
  for (const x of [-1, 1]) for (const z of [1.5, -1.5]) guard(s, x * 1.02, z, .95, .58, 'machineYellow', z > 0 ? .3 : .12, z > 0 ? .95 : .72); s.use('machineDark'); for (const x of [-1, 1]) { s.box(.42, .04, .3, x * .98, .75, -.1, .01).box(.42, .04, .3, x * .98, 1.08, -.1, .01); s.bar([x * .82, 1.3, .3], [x * .82, 2.4, .3], .018, 6); } s.use('lampClear'); for (const x of [-.6, .6]) s.box(.2, .13, .08, x, 3.02, .6, .02).box(.2, .16, .1, x * 1.1, 1.95, .5, .03); s.use('machineDark').cylinder('y', .7, .06, .45, 2.3, -1.9, 10); s.use('machineYellow').box(1.5, .9, 1.35, 0, 1.55, -.25, .08).box(1.7, .09, 1.6, 0, 3.12, -.25, .04); s.use('glass').box(1.42, 1.08, 1.3, 0, 2.54, -.25, .03); s.use('machineDark'); for (const x of [-.72, .72]) for (const z of [-.92, .42]) s.box(.07, 1.1, .07, x, 2.54, z, .01); beaconBar(s, .5, 3.18, -.5);
  s.use('machineYellow'); for (const x of [-.5, .5]) s.beam([x, 1.6, .75], [x, 1.35, 2.2], .16, .32).beam([x, 1.4, 2.1], [x, .55, 2.95], .16, .28); s.use('chrome').bar([0, 1.55, .9], [0, 1.4, 2.1], .06, 10); s.use('machineDark').box(1.2, .2, .2, 0, 1.0, 2.5, .03);
  s.at(0, .2, 3.1, () => { s.use('wornSteel'); s.poly([[-1.35, .05, -.15], [1.35, .05, -.15], [1.35, .02, .95], [-1.35, .02, .95]], [0, 1, 0]).poly([[-1.35, .04, -.15], [1.35, .04, -.15], [1.35, 0, .95], [-1.35, 0, .95]], [0, -1, 0]).box(2.7, .95, .06, 0, .52, -.18, .01); for (const x of [-1.35, 1.35]) s.poly([[x - .02, .02, .95], [x - .02, .05, -.18], [x - .02, 1, -.18], [x - .02, .85, .15]], [-1, 0, 0]).poly([[x + .02, .02, .95], [x + .02, .05, -.18], [x + .02, 1, -.18], [x + .02, .85, .15]], [1, 0, 0]); heap(s, 'earth', 2.6, 1, .75, .06, .28, 5); });
}
function pipes(s: Shapes, random: () => number): void {
  const steel = random() < .5, r = .28, spots: [number, number][] = [[-.6, r], [0, r], [.6, r], [-.3, r + r * 1.75], [.3, r + r * 1.75]]; s.use('timber'); for (const z of [-1.9, 1.9]) s.box(2, .09, .12, 0, .045, z);
  for (const [x, y] of spots) { const dz = (random() - .5) * .3; s.use(steel ? 'pipeSteel' : 'culvert').lathe('z', x, y + .09, dz, [[-3, r * .86], [-3, r], [3, r], [3, r * .86]], 20, true, true).lathe('z', x, y + .09, dz, [[-3, r * .86], [3, r * .86]], 20, true, true, true); if (!steel && s.detail > 0) for (let i = -13; i <= 13; i++) s.use('culvert', .85).lathe('z', x, y + .09, dz + i * .22, [[-.05, r], [0, r + .018], [.05, r]], 18, true, true); }
  s.use('timber'); for (const x of [-.93, .93]) for (const z of [-1.9, 1.9]) s.box(.12, .14, .16, x, .16, z);
}
/** A heap of fill: a rough mound, tapering to nothing at its edge. */
function earth(s: Shapes, length: number, random: () => number): void {
  const n = [14, 40, 64][s.detail]!, m = [8, 20, 28][s.detail]!, half = 1.65, tall = 1.25 + random() * .4, wave = Array.from({ length: 7 }, () => [random() * 5 - 2.5, random() * 5 - 2.5, random() * 6.3] as const), rows: Vec[][] = [];
  for (let i = 0; i <= n; i++) { const row: Vec[] = [], t = i / n * 2 - 1; for (let j = 0; j <= m; j++) { const u = j / m * 2 - 1, edge = Math.max(0, 1 - Math.hypot(u, Math.abs(t) ** 3)), z = t * length / 2, x = u * half; let bump = 0; for (const [a, b, c] of wave) bump += Math.sin(x * a * 2.3 + z * b * 1.9 + c); row.push([x, Math.min(1, edge * 1.35) * tall * (.86 + .2 * Math.sin(z * .9 + wave[0]![2])) + bump * .028 * Math.min(1, edge * 4) - .02, z]); } rows.push(row); }
  s.skin(rows, i => [0, -2, rows[i]![0]![2]], () => 'earth', p => (.62 + .3 * Math.min(1, p[1])) * (1 + .3 * wave.reduce((sum, [a, b, c]) => sum + Math.sin(p[0] * a * 3.1 + p[2] * b * 2.7 + c), 0) / 3.5), .2);
  if (s.detail > 0) for (let i = 0; i < 46; i++) { const a = random() * 6.3, r = .05 + random() * .09; s.use(random() < .6 ? 'earth' : 'gravel', .8 + random() * .3).lathe('y', Math.cos(a) * (half - .1 + random() * .25), r * .3, Math.sin(a) * (length / 2 - .2 + random() * .3), [[-r, .001], [-r * .4, r], [r * .5, r * .8], [r, .001]], 6, false); }
}
/** Paving laid in strips so it follows the road (the renderer drapes it); thin, with a visible edge. */
function mat(s: Shapes, length: number, width: number, name: SwatchName, high: number): void {
  const parts = Math.max(2, Math.ceil(length / 4)), half = width / 2;
  for (let i = 0; i < parts; i++) { const z0 = -length / 2 + i / parts * length, z1 = z0 + length / parts; s.use(name, .95 + (i % 3) * .035).poly([[-half, high, z0], [half, high, z0], [half, high, z1], [-half, high, z1]], [0, 1, 0]); for (const x of [-1, 1]) s.poly([[x * half, high, z0], [x * half, high, z1], [x * (half + .05), 0, z1], [x * (half + .05), 0, z0]], [x, 1, 0]); }
}

/** The game's own Aca Police patrol car (road-vehicles.ts) stands here, put in by the renderer; these are its lamps: blue on its left, red on its right, as on its light bar. */
function police(s: Shapes): void {
  for (const x of [-1, 1]) { const color = x < 0 ? BLUE : RED, now = x < 0 ? 'police-a' : 'police-b'; for (const dx of [.18, .48]) s.lamp(x * dx, 1.64, -.1, color, .09, now, dx, dx > .3 ? 8 : undefined); s.lamp(x * .2, .72, 2.53, color, .045, now, 0); s.lamp(x * .36, .74, -2.53, color, .045, now, 0); }
}
function warning(s: Shapes, x: number, y: number, z: number, color: Vec, pattern: 'police-a' | 'police-b', size = .09, pool?: number): void { s.lamp(x, y, z, color, size, pattern, 0, pool); }
function ambulance(s: Shapes): void {
  const p = bodyPoints('van'); // A van cab with a square body behind it.
  truckChassis(s, 3.1, -3.2, [2.05, -1.95], .4); s.at(0, .06, .28, () => cab(s, 2.95, 'ambulanceWhite', { bonnet: .8, height: 2.62, w: 2.05 }));
  s.use('ambulanceWhite').box(2.3, 2.05, 4, 0, 1.95, -1.15, .07); s.use('ambulanceStripe').box(2.316, .26, 3.86, 0, 1.55, -1.15, .02); s.use('policeBlue').box(2.312, .06, 3.86, 0, 1.76, -1.15, .01);
  for (const x of [-1, 1]) { s.use('glass').box(.012, .42, .95, x * 1.152, 2.35, .1, .01); s.use('blackPlastic', .8).box(.01, 1.75, .012, x * 1.157, 1.9, -.45, 0).box(.01, 1.75, .012, x * 1.157, 1.9, .65, 0); s.use('chrome').box(.03, .05, .18, x * 1.16, 1.7, -.3, .01); s.use('glass').box(.62, .5, .012, x * .52, 2.4, -3.157, .01); s.use('lampRed').box(.16, .3, .03, x * 1.02, 1.25, -3.165, .01); warning(s, x * 1.0, 2.82, -3.19, RED, x < 0 ? 'police-a' : 'police-b', .09, 5); warning(s, x * .95, 2.82, .89, x < 0 ? RED : WHITE, x < 0 ? 'police-b' : 'police-a', .08, x < 0 ? 6 : undefined); warning(s, x * 1.18, 2.8, -2.9, RED, 'police-a', .07); s.use('lampRed').box(.2, .12, .03, x * 1.0, 2.82, -3.165, .02).box(.2, .12, .03, x * .95, 2.82, .865, .02); }
  s.use('blackPlastic', .8).box(.012, 1.9, .012, 0, 1.92, -3.156, 0); stripes(s, 2.2, .5, 0, 1.2, -3.157, 'ambulanceStripe', 'fireYellow'); s.use('steel').box(2.2, .08, .32, 0, .66, -3.3, .02); void p;
}
function fireEngine(s: Shapes): void {
  truckChassis(s, 4.6, -4.55, [2.75, -2.35], .54); cab(s, 4.62, 'fireRed', { w: 2.42, crew: 1.25, height: 2.95 });
  s.use('fireRed').box(2.44, 1.75, 1.15, 0, 1.95, 1.15, .04).box(2.46, 1.95, 4.35, 0, 2.02, -2.3, .05);
  // Roller shutters over the lockers, reflective band, pump panel, ladder and hose on top.
  for (const x of [-1, 1]) {
    s.use('steel'); for (let i = 0; i < 3; i++) { const z = -.95 - i * 1.35; s.box(.02, 1.2, 1.2, x * 1.235, 2.2, z, .01); s.use('silver', .8); if (s.detail > 0) for (let k = 0; k < 9; k++) s.box(.012, .012, 1.18, x * 1.247, 1.66 + k * .13, z, 0); s.use('chrome').box(.03, .035, .5, x * 1.25, 1.62, z, .008); s.use('steel'); }
    s.box(.02, 1.1, .8, x * 1.225, 2.05, 1.15, .01); s.use('blackPlastic'); for (const [y, z] of [[2.35, .95], [2.35, 1.3], [2.05, .95], [2.05, 1.3]] as const) s.lathe('x', x * 1.24, y, z, [[0, .09], [x * .03, .085]], 14); s.use('chrome'); for (const z of [.95, 1.3]) s.lathe('x', x * 1.24, 1.72, z, [[0, .07], [x * .12, .07]], 14);
    s.use('fireYellow').box(.014, .17, 8.2, x * 1.236, 1.24, -.35, .002); s.use('sheetingWhite').box(.015, .05, 8.2, x * 1.236, 1.38, -.35, .001);
    warning(s, x * .8, 3.18, 3, RED, x < 0 ? 'police-a' : 'police-b', .12, 8); warning(s, x * .3, 3.18, 3, x < 0 ? RED : WHITE, x < 0 ? 'police-b' : 'police-a', .1); warning(s, x * 1.05, 3.1, -4.5, RED, x < 0 ? 'police-b' : 'police-a', .1, 7); warning(s, x * .8, 1.05, 4.75, RED, x < 0 ? 'police-a' : 'police-b', .055); s.use('lampRed').lathe('y', x * 1.05, 3.02, -4.4, [[0, .11], [.16, .1], [.18, .05]], 14);
    s.use('steel').beam([x * .42 + .45, 3.2, -4.3], [x * .42 + .45, 3.2, .2], .05, .09);
  }
  for (let i = 0; i < 13; i++) s.use('steel').box(.8, .035, .035, .45, 3.2, -4.15 + i * .35, 0); s.use('sheetingWhite', .7).box(.85, .2, 3.4, -.6, 3.05, -2.2, .06); s.use('steel').box(2.3, .04, 4.3, 0, 2.995, -2.3, .005);
  s.use('blackPlastic').box(1.9, .06, .32, 0, 3.0, 3, .015); s.use('lampRed').box(.8, .13, .28, -.48, 3.1, 3, .04).box(.8, .13, .28, .48, 3.1, 3, .04); stripes(s, 2.4, 1.6, 0, 1.95, -4.482, 'sheetingRed', 'fireYellow'); s.use('steel').box(2.38, .09, .4, 0, .7, -4.7, .02).box(.8, 1.35, .03, 0, 2.05, -4.5, .02);
}
function towTruck(s: Shapes): void {
  truckChassis(s, 4.2, -4.1, [2.95, -2.2], .47); cab(s, 4.25, 'towBlue', { bonnet: .95, w: 2.2, height: 2.6 }); s.use('steel').box(2.3, .14, 5.7, 0, 1.18, -1.3, .02); s.use('steel', .8); for (const x of [-1, 1]) s.box(.09, .16, 5.66, x * 1.12, 1.283, -1.3, .02); if (s.detail > 0) for (let i = 0; i < 12; i++) s.box(2.1, .012, .05, 0, 1.257, -3.9 + i * .46, 0);
  s.use('towBlue').box(2.2, .95, .1, 0, 1.75, 1.52, .02); s.use('machineDark').cylinder('x', .7, .16, 0, 1.45, 1.25, 14).box(.9, .3, .4, 0, 1.38, 1.25, .03); s.use('machineDark').box(.5, .5, 1.1, .95, .8, .6, .03).box(.5, .5, 1.1, -.95, .8, .6, .03);
  s.at(0, 0, 0, () => beaconBar(s, 1.5, 2.62, 1.95)); for (const x of [-1, 1]) s.lamp(x * .95, 1.05, -4.2, AMBER, .06, 'hazard', 0, 3);
}
/** A delivery truck that has hit something: the cab crushed, the box racked over and its side torn. */
function crashedTruck(s: Shapes, paint: SwatchName, seed: number, random: () => number): void {
  truckChassis(s, 5.7, -5.8, [4.2, -3.6], .5);
  const phase = random() * 6; s.bend = p => { const t = Math.max(0, Math.min(1, (p[2] - 3.7) / 1.9)); return [p[0] + Math.sin(p[1] * 3.1 + phase) * .1 * t + t * .12, p[1] + Math.sin(p[2] * 3.7 + p[0] * 2.3 + phase) * .09 * t - t * .06, p[2] - (p[2] - 3.7) * .36 * t + Math.sin(p[0] * 4.3 + p[1] * 2.1 + phase) * .11 * t]; };
  cab(s, 5.8, paint, { w: 2.35, height: 2.75, broken: true }); s.bend = null;
  s.at(0, 1.15, -1.2, () => {
    s.use('machineWhite').box(2.5, 2.55, 7.6, 0, 1.3, -.4, .03); s.use('silver'); for (let i = 0; i < 10; i++) for (const x of [-1, 1]) s.box(.034, 2.5, .05, x * 1.26, 1.3, -4 + i * .8, .005); s.box(2.54, .1, 7.65, 0, .05, -.4, .01).box(2.54, .07, 7.65, 0, 2.58, -.4, .01);
    s.use(paint); for (const x of [-1, 1]) s.box(.015, .35, 7.4, x * 1.256, .75, -.4, .002); s.use('steel'); for (const x of [-.62, .62]) s.box(.04, 2.3, .04, x, 1.3, -4.24, .005); s.use('blackPlastic').box(.014, 2.4, .012, 0, 1.3, -4.215, 0);
    s.use('soot').poly([[-1.27, .9, 1.6], [-1.27, .5, 2.8], [-1.27, 1.6, 3.2], [-1.27, 2.1, 2.2], [-1.27, 1.7, 1.5]], [-1, 0, 0]); s.use('silver'); for (let i = 0; i < 5; i++) s.at(-1.3, 1 + random() * .9, 1.7 + i * .3, () => { s.box(.012, .28, .3, -.05, 0, 0, .002); }, random() - .5, random() * .8 - .4, .5 + random() * .6);
  }, 0, 0, .045);
  s.use('machineWhite'); for (let i = 0; i < 5; i++) s.at(-1.9 - random() * .5, .22, -2 + i * 1.1 + random() * .4, () => { s.use('timber', .9 + random() * .3).box(.55, .4, .45, 0, 0, 0, .01); }, random() * 6.3); void seed;
}
function debris(s: Shapes, spread: number, random: () => number, count: number): void {
  const names: readonly SwatchName[] = ['blackPlastic', 'blackPlastic', 'silver', 'lampRed', 'lampClear', 'crazedGlass', 'crazedGlass', 'bareMetal'];
  for (let i = 0; i < count; i++) {
    const a = random() * 6.3, r = Math.sqrt(random()), x = Math.cos(a) * r * Math.min(1.9, spread * .5), z = Math.sin(a) * r * spread, name = names[Math.floor(random() * names.length)]!, size = .015 + random() ** 4 * .24;
    s.at(x, .012 + size * .12, z, () => { s.use(name, .8 + random() * .3); const t: Vec[] = [[-size * .6, 0, -size * .4], [size * .7, size * .18, -size * .2], [size * .2, size * .1, size * .7]]; s.poly(t, [0, 1, .1]).poly(t, [0, -1, -.1]); if (size > .13) s.box(size, size * .16, size * .5, 0, size * .05, 0, .01); }, random() * 6.3, random() * .3 - .15, random() * .3 - .15);
  }
}
/** Tyre marks: faint where the braking begins, darker towards the end, streaked and patchy as the tyre skips. */
function skid(s: Shapes, length: number, random: () => number): void {
  const parts = [12, 30, 46][s.detail]!, drift = (random() - .5) * 1.6, at = random() * 9; s.use('asphaltHot', .55);
  for (const x of [-.72, .72]) {
    const strong = .72 + random() * .28, starts = random() * .12; // One side always brakes a little harder.
    s.stain(Array.from({ length: parts + 1 }, (_, i) => {
      const t = i / parts, z = (t - .5) * length, mid = x + drift * t * t + .012 * Math.sin(z * 2.3 + at), grip = Math.max(0, Math.min(1, (t - starts) / .5)) ** 1.3 * Math.min(1, (1 - t) * parts / 1.5);
      const patch = .72 + .16 * Math.sin(z * 3.1 + at + x) + .12 * Math.sin(z * 7.7 + at * 2), a = strong * grip * patch * .92, half = .085 + .012 * Math.sin(z * 1.7 + at + x);
      return ([[-1, 0], [-.72, .95], [-.3, .5 + .2 * Math.sin(z * 5 + at)], [.1, .75], [.45, .5 + .2 * Math.sin(z * 4.1 + x)], [.74, 1], [1, 0]] as const).map(([w, k]) => [mid + w * half, z, a * k] as const);
    }), .012);
  }
}
/** Coolant and oil on the road: deepest in the middle, thin at its uneven edge. */
function spill(s: Shapes, radius: number, random: () => number): void {
  const n = s.detail > 0 ? 40 : 22, waves = [random() * 6, random() * 6, random() * 6], edge = (a: number) => radius * (.72 + .2 * Math.sin(a * 2 + waves[0]!) + .14 * Math.sin(a * 3 + waves[1]!) + .08 * Math.sin(a * 7 + waves[2]!)); s.use('wet');
  s.stain(([[.02, .84], [.6, .8], [.84, .64], [.94, .3], [1, 0]] as const).map(([share, strong]) => Array.from({ length: n + 1 }, (_, k) => { const a = (k % n) / n * Math.PI * 2, r = edge(a) * share; return [Math.cos(a) * r, Math.sin(a) * r * 1.3, strong] as const; })), .013);
}
