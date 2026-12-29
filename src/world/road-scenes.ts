import {look as routeLook} from '../world/styles/active'
/**
 * Roadworks and crash scenes along the race (D42 fictional events, D37 living road, G09/G17/G25).
 *
 * This file decides where they are and how they are laid out; it draws nothing and drives nothing. The plan follows from
 * the drive's seed alone, so a save, a restored checkpoint and a replay all show the same scenes. Every scene is in one
 * place on the road for the whole drive and always leaves a lane open.
 *
 * - Works that are really going on (REAL_WORKS) are in every drive, near where the Province describes them. The others are
 *   placed by the seed on open road: no exit, ramp, bridge, tunnel, fuel stop, sharp bend or change of lanes nearby.
 * - A closed lane is described by its cross-section (closedRange): everything solid stands inside it, and drivers
 *   (src/ai/lane-closures.ts) keep out of it. Where the open lane is the oncoming one, `shared` is set and traffic takes turns.
 * - Everything is fictional: no company, force or person is shown.
 */
import { eastHasExtra } from './lane-survey';
import { carriagewayLayout, crossSection, twoWayLaneCentres, undividedSection } from './carriageway';
import { JUNCTION_SPANS } from './junction-spans';
import { stationsForRoute } from './fuel-stations';
import { localVerticalAt } from './race-vertical';
import { ROAD_SURFACE_RISE_M } from './road-surface';
import type { WorldRoute } from './route';

export type RoadSceneKind = 'construction' | 'accident';
export type RoadSceneLook = 'resurfacing' | 'widening' | 'barrier-work' | 'rear-end' | 'rollover' | 'barrier-strike' | 'truck' | 'shoulder-stop';
export interface RoadScene {
  readonly id: string;
  readonly kind: RoadSceneKind;
  readonly look: RoadSceneLook;
  /** For the details that differ from scene to scene (src/world/road-scene-layout.ts). */
  readonly seed: number;
  /** The side of this carriageway that is closed, seen the way the race drives. */
  readonly side: 'left' | 'right';
  /** Lanes of this direction that are closed; 0 is a scene on the shoulder. */
  readonly lanesClosed: number;
  /** The open lane is the oncoming one: both directions take turns through it. */
  readonly shared: boolean;
  /** First advance sign, start of the cones, start and end of the full closure, and where the road is clear again. */
  readonly signsFromM: number; readonly taperFromM: number; readonly closedFromM: number; readonly closedToM: number; readonly endM: number;
  /** Speed limit signed through the scene. */
  readonly postedKmh: number;
  /** Cross-section the scene was laid out on (constant along it), offsets positive right of travel. */
  readonly lineM: number; readonly outerM: number; readonly openLaneM: number;
  /** The real project it stands for, if any. */
  readonly project?: string;
}
/** What a save and a replay keep: the scenes follow from it. `fromM`: none before this chainage. */
export interface RoadScenePlan { version: 1; seed: number; fromM: number }

/** The plan of a new drive. */
export function newScenePlan(seed: number): RoadScenePlan { return { version: 1, seed: seed >>> 0, fromM: 0 }; }
/** A drive saved before there were scenes gets them from a good way ahead, so none stands where somebody is. */
export function adoptScenePlan(seed: number, progressM: number): RoadScenePlan { return { version: 1, seed: seed >>> 0, fromM: Math.max(0, Math.round(progressM)) + 2500 }; }
export function validScenePlan(value: unknown): value is RoadScenePlan {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false; const p = value as Partial<RoadScenePlan>;
  return p.version === 1 && Number.isInteger(p.seed) && p.seed! >= 0 && p.seed! <= 0xffffffff && typeof p.fromM === 'number' && Number.isFinite(p.fromM) && p.fromM >= 0 && p.fromM <= 1e8;
}

export interface RealWorks { id: string; name: string; fromM: number; toM: number; look: RoadSceneLook; evidence: string }
/**
 * Highway 1 projects in construction in 2026, placed by the exits and places the Province names (about 1 km). The layout of
 * each zone is modelled; the road they are building is not. Read 23 December 2026.
 */
export const REAL_WORKS: readonly RealWorks[] = [
  { id: 'fraser-valley-3a', name: '264 Street to Mt. Lehman Road widening', fromM: 74200, toM: 81000, look: 'widening',
    evidence: 'Fraser Valley Highway 1 Corridor Improvement Program, spring 2026 update (gov.bc.ca): widening, 264 Street, Bradner Road and Mt Lehman Road bridges' },
  { id: 'abbotsford-east', name: 'Clearbrook Road to McCallum Road widening', fromM: 86970, toM: 88660, look: 'widening',
    evidence: 'Same update: "from west of Clearbrook Road to east of McCallum Road", major construction under way' },
  { id: 'bruhn-bridge', name: 'R.W. Bruhn Bridge and approaches, Sicamous', fromM: 576500, toM: 586500, look: 'widening',
    evidence: 'Highway 1 Kamloops to Alberta, travel delays page updated 16 November 2026 (gov.bc.ca): closures listed for the bridge and approaches' },
  { id: 'selkirk', name: 'Selkirk four-laning, west of Golden', fromM: 763800, toM: 775500, look: 'widening',
    evidence: 'Same page: Selkirk, random minor delays; section placed by tools/corridor/hope-calgary-highway-1.json' },
];

export const SCENE_RULES = {
  /** Road between one scene and the next that the seed places. */
  gapFromM: 12000, gapToM: 24000,
  /** A scene moves by up to this much to find open road; the first is within this stretch. */
  searchM: 6000, firstFromM: 5400, firstToM: 13000,
  /** Clear of the finish, of fuel stops (cars pull in from the slow lane) and of the real works. */
  finishM: 4000, stationM: 900, apartM: 5000,
  /** Tightest bend a scene may stand on, and the most the road may turn from the first cones to the end. */
  radiusM: 480, turnRad: .5, gradeMax: .065,
} as const;

/** Lengths of a scene: divided carriageways have room for long tapers, two-way roads take turns past a short one. */
const LENGTHS = {
  construction: { divided: { signsM: 900, taperM: 115, closedM: [260, 480], endM: 28 }, twoWay: { signsM: 520, taperM: 40, closedM: [100, 150], endM: 18 } },
  accident: { divided: { signsM: 420, taperM: 62, closedM: [58, 84], endM: 16 }, twoWay: { signsM: 320, taperM: 34, closedM: [58, 72], endM: 14 } },
} as const;

/** Small repeatable random source (mulberry32). */
export function sceneRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => { a = a + 0x6d2b79f5 >>> 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}
const mix = (seed: number, n: number) => Math.imul(seed ^ Math.imul(n + 1, 0x9e3779b1), 0x85ebca6b) >>> 0;
const wrap = (x: number) => Math.atan2(Math.sin(x), Math.cos(x));

interface Section { lineM: number; outerM: number; openLaneM: number; shared: boolean; lanesClosed: number }
/** Cross-section of a closure at a chainage, or null where the road has no lane to spare for it. */
function section(route: WorldRoute, s: number, side: 'left' | 'right', lanes: number): Section | null {
  const width = route.sample(s).width;
  if (!route.twoWayAt(s)) {
    const c = crossSection(width);
    if (lanes >= c.lanes) return null;
    // An open edge lane keeps its line; `lineM` is the lane line (or edge line) the cones stand behind.
    if (side === 'right') return { lineM: c.rightEdgeM - lanes * c.laneWidthM, outerM: c.vergeRightM, openLaneM: c.laneCentresM[lanes]!, shared: false, lanesClosed: lanes };
    return { lineM: c.leftEdgeM + lanes * c.laneWidthM, outerM: c.pavedLeftM, openLaneM: c.laneCentresM[c.lanes - 1 - lanes]!, shared: false, lanesClosed: lanes };
  }
  if (side === 'left' || lanes > 1) return null;
  const two = twoWayLaneCentres(width, eastHasExtra(route, s)), c = undividedSection(width), own = two.ours.length;
  if (lanes === 0) return { lineM: c.rightEdgeM, outerM: c.vergeRightM, openLaneM: two.ours[0]!, shared: false, lanesClosed: 0 };
  const line = c.rightEdgeM - (c.rightEdgeM - two.centreLineM) / own;
  return { lineM: line, outerM: c.vergeRightM, openLaneM: own > 1 ? two.ours[1]! : two.theirs.at(-1)!, shared: own === 1, lanesClosed: 1 };
}

/** Everything a stretch must have for a scene to stand on it; the cross-section if it does. */
function openRoad(route: WorldRoute, taperFromM: number, endM: number, side: 'left' | 'right', lanes: number): Section | null {
  const from = taperFromM - 140, to = endM + 110;
  if (from < 200 || to > route.length - SCENE_RULES.finishM) return null;
  const at = section(route, taperFromM, side, lanes); if (!at) return null;
  // Cars join, leave and turn on the right; a scene against the median is out of their way.
  if (side === 'right' && JUNCTION_SPANS.some(([a, b]) => a < endM + 60 && b > taperFromM - 80)) return null;
  if (stationsForRoute(route.id).some(st => st.chainageM > from - SCENE_RULES.stationM / 3 && st.chainageM < to + SCENE_RULES.stationM)) return null;
  if (route.data.sectionJoins?.some(m => m > from - 250 && m < to + 250)) return null;
  const width = route.sample(taperFromM).width, two = route.twoWayAt(taperFromM), first = route.sample(from);
  let turned = 0, last = first.heading;
  for (let s = from; s <= to; s += 15) {
    const p = route.sample(s), inside = s >= taperFromM - 60 && s <= endM + 60;
    if (p.structure === 'tunnel' || inside && p.structure === 'bridge') return null;
    if (route.twoWayAt(s) !== two || Math.abs(p.width - width) > .3) return null;
    if (!two && route.dividedShare(s) < 1) return null;
    if (Math.abs(p.grade) > SCENE_RULES.gradeMax) return null;
    const a = route.sample(s - 20), b = route.sample(s + 20);
    if (Math.abs(wrap(b.heading - a.heading)) / 40 > 1 / SCENE_RULES.radiusM) return null;
    turned += Math.abs(wrap(p.heading - last)); last = p.heading;
  }
  return turned > SCENE_RULES.turnRad ? null : at;
}

function tryScene(route: WorldRoute, closedFromM: number, look: RoadSceneLook, seed: number, side: 'left' | 'right', lanes: number, id: string, project?: string): RoadScene | null {
  const kind: RoadSceneKind = look === 'resurfacing' || look === 'widening' || look === 'barrier-work' ? 'construction' : 'accident';
  const two = route.twoWayAt(closedFromM), size = LENGTHS[kind][two ? 'twoWay' : 'divided'], random = sceneRandom(mix(seed, 77));
  const closed = Math.round(size.closedM[0] + random() * (size.closedM[1] - size.closedM[0])), taperFromM = closedFromM - size.taperM, endM = closedFromM + closed + size.endM;
  const at = openRoad(route, taperFromM, endM, side, lanes); if (!at) return null;
  // Advance warnings can lie beyond the inspected taper. A short tunnel there
  // would suppress the speed sign and leave drivers without the posted limit.
  if (lanes && [1, .72].some(f => route.sample(taperFromM - size.signsM * f).structure === "tunnel")) return null;
  return { id, kind, look, seed, side, lanesClosed: at.lanesClosed, shared: at.shared, signsFromM: taperFromM - size.signsM, taperFromM, closedFromM, closedToM: closedFromM + closed, endM,
    postedKmh: kind === 'construction' ? (two ? 50 : 70) : two ? 50 : 60, lineM: at.lineM, outerM: at.outerM, openLaneM: at.openLaneM, ...(project ? { project } : {}) };
}

const planCache = new WeakMap<WorldRoute, Map<number, readonly RoadScene[]>>();
/** Every scene of a drive, in road order. */
export function roadScenes(route: WorldRoute, plan: Readonly<RoadScenePlan> | undefined): readonly RoadScene[] {
  if (!plan) return [];
  let bySeed = planCache.get(route); if (!bySeed) planCache.set(route, bySeed = new Map());
  let all = bySeed.get(plan.seed);
  if (!all) { all = planScenes(route, plan.seed); bySeed.clear(); bySeed.set(plan.seed, all); }
  return plan.fromM > 0 ? all.filter(scene => scene.signsFromM >= plan.fromM) : all;
}
function planScenes(route: WorldRoute, seed: number): RoadScene[] {
  const scenes: RoadScene[] = [], R = SCENE_RULES;
  if(!routeLook) for (const [i, works] of REAL_WORKS.entries()) {
    if (works.toM > route.length) continue;
    const own = mix(0x51e2026, i);
    search: for (const lanes of [1, 0]) for (const at of outward((works.fromM + works.toM) / 2, (works.toM - works.fromM) / 2, 40)) {
      const scene = tryScene(route, at, works.look, own, 'right', lanes, `works-${works.id}`, works.name);
      if (scene) { scenes.push(scene); break search; }
    }
  }
  const real = scenes.slice(), random = sceneRandom(mix(seed, 1));
  let cursor = R.firstFromM + random() * (R.firstToM - R.firstFromM), count = 0, last: RoadSceneKind = 'construction';
  while (cursor < route.length - R.finishM) {
    const own = mix(seed, 100 + count), pick = sceneRandom(own);
    // Crashes and works take turns more often than not. The first is a crash on the North Shore, where the exits leave room for nothing longer.
    const found = place(count === 0 || pick() < (last === 'accident' ? .38 : .72));
    if (found) { scenes.push(found); last = found.kind; }
    count++; cursor = found ? found.endM + R.gapFromM + random() * (R.gapToM - R.gapFromM) : cursor + R.searchM;
    function place(crash: boolean): RoadScene | null {
      const looks: RoadSceneLook[] = crash ? ['rear-end', 'rollover', 'barrier-strike', 'truck', 'shoulder-stop'] : ['resurfacing', 'widening', 'barrier-work'];
      const look = looks[Math.floor(pick() * looks.length)]!, tilt = pick();
      for (const at of count === 0 ? outward(cursor, R.firstToM - R.firstFromM, 25) : outward(cursor, R.searchM / 2)) {
        if (at < R.firstFromM - 400 || count === 0 && at > R.firstToM || real.some(s => at > s.signsFromM - R.apartM && at < s.endM + R.apartM) || scenes.some(s => Math.abs(s.closedFromM - at) < R.apartM)) continue;
        const two = route.twoWayAt(at), lanes = two ? 1 : carriagewayLayout(route.sample(at).width).lanes;
        // Crash cars end up on the shoulder now and then; a wide carriageway may lose two lanes.
        const closed = look === 'shoulder-stop' ? 0 : !two && lanes >= 4 && tilt < .4 ? 2 : 1;
        const left = !two && look !== 'shoulder-stop' && (look === 'barrier-work' || look === 'barrier-strike' || tilt > .72 || count === 0);
        const shown = look === 'barrier-work' && two ? 'resurfacing' : look === 'shoulder-stop' && count === 0 ? 'rear-end' : look, shut = count === 0 ? 1 : closed;
        // Between city exits there is often room only against the median.
        const scene = tryScene(route, at, shown, own, left ? 'left' : 'right', shut, `scene-${count}`) ?? (two || shut === 0 ? null : tryScene(route, at, shown, own, left ? 'right' : 'left', shut, `scene-${count}`));
        if (scene) return scene;
      }
      return null;
    }
  }
  return scenes.sort((a, b) => a.closedFromM - b.closedFromM);
}
/** Places to try, nearest to `at` first. */
function* outward(at: number, reachM: number, stepM = 60): Generator<number> {
  yield at;
  for (let d = stepM; d <= reachM; d += stepM) { yield at + d; yield at - d; }
}

/** How far the closure reaches across the road at a chainage: 0 at the first cone, 1 where the lane is shut. */
export function closureShare(scene: RoadScene, s: number): number {
  if (s <= scene.taperFromM || s >= scene.endM) return 0;
  return Math.min(1, (s - scene.taperFromM) / (scene.closedFromM - scene.taperFromM), (scene.endM - s) / (scene.endM - scene.closedToM));
}
/** Line of cones at a chainage (lateral offset): from the edge of the road to beside the open lane. */
export function closureLineM(scene: RoadScene, s: number): number { return scene.outerM + (scene.lineM - scene.outerM) * closureShare(scene, s); }
/** Lateral range that is closed at a chainage, or null outside the scene. */
export function closedRange(scene: RoadScene, s: number): readonly [number, number] | null {
  if (closureShare(scene, s) <= 0) return null;
  const line = closureLineM(scene, s); return scene.side === 'right' ? [line, scene.outerM] : [scene.outerM, line];
}

export interface RoadSpot { x: number; y: number; z: number; heading: number; grade: number }
/**
 * A point on the pavement beside the route's centre line, on the drawn surface: level across for whoever stands there,
 * which far from the route frame's origin leans against the frame's own axes (race-vertical.ts).
 */
export function roadSpot(route: WorldRoute, s: number, lateralM: number): RoadSpot {
  const p = route.sample(s), a = route.sample(s - 6), b = route.sample(s + 6), heading = Math.atan2(b.x - a.x, b.z - a.z), cos = Math.cos(heading), sin = Math.sin(heading);
  return { x: p.x + cos * lateralM, y: p.y + ROAD_SURFACE_RISE_M + crossSlope(route, p, heading) * lateralM, z: p.z - sin * lateralM, heading, grade: p.grade };
}
/** Rise per metre to the right of pavement that is level for the people on it, in the route frame. */
export function crossSlope(route: WorldRoute, at: { x: number; y: number; z: number }, heading: number): number {
  const { up } = localVerticalAt(route.frame, at); return -(up.x * Math.cos(heading) - up.z * Math.sin(heading)) / up.y;
}
