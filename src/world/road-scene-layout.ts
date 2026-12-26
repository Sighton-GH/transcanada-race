/**
 * What stands at a roadworks or crash scene (src/world/road-scenes.ts), item by item: signs, cones, barriers, machines,
 * wrecks and emergency vehicles, and the lights on them. It follows from the scene alone, so everything looks the same
 * every time the player comes by. The renderer (src/render/road-scenes.ts) draws the items and the physics world makes the
 * heavy ones solid (src/app/road-scene-solids.ts).
 *
 * The layout follows BC practice in outline (advance signs in order, taper, buffer, work area, end taper; police and fire
 * vehicles parked across the lane upstream of the crash); it is modelled, not a traffic management plan. All of it stands
 * inside the closed part of the road, apart from the signs, which stand on the shoulder. Nobody is shown, hurt or not.
 */
import { crossSection, undividedSection } from './carriageway';
import { mouthAt, pavementBeside } from './road-places';
import { closureLineM, crossSlope, sceneRandom, type RoadScene } from './road-scenes';
import { ROAD_SURFACE_RISE_M } from './road-surface';
import type { WorldRoute } from './route';

export type WreckBody = 'sedan' | 'suv' | 'pickup' | 'van';
export type WreckHit = 'front' | 'rear' | 'side' | 'roof' | 'none';
export type SceneModel =
  | { kind: 'cone' } | { kind: 'drum' } | { kind: 'barricade' } | { kind: 'barrier' } | { kind: 'flare' }
  | { kind: 'sign'; face: SignFace } | { kind: 'signal'; toward: 'ours' | 'theirs' }
  | { kind: 'arrow-board'; points: 'left' | 'right' } | { kind: 'message-board'; lines: readonly string[] } | { kind: 'light-tower' }
  | { kind: 'excavator' } | { kind: 'paver' } | { kind: 'roller' } | { kind: 'loader' } | { kind: 'dump-truck'; raised: boolean } | { kind: 'crash-truck'; points: 'left' | 'right' } | { kind: 'work-pickup' }
  | { kind: 'pipes' } | { kind: 'earth'; lengthM: number } | { kind: 'barrier-stack' } | { kind: 'fresh-asphalt'; lengthM: number; widthM: number } | { kind: 'milled'; lengthM: number; widthM: number }
  | { kind: 'car'; body: WreckBody; hit: WreckHit; paint: number; crush: number } | { kind: 'crashed-truck'; paint: number } | { kind: 'police' } | { kind: 'ambulance' } | { kind: 'fire-engine' } | { kind: 'tow-truck' }
  | { kind: 'debris'; spreadM: number } | { kind: 'skid'; lengthM: number } | { kind: 'spill'; radiusM: number };
export type SignFace = 'works-ahead' | 'crash-ahead' | 'left-lane-closed' | 'right-lane-closed' | 'single-lane' | 'signals-ahead' | 'be-prepared-to-stop' | 'stop-here' | 'end-works' | 'lane-ends-left' | 'lane-ends-right' | 'max-50' | 'max-60' | 'max-70';

export interface SceneItem {
  model: SceneModel;
  /** Chainage, lateral offset (right of travel positive) and heading relative to the road (0 faces the way the race drives, positive turns right). */
  s: number; lateralM: number; turnRad: number;
  /** Lying over sideways or pitched, about its own axes, and raised by this much. */
  rollRad?: number; pitchRad?: number; liftM?: number;
  /** For small differences between items of the same kind. */
  seed: number;
}
/** Half sizes of what a car cannot drive through: across, up and along. Cones, drums, signs on stands and debris give way. */
export const SOLID_HALF_M: Partial<Record<SceneModel['kind'], readonly [number, number, number]>> = {
  barrier: [.3, .42, 1.5], 'arrow-board': [1, 1.1, 1.3], 'message-board': [1, 1.1, 1.5], 'light-tower': [.8, 1.1, 1.3], signal: [.5, 1.3, .8],
  excavator: [1.45, 1.5, 2.3], paver: [1.35, 1.2, 3.1], roller: [1.05, 1.4, 2.4], loader: [1.35, 1.6, 3.6], 'dump-truck': [1.25, 1.6, 4.1], 'crash-truck': [1.25, 1.6, 5.2], 'work-pickup': [1, .95, 2.85],
  pipes: [1, .6, 3], 'barrier-stack': [.95, .8, 1.6], police: [.95, .75, 2.5], ambulance: [1.15, 1.35, 3.2], 'fire-engine': [1.27, 1.6, 4.7], 'tow-truck': [1.25, 1.2, 4.3], 'crashed-truck': [1.27, 1.8, 5.9],
};
const CAR_HALF_M: Record<WreckBody, readonly [number, number, number]> = { sedan: [.92, .7, 2.35], suv: [.98, .85, 2.4], pickup: [1, .92, 2.85], van: [1.02, 1.05, 2.7] };
export function solidHalfM(model: SceneModel): readonly [number, number, number] | undefined { return model.kind === 'car' ? CAR_HALF_M[model.body] : SOLID_HALF_M[model.kind]; }

export interface SceneLayout { scene: RoadScene; items: readonly SceneItem[] }
const layouts = new WeakMap<RoadScene, SceneLayout>();
export function sceneLayout(route: WorldRoute, scene: RoadScene): SceneLayout {
  let layout = layouts.get(scene); if (!layout) layouts.set(scene, layout = { scene, items: layOut(route, scene) });
  return layout;
}

function layOut(route: WorldRoute, scene: RoadScene): SceneItem[] {
  const random = sceneRandom(scene.seed ^ 0x3c6ef372), items: SceneItem[] = [], two = route.twoWayAt(scene.closedFromM), side = scene.side === 'right' ? 1 : -1;
  const widthM = Math.abs(scene.outerM - scene.lineM), shut = scene.lanesClosed > 0, from = scene.closedFromM, to = scene.closedToM;
  const between = (a: number, b: number) => a + random() * (b - a), chance = (p: number) => random() < p, pick = <T>(list: readonly T[]) => list[Math.floor(random() * list.length)]!;
  const put = (model: SceneModel, s: number, lateralM: number, turnRad = 0, more: Partial<SceneItem> = {}) => { items.push({ model, s, lateralM, turnRad, seed: Math.floor(random() * 1e9), ...more }); };
  /** Metres into the closed part of the road from the line of cones. */
  const inside = (m: number) => scene.lineM + side * m;
  /** As far from the traffic as an item this wide fits, and in the middle of the shut lanes. */
  const far = (halfM: number, spareM = .3) => inside(Math.max(halfM + .45, widthM - halfM - spareM)), mid = inside(widthM / 2);
  const away = side; // Turning by a positive angle times this points the nose away from the traffic.

  // Signs. Ours stand on the right shoulder and face the drivers coming up; those for the oncoming traffic mirror them.
  const edge = (s: number, mirrored: boolean) => { const w = route.sample(s).width, c = two && route.undividedAt(s) ? undividedSection(w) : crossSection(w); return mirrored ? c.pavedLeftM - .1 : Math.min(c.vergeRightM - .35, c.pavedRightM + .15); };
  const sign = (face: SignFace, wanted: number, mirrored = false) => {
    // Never in the mouth of a side road: before it, as its drivers see it.
    const own = route.sectionAt(wanted), mouth = mouthAt(own.route.id, wanted - own.offsetM, mirrored ? -1 : 1), s = mouth ? own.offsetM + (mirrored ? mouth[1] + 3 : mouth[0] - 3) : wanted;
    const at = route.sample(s); if (s < 20 || s > route.length - 20 || at.structure === 'tunnel') return;
    // Where a ramp's lane lies on the shoulder it stands beyond that lane, not in it.
    const { route: part, offsetM } = route.sectionAt(s), ramp = pavementBeside(part.id, s - offsetM, mirrored ? -1 : 1);
    put({ kind: 'sign', face }, s, ramp === undefined ? edge(s, mirrored) : mirrored ? -ramp - .5 : ramp + .5, mirrored ? Math.PI + .05 : -.05);
  };
  const max = `max-${scene.postedKmh}` as SignFace, works = scene.kind === 'construction';
  if (shut) {
    const T = scene.taperFromM, span = T - scene.signsFromM, laneFace: SignFace = scene.side === 'right' ? 'right-lane-closed' : 'left-lane-closed', endFace: SignFace = scene.side === 'right' ? 'lane-ends-right' : 'lane-ends-left';
    sign(works ? 'works-ahead' : 'crash-ahead', scene.signsFromM); sign(max, T - span * .72);
    if (!scene.shared) { sign(laneFace, T - span * .46); if (works) sign(endFace, T - span * .2); }
    else { sign(works ? 'signals-ahead' : 'single-lane', T - span * .5); sign('be-prepared-to-stop', T - span * .27); }
    if (works) sign('end-works', scene.endM + 45);
    if (scene.shared) {
      // The other way in: the same signs for the oncoming drivers, and a signal at each stop line.
      const E = scene.endM + 130; sign(works ? 'works-ahead' : 'crash-ahead', E + 330, true); sign(max, E + 235, true); sign(works ? 'signals-ahead' : 'single-lane', E + 145, true); sign('be-prepared-to-stop', E + 65, true);
      if (works) sign('end-works', T - 60, true);
      put({ kind: 'signal', toward: 'ours' }, T - 24, edge(T - 24, false) - .15, 0); put({ kind: 'signal', toward: 'theirs' }, E - 6, edge(E - 6, true) + .15, Math.PI);
      sign('stop-here', T - 30, false); sign('stop-here', E, true);
    }
    if (works) put({ kind: 'message-board', lines: scene.shared ? ['SINGLE', 'LANE', 'TRAFFIC'] : ['LANE', 'CLOSED', 'AHEAD'] }, T - span * .6, edge(T - span * .6, false) - .3, 0);
  }

  // Cones up the taper, then along the closure, and a few across the end.
  const cone = (s: number, big: boolean) => { const line = closureLineM(scene, s); put({ kind: big ? 'drum' : 'cone' }, s, line + side * (big ? .34 : .26) + between(-.05, .05), between(0, 6)); };
  if (shut) {
    const step = two ? 5 : 8, walled = scene.look === 'widening' || scene.look === 'barrier-work';
    for (let s = scene.taperFromM + 3; s < from; s += step) cone(s, works);
    if (walled) for (let s = from + 1.5; s < to; s += 3.04) put({ kind: 'barrier' }, s, scene.lineM + side * .42, 0);
    else for (let s = from; s < to; s += works ? 11 : 7) cone(s + between(-.4, .4), works && !two);
    for (let s = to + 2; s < scene.endM - 2; s += 5) cone(s, works);
    if (!two) put({ kind: 'arrow-board', points: side > 0 ? 'left' : 'right' }, scene.closedFromM - 16, inside(widthM * .5), 0);
  } else for (let s = scene.taperFromM + 4; s < scene.endM - 3; s += 7) cone(s, false);

  const right = side > 0;
  if (scene.look === 'resurfacing') {
    const laneM = Math.min(3.5, widthM - .9), centre = inside(.5 + laneM / 2), paverAt = from + (to - from) * between(.5, .62), park = far(1.25);
    put({ kind: 'milled', lengthM: to - paverAt - 4, widthM: laneM }, (paverAt + to) / 2, centre); put({ kind: 'fresh-asphalt', lengthM: paverAt - from - 6, widthM: laneM }, (from + 6 + paverAt) / 2, centre);
    // Working up the road: rollers on the new mat behind the paver, a truck tipping into it.
    put({ kind: 'paver' }, paverAt, centre); put({ kind: 'dump-truck', raised: true }, paverAt + 8.6, centre);
    put({ kind: 'roller' }, paverAt - between(13, 18), centre + between(-.3, .3)); if (to - from > 150) put({ kind: 'roller' }, paverAt - between(38, 50), centre + between(-.4, .4), Math.PI);
    if (!two) put({ kind: 'crash-truck', points: right ? 'left' : 'right' }, from + 12, centre);
    put({ kind: 'barricade' }, from + 2, centre); put({ kind: 'work-pickup' }, to - 9, park, Math.PI * (chance(.5) ? 1 : 0));
    if (to - from > 200) { put({ kind: 'dump-truck', raised: false }, paverAt + between(28, 40), centre); put({ kind: 'light-tower' }, paverAt - 28, far(.9)); }
  } else if (scene.look === 'widening') {
    const digAt = from + (to - from) * between(.42, .58), lane = far(1.5);
    if (!two) put({ kind: 'crash-truck', points: right ? 'left' : 'right' }, from + 10, inside(2.2)); else put({ kind: 'barricade' }, from - 2, inside(1.6));
    put({ kind: 'excavator' }, digAt, lane, away * between(-.25, .1)); put({ kind: 'earth', lengthM: between(9, 14) }, digAt + between(12, 16), far(1.7, .1));
    put({ kind: 'dump-truck', raised: false }, digAt - between(11, 15), inside(widthM > 6 ? 2.6 : widthM - 1.7), 0); put({ kind: 'pipes' }, digAt - between(26, 34), far(1.1));
    put({ kind: 'light-tower' }, digAt - 20, far(.9, .1), 0); put({ kind: 'work-pickup' }, to - between(8, 16), far(1.1), Math.PI * (chance(.5) ? 1 : 0));
    if (to - from > 200) { put({ kind: 'loader' }, digAt + between(30, 42), lane, Math.PI + between(-.3, .3)); put({ kind: 'earth', lengthM: 8 }, digAt + 52, far(1.7, .1)); put({ kind: 'work-pickup' }, digAt - 48, far(1.1)); put({ kind: 'barrier-stack' }, digAt - 62, far(1)); put({ kind: 'pipes' }, digAt + 70, far(1.1)); put({ kind: 'light-tower' }, digAt + 62, far(.9, .1)); }
  } else if (scene.look === 'barrier-work') {
    const at = from + (to - from) * .5;
    put({ kind: 'crash-truck', points: right ? 'left' : 'right' }, from + 10, inside(widthM > 6 ? 2.4 : widthM / 2)); put({ kind: 'loader' }, at, mid, between(-.2, .2)); put({ kind: 'barrier-stack' }, at + 9, mid); put({ kind: 'barrier-stack' }, at + 14, mid); put({ kind: 'barrier-stack' }, at - 16, far(1));
    put({ kind: 'dump-truck', raised: false }, at + 26, mid); put({ kind: 'work-pickup' }, to - 12, far(1.1)); put({ kind: 'work-pickup' }, at - 40, mid); put({ kind: 'light-tower' }, at - 24, far(.9, .1));
  } else crash();
  return items;

  function crash(): void {
    const paint = () => Math.floor(random() * 8), body = () => pick(['sedan', 'sedan', 'suv', 'pickup', 'van'] as const), flares = (count: number) => { for (let i = 0; i < count; i++) { const s = scene.taperFromM - 26 + i * 13; if (s > scene.closedFromM) break; put({ kind: 'flare' }, s, (s < scene.taperFromM ? scene.outerM - side * .9 : closureLineM(scene, s) + side * .75) + between(-.15, .15), between(0, 6)); } };
    if (!shut) {
      // A stop on the shoulder: broken down with a tow truck, or a police unit behind a car.
      const lane = inside(Math.min(widthM - 1.05, 2)); flares(2);
      if (chance(.5)) { put({ kind: 'tow-truck' }, to - 6, inside(Math.min(widthM - 1.3, 2))); put({ kind: 'car', body: body(), hit: 'none', paint: paint(), crush: 0 }, to - 18, lane, between(-.03, .03)); if (chance(.6)) put({ kind: 'work-pickup' }, from + 6, lane); }
      else { put({ kind: 'car', body: body(), hit: chance(.4) ? 'front' : 'none', paint: paint(), crush: .5 }, from + (to - from) * .55, lane, between(-.03, .03)); put({ kind: 'police' }, from + (to - from) * .55 - 11, lane + side * -.1, side * -.12); }
      return;
    }
    flares(two ? 4 : 6);
    const centre = from + (to - from) * .56, spread = Math.min(1.6, widthM / 2 - 1.4);
    // Police first, across the lane, then the fire engine shielding the crash; ambulance and tow truck beyond it.
    put({ kind: 'police' }, from + 3, inside(widthM * .48), side * -.42);
    put({ kind: 'fire-engine' }, from + 13.5, inside(widthM * .52), side * (widthM > 6.5 ? -.22 : -.08));
    put({ kind: 'skid', lengthM: between(14, 20) }, centre - 13, mid, away * between(.02, .1));
    if (scene.look === 'rear-end') {
      const gap = 5.6; put({ kind: 'car', body: 'pickup', hit: 'rear', paint: paint(), crush: .5 }, centre + gap, mid + side * spread * .3, side * between(.02, .1));
      put({ kind: 'car', body: pick(['sedan', 'suv'] as const), hit: 'front', paint: paint(), crush: 1 }, centre, mid, side * between(-.22, -.08));
      if (widthM > 5.5 || to - from > 60) put({ kind: 'car', body: 'sedan', hit: 'front', paint: paint(), crush: .7 }, centre - gap - .8, mid + side * spread * .6, side * between(.25, .5));
      put({ kind: 'debris', spreadM: 5 }, centre - 1, mid); put({ kind: 'spill', radiusM: 1.5 }, centre + .8, mid - side * .3);
    } else if (scene.look === 'rollover') {
      put({ kind: 'car', body: pick(['suv', 'pickup'] as const), hit: 'roof', paint: paint(), crush: .9 }, centre + 2, mid, side * between(.4, .8));
      if (widthM > 5.4) put({ kind: 'car', body: 'sedan', hit: 'side', paint: paint(), crush: .8 }, centre + 11, far(1.2), side * between(-.3, .2));
      put({ kind: 'debris', spreadM: 7 }, centre, mid); put({ kind: 'spill', radiusM: 1.1 }, centre + 3, mid);
    } else if (scene.look === 'barrier-strike') {
      put({ kind: 'car', body: pick(['sedan', 'suv'] as const), hit: 'front', paint: paint(), crush: 1 }, centre + 1, far(1.5, .2), side * between(.5, .75));
      put({ kind: 'debris', spreadM: 6 }, centre + 1, mid); put({ kind: 'spill', radiusM: 1.2 }, centre + 2.4, far(1.4));
      if (widthM > 5.4) put({ kind: 'car', body: 'suv', hit: 'rear', paint: paint(), crush: .6 }, centre + 10, mid, side * -.12);
    } else {
      put({ kind: 'crashed-truck', paint: paint() }, centre + 4, widthM > 5 ? mid : far(1.4, -.2), side * (widthM > 6.5 ? .16 : .06));
      put({ kind: 'car', body: 'sedan', hit: 'front', paint: paint(), crush: 1 }, centre - 5.8, inside(widthM * .5), side * between(-.2, .1));
      put({ kind: 'debris', spreadM: 6 }, centre - 3, mid); put({ kind: 'spill', radiusM: 1.9 }, centre - 2, mid);
    }
    const past = to + 1; // The end taper is short: these stand in the last of the full closure.
    if (to - from > 50) put({ kind: 'ambulance' }, past - 5, inside(Math.min(widthM - 1.4, widthM * .5)), side * .06);
    if (to - from > 72) put({ kind: 'tow-truck' }, past - 14.5, far(1.3), side * .03);
  }
}

export interface Pose3 { x: number; y: number; z: number; /** Row vectors: right, up and forward of the item in the route frame. */ right: readonly [number, number, number]; up: readonly [number, number, number]; forward: readonly [number, number, number]; headingRad: number }
type V3 = [number, number, number];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: V3): V3 => { const l = Math.hypot(...a); return [a[0] / l, a[1] / l, a[2] / l]; };
const mix = (a: V3, b: V3, s: number, c: number): V3 => [a[0] * c + b[0] * s, a[1] * c + b[1] * s, a[2] * c + b[2] * s];
/** Where an item stands: on the pavement, square to it, in the route frame. */
export function itemPose(route: WorldRoute, item: Pick<SceneItem, 's' | 'lateralM' | 'turnRad' | 'rollRad' | 'pitchRad' | 'liftM'>): Pose3 {
  const p = route.sample(item.s), a = route.sample(item.s - 4), b = route.sample(item.s + 4), run = Math.hypot(b.x - a.x, b.z - a.z), heading = Math.atan2(b.x - a.x, b.z - a.z), slope = crossSlope(route, p, heading);
  let forward = unit([Math.sin(heading), (b.y - a.y) / run, Math.cos(heading)]), right = unit([Math.cos(heading), slope, -Math.sin(heading)]);
  let up = unit(cross(forward, right)); right = unit(cross(up, forward));
  const y = p.y + ROAD_SURFACE_RISE_M + slope * item.lateralM, lift = item.liftM ?? 0, at = [p.x + Math.cos(heading) * item.lateralM + up[0] * lift, y + up[1] * lift, p.z - Math.sin(heading) * item.lateralM + up[2] * lift];
  const turn = item.turnRad; if (turn) { const f = mix(forward, right, Math.sin(turn), Math.cos(turn)), r = mix(right, forward, -Math.sin(turn), Math.cos(turn)); forward = f; right = r; }
  const pitch = item.pitchRad ?? 0; if (pitch) { const f = mix(forward, up, Math.sin(pitch), Math.cos(pitch)), u = mix(up, forward, -Math.sin(pitch), Math.cos(pitch)); forward = f; up = u; }
  const roll = item.rollRad ?? 0; if (roll) { const r = mix(right, up, -Math.sin(roll), Math.cos(roll)), u = mix(up, right, Math.sin(roll), Math.cos(roll)); right = r; up = u; }
  return { x: at[0]!, y: at[1]!, z: at[2]!, right, up, forward, headingRad: heading + turn };
}
