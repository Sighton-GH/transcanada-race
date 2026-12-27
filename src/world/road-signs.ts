/**
 * Road signs of Highway 1, Horseshoe Bay to Banff.
 *
 * Sources (docs/ROAD-SIGNS.md has the full list and what is modelled):
 * - In BC, where each sign stands and what it says: the Ministry of Transportation and Transit's
 *   Landmark Kilometre Inventory (generated/highway-1-signs.ts, scripts/highway-signs.mjs). The
 *   faces are this game's own drawings of that wording, not copies of the real panels.
 * - In Alberta: modelled on the exit list (tools/signs/alberta-highway-1-signs.json).
 * - What the inventory leaves out (some exits' signs on the North Shore, repeated speed limits,
 *   curve and lane-end warnings, HOV and avalanche-area signs, route markers) is added by the
 *   rules below, `status: 'modelled'`, only where no surveyed sign already does the job.
 *
 * A surveyed sign keeps its real place unless the game's road cannot take it there (a ramp, a
 * bridge, an overpass, a tunnel, another sign): then it moves a little along the road. The EXIT
 * sign in a gore stands in the painted nose of the ramp the game draws. Everything here is a pure
 * function of the route, so neighbouring streamed tiles agree on every sign.
 */
import { eastHasExtra } from './lane-survey';
import { atYard } from './fuel-stations';
import { FINISH_LINE_M, ROAD_BEYOND_ROUTE_ID } from './road-beyond';
import type { WorldRoute } from './route';
import { crossSection, twoWayLaneCentres, undividedSection } from './carriageway';
import { HOPE_ROUTE_ID } from './highway-lanes';
import { insideInterchangeArea, interchangePlans, onInterchangePavement, rampRow, type InterchangePlan, type RampPlan } from './interchanges';
import { HOPE_HIGHWAY_1_CORRIDOR } from './generated/hope-highway-1';
import { HIGHWAY_1_SIGNS } from './generated/highway-1-signs';
import { overpassPlans } from './highway-structures';
import { linkCrossingsOver, linkNoses, linkPavementAt } from './road-links';
import { signPlaces, type SignPlace } from './road-places';
import { medianAt, oppositeAt } from './medians';
import { westboundProfile } from './westbound';
import type { SurveyedSign } from './surveyed-signs';

export interface RouteShield { network: 'tch' | 'bc'; number: string; direction?: 'N' | 'S' | 'E' | 'W' }
export type WarningSymbol = 'curve-left' | 'curve-right' | 'turn-left' | 'turn-right' | 'reverse-left' | 'reverse-right' | 'winding' | 'deer' | 'elk' | 'rockfall' | 'merge-left' | 'merge-right'
  | 'lane-ends-right' | 'grade' | 'slippery' | 'trucks-entering';
export type PanelArrow = 'exit' | 'left' | 'right' | 'ahead' | 'down';
export type PanelColour = 'green' | 'blue' | 'brown' | 'white' | 'yellow';
/** What a sign face shows. Drawn by src/render/road-sign-art.ts in the game's own lettering. */
export type SignArt =
  | { kind: 'exit-advance'; exit: string; shields?: readonly RouteShield[]; lines: readonly string[]; distance: string }
  | { kind: 'exit-direction'; exit: string; shields?: readonly RouteShield[]; lines: readonly string[]; /** Yellow strip along the foot. */ band?: string }
  | { kind: 'exit-gore'; exit: string }
  | { kind: 'next-exits'; rows: readonly (readonly [string, string])[] }
  | { kind: 'destinations'; rows: readonly (readonly [string, string])[] }
  | { kind: 'speed'; kmh: number }
  | { kind: 'variable-speed'; kmh: number }
  | { kind: 'route-marker'; direction: 'EAST' }
  | { kind: 'community'; name: string; detail?: string }
  | { kind: 'panel'; colour: PanelColour; lines: readonly string[]; shields?: readonly RouteShield[]; arrow?: PanelArrow; /** Small print under the legend. */ tiny?: readonly string[]; /** A lit word box, as on a weigh scale's sign. */ lamp?: string; size?: 'large' | 'small' }
  | { kind: 'warning'; symbol: WarningSymbol }
  | { kind: 'plate'; lines: readonly string[] }
  | { kind: 'km-post'; km: number }
  | { kind: 'vms'; lines: readonly string[] }
  | { kind: 'hov'; lines: readonly string[] }
  | { kind: 'hov-exit'; exit: string; lines: readonly string[]; distance?: string; arrow?: 'left' };
export type SignMount = 'ground' | 'overhead';
export type SignStatus = 'sourced' | 'modelled';

/** One sign in route coordinates: chainage, lateral offset of its centre (positive right of travel), size and mounting. */
export interface PlacedSign {
  readonly id: string;
  readonly chainage: number;
  readonly lateral: number;
  readonly widthM: number;
  readonly heightM: number;
  readonly mount: SignMount;
  /** Lateral offsets of the poles that carry it (overhead signs only): one with arms, or two and a beam across the lanes. */
  readonly poles?: readonly number[];
  /** Id of the sign whose frame or post this one hangs on (a panel beside another, a plate under a warning). */
  readonly shared?: string;
  /** The panel's lowest edge stands this high above the higher of the ground and the road at the sign. */
  readonly clearanceM: number;
  /** Whether a diamond (warning) panel. */
  readonly diamond: boolean;
  readonly art: SignArt;
  readonly status: SignStatus;
  /** Faces the other direction's traffic. */
  readonly against?: boolean;
  /** Stands on ramp pavement height (the gore nose) or on the median, not on the ground. */
  readonly onPavement?: boolean;
}

/** An exit as signed for eastbound traffic. `km` is the crossroad's distance from Horseshoe Bay. */
export interface SignedExit { exit: string; km: number; lines: readonly string[]; shields?: readonly RouteShield[] }
const bc = (number: string, direction?: RouteShield['direction']): RouteShield => ({ network: 'bc', number, ...(direction ? { direction } : {}) });

/**
 * Eastbound exits from Horseshoe Bay to Hope (exit 0, at the start line, and the westbound-only,
 * HOV-only and transit-only exits are left out). Legends are this game's short forms.
 */
export const HOPE_EASTBOUND_EXITS: readonly SignedExit[] = [
  { exit: '2', km: 1.84, lines: ['Eagleridge Dr'] },
  { exit: '3', km: 2.21, shields: [bc('99', 'N')], lines: ['Squamish', 'Whistler'] },
  { exit: '4', km: 4.29, lines: ['Woodgreen Dr', 'Headland Dr'] },
  { exit: '7', km: 6.95, lines: ['Westmount Rd'] },
  { exit: '8', km: 8.54, lines: ['Cypress Bowl Rd'] },
  { exit: '10', km: 9.94, lines: ['22 St'] },
  { exit: '11', km: 11.46, lines: ['15 St'] },
  { exit: '13', km: 13.15, shields: [bc('99', 'S')], lines: ['Taylor Way', 'Vancouver'] },
  { exit: '14', km: 14.59, lines: ['Capilano Rd', 'Grouse Mountain'] },
  { exit: '17', km: 16.75, lines: ['Westview Dr'] },
  { exit: '18', km: 17.92, lines: ['Lonsdale Ave'] },
  { exit: '19', km: 19.40, lines: ['Lynn Valley Rd'] },
  { exit: '21', km: 21.37, lines: ['Mountain Hwy'] },
  { exit: '22', km: 22.17, lines: ['Mt Seymour Pkwy', 'Lillooet Rd'] },
  { exit: '23', km: 22.88, lines: ['Main St', 'Dollarton Hwy'] },
  { exit: '25', km: 25.03, lines: ['McGill St'] },
  { exit: '26', km: 26.32, lines: ['Hastings St'] },
  { exit: '27', km: 27.06, lines: ['1 Ave', 'Rupert St'] },
  { exit: '28', km: 28.02, lines: ['Boundary Rd'] },
  { exit: '29', km: 29.64, lines: ['Willingdon Ave'] },
  { exit: '32', km: 32.26, lines: ['Sprott St'] },
  { exit: '33', km: 33.11, lines: ['Kensington Ave', 'Canada Way'] },
  { exit: '37', km: 37.38, lines: ['Gaglardi Way', 'SFU'] },
  { exit: '40', km: 40.55, lines: ['Brunette Ave', 'New Westminster'] },
  { exit: '44', km: 43.68, shields: [bc('7')], lines: ['Lougheed Hwy', 'Coquitlam'] },
  { exit: '48', km: 48.26, lines: ['152 St', 'Surrey City Centre'] },
  { exit: '50', km: 50.10, lines: ['160 St', '104 Ave'] },
  { exit: '53', km: 53.47, shields: [bc('15', 'S'), bc('17', 'W')], lines: ['176 St', 'USA · Delta'] },
  { exit: '57', km: 56.79, lines: ['192 St'] },
  { exit: '58', km: 58.62, lines: ['200 St', 'Langley City Centre'] },
  { exit: '61', km: 62.12, lines: ['216 St'] },
  { exit: '66', km: 65.73, shields: [bc('10', 'W')], lines: ['232 St', 'Fort Langley'] },
  { exit: '73', km: 73.25, shields: [bc('13', 'S')], lines: ['264 St', 'Aldergrove'] },
  { exit: '83', km: 82.89, lines: ['Mt Lehman Rd', 'Fraser Hwy'] },
  { exit: '87', km: 86.65, lines: ['Clearbrook Rd'] },
  { exit: '90', km: 90.21, lines: ['McCallum Rd'] },
  { exit: '92', km: 92.96, shields: [bc('11')], lines: ['Sumas Way', 'Mission · USA'] },
  { exit: '95', km: 95.51, lines: ['Whatcom Rd'] },
  { exit: '99', km: 98.98, lines: ['Cole Rd'] },
  { exit: '104', km: 104.52, lines: ['No 3 Rd', 'Yarrow · Cultus Lake'] },
  { exit: '109', km: 110.16, lines: ['Yale Rd W', 'Chilliwack'] },
  { exit: '116', km: 116.05, lines: ['Lickman Rd'] },
  { exit: '118', km: 118.19, lines: ['Evans Rd'] },
  { exit: '119', km: 119.36, lines: ['Vedder Rd', 'Sardis'] },
  { exit: '123', km: 122.79, lines: ['Prest Rd', 'Rosedale'] },
  { exit: '129', km: 129.21, lines: ['Annis Rd'] },
  { exit: '135', km: 135.29, shields: [bc('9', 'N')], lines: ['Agassiz', 'Harrison Hot Springs'] },
  { exit: '138', km: 138.07, lines: ['Popkum Rd', 'Bridal Falls'] },
  { exit: '146', km: 146.35, lines: ['Herrling Island'] },
  { exit: '151', km: 151.54, lines: ['Peters Rd'] },
  { exit: '153', km: 153.72, lines: ['Laidlaw Rd', 'Jones Lake'] },
  { exit: '160', km: 160.09, lines: ['Hunter Creek Rd', 'St Elmo Rd'] },
  { exit: '165', km: 164.76, lines: ['Flood-Hope Rd', 'Hope'] },
  { exit: '168', km: 167.98, lines: ['Flood-Hope Rd'] },
  { exit: '170', km: 170.36, shields: [{ network: 'tch', number: '1', direction: 'N' }], lines: ['Hope', 'Cache Creek'] },
];

/**
 * Kilometre of the exit list against route chainage, from features both share. Between anchors
 * the offset is interpolated (it grows from about 225 m on the North Shore to 300 m east of the
 * Port Mann bridge, where the list and the NRN centreline measure the long bridges differently).
 */
const KM_ANCHORS: readonly (readonly [number, number])[] = [
  [0, 0], [23.09, 22865], [24.42, 24196], [25.39, 25120], [26.13, 25844], [44.89, 44564], [46.91, 46631], [65.73, 65430], [171, 170700],
];
export function chainageOfKm(km: number): number {
  const a = KM_ANCHORS;
  if (km <= a[0]![0]) return a[0]![1];
  for (let i = 1; i < a.length; i++) {
    const [k0, c0] = a[i - 1]!, [k1, c1] = a[i]!;
    if (km <= k1) return c0 + (c1 - c0) * (km - k0) / (k1 - k0);
  }
  const [kl, cl] = a.at(-1)!;
  return cl + (km - kl) * 1000;
}

/** Posted limits for eastbound traffic on the Hope drive: [from chainage, km/h, status]. */
export const HOPE_SPEED_ZONES: readonly (readonly [number, number, SignStatus])[] = [
  [100, 60, 'sourced'], [580, 80, 'sourced'], [5300, 90, 'sourced'], // Horseshoe Bay and West Vancouver (inventory)
  [13900, 80, 'sourced'], // North Shore 80 km/h zone (news reports)
  [20880, 70, 'sourced'], // the Cut, down to the Ironworkers bridge (inventory)
  [24300, 90, 'modelled'], // Vancouver and Burnaby, after the Ironworkers bridge
  [48740, 100, 'sourced'], // Surrey to Hope (inventory)
];
export function postedSpeedKmh(chainage: number): number {
  let kmh = HOPE_SPEED_ZONES[0]![1];
  for (const [from, limit] of HOPE_SPEED_ZONES) if (chainage >= from) kmh = limit;
  return kmh;
}
/** Posted limit on any section, from its signs. */
export function postedSpeedAt(routeId: string, chainage: number): number {
  if (routeId === HOPE_ROUTE_ID) return postedSpeedKmh(chainage);
  let kmh = 90;
  for (const sign of HIGHWAY_1_SIGNS[routeId]?.signs ?? []) {
    if (sign.s > chainage) break;
    const face = sign.faces[0]!;
    if (face.kind === 'speed' && !sign.against) kmh = face.kmh;
  }
  return kmh;
}

/** Overhead signs carry the exits of the multi-lane metro freeway up to here. */
const OVERHEAD_UNTIL_M = 62500;
/** Lateral clear distance from the paved edge to a ground sign's nearest edge. */
export const SIGN_EDGE_CLEARANCE_M = 2.5;
const GROUND_CLEARANCE_M = 2;
/** Overhead panels: lowest edge above the road. */
export const OVERHEAD_CLEARANCE_M = 5.4;

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
/** Panel size (metres) for a face: 300 mm capitals on guide signs, BC freeway sizes for regulatory and warning signs. */
export function signSize(art: SignArt): { width: number; height: number } {
  const longest = (rows: readonly string[]) => Math.max(0, ...rows.map(r => r.length));
  switch (art.kind) {
    case 'exit-advance': case 'exit-direction': {
      const shieldRow = art.shields?.length ? 1 : 0, rows = art.lines.length + shieldRow + (art.kind === 'exit-advance' ? 1 : 0);
      const width = clamp(Math.max(longest(art.lines) * .24 + 1.2, (art.shields?.length ?? 0) * 1.3 + 1), 3, 7);
      return { width, height: .6 + rows * .55 + .3 + (art.kind === 'exit-direction' && art.band ? .5 : 0) };
    }
    case 'exit-gore': return { width: 1.8, height: 1.2 };
    case 'next-exits': case 'destinations': {
      const width = clamp(longest(art.rows.map(r => r[0])) * .22 + 2.2, 3.4, 6.5);
      return { width, height: art.rows.length * .55 + .45 };
    }
    case 'panel': {
      const scale = art.size === 'large' ? 1.3 : art.size === 'small' ? .45 : 1, side = art.arrow === 'left' || art.arrow === 'right' || art.arrow === 'ahead' || art.arrow === 'exit' ? .9 : 0;
      const width = clamp(Math.max(longest(art.lines) * .23 + .7, longest(art.tiny ?? []) * .15 + .7, (art.shields?.length ?? 0) * 1.35 + .5) + side, 1.8, 7);
      const height = .4 + (art.lines.length + (art.shields?.length ? 1 : 0)) * .55 + (art.tiny?.length ?? 0) * .34 + (art.arrow === 'down' ? .6 : 0) + (art.lamp ? .6 : 0);
      return { width: width * scale, height: height * scale };
    }
    case 'speed': return { width: .9, height: 1.2 };
    case 'variable-speed': return { width: 1.5, height: 1.8 };
    case 'route-marker': return { width: .9, height: 1.3 };
    case 'community': return { width: clamp(Math.max(art.name.length * .26, (art.detail?.length ?? 0) * .14) + 1, 2.6, 6), height: art.detail ? 1.5 : 1.1 };
    case 'warning': return { width: 1.05, height: 1.05 };
    case 'plate': return { width: clamp(longest(art.lines) * .11 + .2, .75, 1.8), height: .12 + art.lines.length * .3 };
    case 'km-post': return { width: .45, height: .6 };
    case 'vms': return { width: 7.6, height: 2.4 };
    case 'hov': return { width: .9, height: .95 + art.lines.length * .2 };
    case 'hov-exit': return { width: clamp(longest(art.lines) * .22 + 1.2, 2.6, 4), height: 1.15 + (art.lines.length + (art.distance ? 1 : 0)) * .5 };
  }
}

/** A stable key for the face's appearance (signs that look the same share a texture slot). */
export function artKey(art: SignArt): string { return JSON.stringify(art); }
/** Conventional two-lane highways carry smaller guide signs than a freeway (200 mm capitals). */
const TWO_WAY_GUIDE_SCALE = .7;
const GUIDES = new Set<SignArt['kind']>(['exit-advance', 'exit-direction', 'next-exits', 'destinations', 'panel', 'community', 'exit-gore']);

/** Outward distance from the edge line to the through carriageway's paved edge (the gore's inner side). */
function row0Pin(route: WorldRoute, ramp: RampPlan): number { const e = rampRow(route, ramp, 0, true).edge; return (e.paved - e.line) * e.sign; }

/**
 * The exit-list number an interchange's exit label signs as: "29A/29B" and "119A/119AB/119B" are one
 * eastbound exit in the list (29, 119), so the first number without its letter.
 */
export function exitListNumber(exit: string): string { return exit.split('/')[0]!.trim().replace(/[A-Z]+$/i, ''); }

function offRamp(plan: InterchangePlan): RampPlan | undefined { return plan.ramps.find(r => r.spec.kind === 'off' && r.spec.carriageway === 'with'); }

/** Advance sign distances as posted: hundreds of metres under a kilometre, then half kilometres. */
export function advanceDistance(m: number): string {
  if (m < 950) return `${Math.max(100, Math.round(m / 100) * 100)} m`;
  const km = Math.round(m / 500) / 2;
  return `${Number.isInteger(km) ? km.toFixed(0) : km.toFixed(1)} km`;
}

/** Points of tight curvature, from the route's own heading: the bend's start, side, total turn and a comfortable speed. */
function bends(route: WorldRoute): Array<{ from: number; to: number; right: boolean; turnDeg: number; kmh: number }> {
  const out: Array<{ from: number; to: number; right: boolean; turnDeg: number; kmh: number }> = [], step = 20, span = 80;
  let open: { from: number; to: number; right: boolean; turn: number; radius: number } | null = null;
  const close = () => {
    if (open && Math.abs(open.turn) > .3) out.push({ from: open.from, to: open.to, right: open.right, turnDeg: Math.abs(open.turn) * 180 / Math.PI, kmh: Math.floor(Math.sqrt(open.radius * 9.81 * .2) * .36) * 10 });
    open = null;
  };
  for (let s = 0; s + span < route.length; s += step) {
    let turn = route.sample(s + span).heading - route.sample(s).heading;
    while (turn > Math.PI) turn -= 2 * Math.PI; while (turn < -Math.PI) turn += 2 * Math.PI;
    const radius = span / Math.max(1e-6, Math.abs(turn)), right = turn > 0;
    if (radius > 450) { close(); continue; }
    if (open && open.right !== right) close();
    open ??= { from: s + span / 2, to: s + span / 2, right, turn: 0, radius: Infinity };
    open.to = s + span / 2; open.turn += turn * step / span; open.radius = Math.min(open.radius, radius);
  }
  close();
  return out;
}

type Kind = SignArt['kind'];
interface Candidate {
  tag: string; faces: readonly SignArt[]; chainage: number; status: SignStatus;
  side: SurveyedSign['side']; mount: SurveyedSign['mount']; against?: boolean;
  /** How far it may move along the road, and the chainages it must stay between. */
  moveM: number; window?: readonly [number, number];
  /** In a gore: the panel's place across the road. */
  fixed?: { lateral: number };
  /** Advance signs added by rule: the gore the posted distance counts to. */
  goreM?: number;
}

/** What crosses over the road, as chainages no sign may stand between. */
function deckSpans(route: WorldRoute): Array<readonly [number, number]> {
  const spans: Array<readonly [number, number]> = [];
  for (const p of overpassPlans(route)) { const reach = p.half / p.sin + Math.abs(18 * p.cos / p.sin) + 9; spans.push([p.spec.chainageM - reach, p.spec.chainageM + reach]); }
  for (const p of interchangePlans(route)) spans.push([p.crossroad.s - 24, p.crossroad.s + 24]);
  for (const s of linkCrossingsOver(route)) spans.push([s - 24, s + 24]);
  return spans;
}

/** Cross-section of the drawn road at a chainage: both outside paved edges, the median, and this direction's lanes. */
export function section(route: WorldRoute, s: number) {
  const { width } = route.sample(s);
  if (route.undividedAt(s)) {
    const c = undividedSection(width), lanes = twoWayLaneCentres(width, eastHasExtra(route, s));
    return { divided: false, right: c.pavedRightM, left: c.pavedLeftM, laneLeft: lanes.centreLineM, laneRight: c.rightEdgeM, theirLeft: c.leftEdgeM, theirRight: lanes.centreLineM, median: null, lanes: lanes.ours.length };
  }
  const c = crossSection(width);
  if (!route.hasOppositeCarriageway(s)) return { divided: true, right: c.pavedRightM, left: c.pavedLeftM, laneLeft: c.leftEdgeM, laneRight: c.rightEdgeM, theirLeft: c.leftEdgeM, theirRight: c.leftEdgeM, median: { centre: c.pavedLeftM - .9, gap: 1.1 }, lanes: c.lanes };
  // The other direction's own road can have more or fewer lanes than ours beside it.
  const o = oppositeAt(route, s, width), t = crossSection(westboundProfile(route.id, s, width)?.width ?? width);
  return { divided: true, right: c.pavedRightM, left: o.pavedOuterM, laneLeft: c.leftEdgeM, laneRight: c.rightEdgeM, theirLeft: o.centreM - t.rightEdgeM, theirRight: o.centreM - t.leftEdgeM,
    median: { centre: (c.pavedLeftM + o.pavedInnerM) / 2, gap: medianAt(route.id, s).gapM }, lanes: c.lanes };
}

interface Spot { lateral: number; poles?: readonly number[]; onPavement?: boolean; overhead: boolean }
/** Gap between panels that hang side by side. */
const PANEL_GAP_M = .25;
/** Where a sign's panel (or row of panels, `width` in all) and its poles stand across the road at chainage s, or null if it would stand on pavement. */
function spotFor(route: WorldRoute, s: number, c: Candidate, width: number): Spot | null {
  const x = section(route, s), k = c.against ? -1 : 1;
  const free = (d: number) => !insideInterchangeArea(route, s, d, 1) && !onInterchangePavement(route, s, d);
  /** Beyond the paved edge on one side, stepping out past any ramp until both posts are off its ground. */
  const roadside = (sign: 1 | -1): Spot | null => {
    for (let extra = 0; extra <= 30; extra += 2.5) {
      const inner = sign > 0 ? x.right + SIGN_EDGE_CLEARANCE_M + extra : x.left - SIGN_EDGE_CLEARANCE_M - extra, lateral = inner + sign * width / 2;
      if ([0, .5, 1].every(t => free(inner + sign * width * t))) return { lateral, overhead: false };
    }
    return null;
  };
  if (c.mount === 'ground') {
    if (c.side !== 'M') return roadside(k as 1 | -1);
    if (!x.median) return roadside(-1);
    // In the median: on the barrier when the face is no wider than the gap, on the grass of a wide one, else on an arm over the left lane.
    if (width <= x.median.gap + .1) return { lateral: x.median.centre, onPavement: true, overhead: false };
    if (x.median.gap > width + 3) return { lateral: x.median.centre + x.median.gap / 2 - 1.2 - width / 2, onPavement: true, overhead: false };
  }
  const right = c.against ? x.left : x.right, lanes: readonly [number, number] = c.against ? [x.theirLeft, x.theirRight] : [x.laneLeft, x.laneRight];
  // The post stands past any lane or ramp beside the road, and its arm reaches back over them.
  const arm = [0, 2, 4, 6, 8, 10, 12, 14].map(extra => right + k * (SIGN_EDGE_CLEARANCE_M - .5 + extra)).find(d => ![-1, 0, 1].some(e => onInterchangePavement(route, s, d + e)));
  if (c.side === 'M') {
    const pole = x.median ? x.median.centre : x.left - SIGN_EDGE_CLEARANCE_M;
    return { lateral: x.laneLeft + Math.max(width / 2 - .4, 1.8), poles: [pole], overhead: true };
  }
  if (arm === undefined) return null;
  // Panels line up with the outside edge line; a wide row of them may reach back over the shoulder.
  const lateral = c.against ? lanes[0] + width / 2 - .6 : lanes[1] - width / 2 + .6;
  if (c.mount === 'overhead' && width < 9) return { lateral, poles: [arm], overhead: true };
  const far = x.divided ? x.median!.centre : c.against ? x.right + SIGN_EDGE_CLEARANCE_M - .5 : x.left - SIGN_EDGE_CLEARANCE_M + .5;
  if (!x.divided && !free(far)) return null;
  const middle = (lanes[0] + lanes[1]) / 2, room = Math.abs(lanes[1] - lanes[0]) + 1.2;
  return { lateral: width > room ? middle : lateral, poles: [arm, far], overhead: true };
}

/** Exits eastbound traffic meets on a route, with a legend where the exit list has one. */
function exitsOf(route: WorldRoute): Array<{ exit: string; gore: number; lines?: readonly string[]; shields?: readonly RouteShield[] }> {
  const data = HIGHWAY_1_SIGNS[route.id];
  if (route.id !== HOPE_ROUTE_ID) return (data?.exits ?? []).map(([gore, exit]) => ({ exit, gore }));
  const plans = interchangePlans(route);
  return HOPE_EASTBOUND_EXITS.map(e => {
    const plan = plans.find(p => exitListNumber(p.spec.exit) === e.exit), ramp = plan && offRamp(plan), near = data?.exits.find(([, exit]) => exitListNumber(exit) === e.exit);
    return { ...e, gore: ramp ? ramp.spec.goreM : near ? near[0] : (plan ? plan.crossroad.s : chainageOfKm(e.km)) - 400 };
  }).filter(e => e.gore > 200 && e.gore < route.length - 150);
}

/** The game's own additions, tried after every surveyed sign and only where nothing surveyed says the same nearby. */
function modelledSigns(route: WorldRoute, surveyed: readonly Candidate[]): Candidate[] {
  const out: Candidate[] = [], data = HIGHWAY_1_SIGNS[route.id]!, end = route.length;
  const add = (c: Omit<Candidate, 'status' | 'side' | 'mount' | 'moveM'> & Partial<Candidate>) => out.push({ status: 'modelled', side: 'R', mount: 'ground', moveM: 200, ...c });
  const near = (from: number, to: number, test: (face: SignArt) => boolean, against = false) => surveyed.some(c => c.chainage >= from && c.chainage <= to && !!c.against === against && c.faces.some(test));
  const about = (kinds: readonly Kind[], exit: string) => (f: SignArt) => kinds.includes(f.kind) && 'exit' in f && f.exit.split('-').some(e => exitListNumber(e) === exitListNumber(exit));
  // Exits: an EXIT sign in every gore the game draws, and an advance and a direction sign where the inventory has none.
  const exits = exitsOf(route);
  exits.forEach((e, i) => {
    const before = Math.max(150, ...exits.slice(0, i).map(x => x.gore + 60).filter(g => g < e.gore - 100)), face = { exit: e.exit, ...(e.shields ? { shields: e.shields } : {}) };
    const legend = e.lines ?? surveyed.flatMap(c => c.faces).find((f): f is Extract<SignArt, { kind: 'exit-advance' }> => about(['exit-advance', 'exit-direction'], e.exit)(f))?.lines;
    if (!legend) return;
    const mount = route.id === HOPE_ROUTE_ID && e.gore < OVERHEAD_UNTIL_M ? 'overhead' as const : 'ground' as const;
    if (!near(e.gore - 3200, e.gore - 150, about(['exit-advance'], e.exit)) && e.gore - before > 250) {
      const at = Math.max(e.gore - 1000, before + 40);
      add({ tag: `exit-${e.exit}-advance`, faces: [{ kind: 'exit-advance', ...face, lines: legend, distance: advanceDistance(e.gore - at) }], goreM: e.gore, chainage: at, mount, moveM: 600, window: [before, e.gore - 180] });
    }
    if (!near(e.gore - 600, e.gore + 250, about(['exit-direction'], e.exit))) add({ tag: `exit-${e.exit}-direction`, faces: [{ kind: 'exit-direction', ...face, lines: legend }], chainage: e.gore, mount, moveM: 300, window: [e.gore - 300, e.gore + 300] });
  });
  for (const plan of interchangePlans(route)) {
    const ramp = offRamp(plan); if (!ramp) continue;
    // Where the painted gore is wide enough for the panel with 0.6 m clear on each side.
    const exit = exitListNumber(plan.spec.exit), pin = row0Pin(route, ramp), width = signSize({ kind: 'exit-gore', exit }).width;
    let q = ramp.qNose, row = rampRow(route, ramp, q, false);
    while (row.inside - pin < width + 1.2 && q < ramp.qEnd - 20) { q += 2; row = rampRow(route, ramp, q, false); }
    add({ tag: `exit-${exit}-gore`, faces: [{ kind: 'exit-gore', exit }], status: 'sourced', chainage: row.s, moveM: 0, fixed: { lateral: row.edge.line + (pin + row.inside) / 2 } });
  }
  for (const [exit, at, lateral, against] of linkNoses(route)) add({ tag: `exit-${exit}-gore-${Math.round(at)}`, faces: [{ kind: 'exit-gore', exit }], status: 'sourced', chainage: at, moveM: 0, fixed: { lateral: lateral }, ...(against ? { against: true } : {}) });
  // The race's own sign over its finish line: a message board, as the road's own ones.
  if (route.id === ROAD_BEYOND_ROUTE_ID) add({ tag: 'race-finish', faces: [{ kind: 'vms', lines: ['FINISH', 'BANFF'] }], chainage: FINISH_LINE_M + 1, mount: 'overhead', moveM: 12 });
  // Speed limits: where a zone of the Hope drive starts without a surveyed sign, and again after 6 km without one.
  if (route.id === HOPE_ROUTE_ID) for (const [from, kmh, status] of HOPE_SPEED_ZONES) if (!near(from - 400, from + 400, f => f.kind === 'speed' && f.kmh === kmh)) add({ tag: `speed-${from}`, faces: [{ kind: 'speed', kmh }], status, chainage: from, moveM: 300 });
  const limits = [...surveyed, ...out].filter(c => c.faces[0]!.kind === 'speed' && !c.against).map(c => c.chainage).sort((a, b) => a - b);
  for (let i = 0; i <= limits.length; i++) for (let s = (limits[i - 1] ?? 0) + 6000; s < (limits[i] ?? end) - 2500; s += 6000) add({ tag: `speed-again-${Math.round(s)}`, faces: [{ kind: 'speed', kmh: postedSpeedAt(route.id, s) }], chainage: s, moveM: 300 });
  // Bends that want a slower speed than the limit, 150 m ahead.
  let last = -Infinity;
  for (const b of bends(route)) {
    const limit = postedSpeedAt(route.id, b.from);
    if (b.kmh > limit - 10 || b.from < last + 700 || near(b.from - 500, b.from + 200, f => f.kind === 'warning' || f.kind === 'plate')) continue;
    last = b.to;
    const symbol: WarningSymbol = `${b.turnDeg > 75 && b.kmh <= 50 ? 'turn' : 'curve'}-${b.right ? 'right' : 'left'}`;
    add({ tag: `curve-${Math.round(b.from)}`, faces: [{ kind: 'warning', symbol }, { kind: 'plate', lines: [`${Math.max(30, b.kmh)} km/h`] }], chainage: b.from - 150, moveM: 80 });
  }
  // Lanes that end and start on the drawn road.
  let lanes = section(route, 0).lanes;
  for (let s = 40; s < end - 40; s += 20) {
    const now = section(route, s).lanes;
    if (now < lanes && route.sample(s).structure !== 'tunnel') {
      if (!near(s - 700, s + 200, f => f.kind === 'warning' && f.symbol === 'lane-ends-right')) add({ tag: `lane-ends-${s}`, faces: [{ kind: 'warning', symbol: 'lane-ends-right' }, { kind: 'plate', lines: ['200 m'] }], chainage: s - 200, moveM: 80 });
    } else if (now > lanes && now === 2) add({ tag: `keep-right-${s}`, faces: [{ kind: 'panel', colour: 'white', lines: ['Slower traffic', 'keep right'], size: 'small' }], chainage: s + 60, moveM: 120 });
    lanes = now;
  }
  // HOV lane: a diamond sign over the median where it starts and about every 1.5 km, and its end.
  if (route.id === HOPE_ROUTE_ID) for (const hov of HOPE_HIGHWAY_1_CORRIDOR.hovSections ?? []) {
    const people = `${hov.occupants}+ PERSONS`;
    for (let s = hov.fromM + 60; s < hov.toM - 400; s += 1500) add({ tag: `hov-${Math.round(s)}`, faces: [{ kind: 'hov', lines: [s < hov.fromM + 100 ? 'LANE BEGINS' : 'LANE', people] }], chainage: s, side: 'M', moveM: 300 });
    add({ tag: 'hov-ends', faces: [{ kind: 'hov', lines: ['LANE', 'ENDS'] }], chainage: hov.toM, side: 'M', moveM: 200 });
  }
  // Avalanche areas: no stopping from before the first path of a group to after its last (P-104, W-106 in BC's manual).
  const paths = data.avalanchePaths;
  for (let i = 0; i < paths.length;) {
    let j = i; while (j + 1 < paths.length && paths[j + 1]! - paths[j]! < 1500) j++;
    const from = paths[i]! - 250, to = paths[j]! + 250;
    for (let s = from; s < to - 600 || s === from; s += 2000) {
      add({ tag: `avalanche-${Math.round(s)}`, faces: [{ kind: 'panel', colour: 'white', lines: ['No stopping', 'Avalanche area'], size: 'small' }], chainage: s, moveM: 250 });
      add({ tag: `avalanche-west-${Math.round(s)}`, faces: [{ kind: 'panel', colour: 'white', lines: ['No stopping', 'Avalanche area'], size: 'small' }], chainage: to - (s - from), against: true, moveM: 250 });
    }
    add({ tag: `avalanche-ends-${Math.round(to)}`, faces: [{ kind: 'panel', colour: 'yellow', lines: ['Avalanche', 'area ends'], size: 'small' }], chainage: to, moveM: 250 });
    add({ tag: `avalanche-ends-west-${Math.round(from)}`, faces: [{ kind: 'panel', colour: 'yellow', lines: ['Avalanche', 'area ends'], size: 'small' }], chainage: from, against: true, moveM: 250 });
    i = j + 1;
  }
  // Trans-Canada route marker where a long stretch would carry no sign at all.
  const taken = [...surveyed, ...out].filter(c => !c.against).map(c => c.chainage).sort((a, b) => a - b);
  let marker = 0;
  for (let i = 1; i < taken.length; i++) if (taken[i]! - taken[i - 1]! > 1800 && taken[i - 1]! > marker + 5000) { marker = taken[i - 1]! + 700; add({ tag: `marker-${Math.round(marker)}`, faces: [{ kind: 'route-marker', direction: 'EAST' }], chainage: marker, moveM: 300 }); }
  return out;
}

/** Whether the road runs in the open here (`overBridges`: a gantry may stand on a bridge). */
const isOpen = (route: WorldRoute, s: number, overBridges: boolean) => [-12, 0, 12].every(d => {
  const t = s + d;
  if (t < 0 || t > route.length) return false;
  const { structure } = route.sample(t);
  return structure === 'road' || (overBridges && structure === 'bridge');
});

const plansCache = new WeakMap<WorldRoute, PlacedSign[]>();
/** Distance kept between signs that a driver would read one behind the other. */
const SPACING_M = { small: 18, ground: 40, overhead: 60 } as const;
const spacingClass = (c: Candidate): keyof typeof SPACING_M => c.mount !== 'ground' ? 'overhead' : ['km-post', 'exit-gore'].includes(c.faces[0]!.kind) || c.side === 'M' ? 'small' : 'ground';

/** Every sign of one section of the highway, sorted by chainage. Routes without sign data carry none. */
export function roadSignsFor(route: WorldRoute): readonly PlacedSign[] {
  let signs = plansCache.get(route);
  // Precomputed offsets belong to the eased, surveyed carriageways. A
  // stand-alone NRN corridor can have wider shoulders at the same station.
  if (!signs) plansCache.set(route, signs = placeRoadSigns(route, route.data.eased ? signPlaces(route.id) : undefined));
  return signs;
}
/** Finding a free spot for each sign looks at every ramp of a section, so the places come from a file (scripts/road-places.mjs); `made` takes them down while they are worked out. */
export function placeRoadSigns(route: WorldRoute, places?: ReadonlyMap<string, SignPlace>, made?: Map<string, SignPlace>): PlacedSign[] {
  const out: PlacedSign[] = [], data = HIGHWAY_1_SIGNS[route.id];
  if (data && route.stationCount > 1) {
    const surveyed: Candidate[] = data.signs.flatMap((sign, i): Candidate[] => {
      const base = { tag: `sign-${Math.round(sign.s)}-${i}`, faces: sign.faces, chainage: sign.s, status: sign.modelled ? 'modelled' as const : 'sourced' as const, mount: sign.mount, moveM: 420, ...(sign.against ? { against: true } : {}) };
      // One each side: the pair of a one-way road stands right and in the median, that of a two-way road faces both ways.
      if (sign.side === 'B') return [{ ...base, side: 'R' }, route.twoWayAt(sign.s) ? { ...base, tag: `${base.tag}-w`, side: 'R', against: true } : { ...base, tag: `${base.tag}-m`, side: 'M' }];
      return [{ ...base, side: sign.side === 'L' ? 'M' : sign.side === 'A' ? 'R' : sign.side, mount: sign.side === 'A' ? 'bridge' : sign.mount }];
    }).filter(c => c.faces[0]!.kind !== 'exit-gore'); // the gore's own sign is placed on the ramp the game draws
    const taken: Array<{ s: number; against: boolean; median: boolean; space: keyof typeof SPACING_M }> = [], decks = places ? [] : deckSpans(route);
    const place = (wanted: Candidate): boolean => {
      const known = places?.get(wanted.tag), c: Candidate = known && known[2] > 1 ? { ...wanted, mount: 'overhead' } : wanted; if (places && !known) return false;
      const space = spacingClass(c), sizes = c.faces.map(art => {
        const { width, height } = signSize(art), scale = route.undividedAt(clamp(c.chainage, 0, route.length)) && c.mount === 'ground' && GUIDES.has(art.kind) && !(art.kind === 'panel' && art.size) ? TWO_WAY_GUIDE_SCALE : 1;
        return { art, width: width * scale, height: height * scale };
      });
      const beside = sizes.filter(f => f.art.kind !== 'plate'), width = beside.reduce((n, f) => n + f.width, 0) + PANEL_GAP_M * (beside.length - 1);
      const tries = known ? [known[0] - c.chainage] : c.moveM === 0 ? [0] : [0, ...Array.from({ length: Math.ceil(c.moveM / 10) }, (_, i) => [-(i + 1) * 10, (i + 1) * 10]).flat()];
      for (const d of tries) {
        const s = known ? known[0] : c.chainage + d;
        if (!known && (s < 40 || s > route.length - 40 || (c.window && (s < c.window[0] || s > c.window[1])))) continue;
        if (!known && taken.some(t => t.against === !!c.against && (t.median === (c.side === 'M') || t.space === 'overhead' && space === 'overhead') && Math.abs(t.s - s) < (t.space === space ? SPACING_M[space] : SPACING_M.small))) continue;
        // The yard of a fuel stop is for cars: its signs stand before or after it.
        if (!known && !c.fixed && c.side !== 'M' && !c.against && c.mount === 'ground' && atYard(route.id, s, 8)) continue;
        if (!known && !c.fixed && (!isOpen(route, s, c.mount === 'bridge') || decks.some(([a, b]) => s > a && s < b))) continue;
        const spot = known ? { lateral: known[1], overhead: known[2] > 1, onPavement: known[2] % 2 === 1, ...(known[3] ? { poles: known[3] } : {}) } : c.fixed ? { ...c.fixed, overhead: false, onPavement: true } : spotFor(route, s, c, width);
        if (!spot) continue;
        // A centre post or the foot of an overhead arm can now land on a
        // left exit. Try the next station before caching the sign position.
        if (!known && !c.fixed && (c.side === 'M' || spot.poles)) {
          const p = route.sample(s);
          if ((spot.poles ?? [spot.lateral]).some(d => linkPavementAt(route, p.x + Math.cos(p.heading)*d,
            p.z - Math.sin(p.heading)*d, s, 1).some(h => h.plan.spec.median))) continue;
        }
        made?.set(c.tag, [round(s), round(spot.lateral), (spot.overhead ? 2 : 0) + (spot.onPavement ? 1 : 0), spot.poles?.map(round)]);
        taken.push({ s, against: !!c.against, median: c.side === 'M', space });
        const plates = sizes.filter(f => f.art.kind === 'plate'), plateM = plates.reduce((n, f) => n + f.height + .04, 0);
        const foot = spot.overhead ? OVERHEAD_CLEARANCE_M : c.faces[0]!.kind === 'exit-gore' ? 1.2 : c.faces[0]!.kind === 'km-post' ? 1.3 : spot.onPavement ? 2.2 : GROUND_CLEARANCE_M;
        // From the driver's left to right; for the other direction that is from our right to left.
        const k = c.against ? -1 : 1;
        let along = -width / 2, under = foot + plateM;
        sizes.forEach((face, i) => {
          const art: SignArt = face.art.kind === 'exit-advance' && c.goreM !== undefined ? { ...face.art, distance: advanceDistance(c.goreM - s) } : face.art, plate = art.kind === 'plate';
          if (plate) under -= face.height + .04;
          out.push({ id: i ? `${c.tag}~${i}` : c.tag, chainage: s, lateral: spot.lateral + (plate ? 0 : k * (along + face.width / 2)), widthM: face.width, heightM: face.height,
            mount: spot.overhead ? 'overhead' : 'ground', ...(spot.poles && !i ? { poles: spot.poles } : {}), ...(i ? { shared: c.tag } : {}),
            clearanceM: plate ? under : foot + plateM, diamond: art.kind === 'warning', art, status: c.status, ...(c.against ? { against: true } : {}), ...(spot.onPavement ? { onPavement: true } : {}) });
          if (!plate) along += face.width + PANEL_GAP_M;
        });
        return true;
      }
      return false;
    };
    // Gore signs first: they cannot move. Then the surveyed signs, then the game's own additions.
    const added = modelledSigns(route, surveyed);
    for (const c of [...added.filter(a => a.fixed), ...surveyed, ...added.filter(a => !a.fixed)]) {
      // Where ramps leave no verge to stand on, a guide sign hangs over the lanes instead.
      if (!place(c) && c.mount === 'ground' && c.side !== 'M' && GUIDES.has(c.faces[0]!.kind)) place({ ...c, mount: 'overhead' });
    }
    out.sort((a, b) => a.chainage - b.chainage || (a.id < b.id ? -1 : 1));
  }
  return out;
}
const round = (v: number) => Math.round(v * 1000) / 1000;

/** The signs whose chainage lies in [from, to) (a streamed tile's interval). */
export function roadSignsIn(route: WorldRoute, from: number, to: number): PlacedSign[] {
  return roadSignsFor(route).filter(s => s.chainage >= from && s.chainage < to);
}

/** Whether a route, or any section of a joined one, carries its own signs. */
export function carriesRoadSigns(routeIds: readonly string[]): boolean { return routeIds.some(id => !!HIGHWAY_1_SIGNS[id]); }

/** Drivers read a sign from this far back; what grows between there and the panel is kept cut. */
const SIGHT_M = 110;
/**
 * Whether something `radiusM` wide standing at a point of the route (chainage, lateral) hides a
 * roadside sign from the lane beside it. Only signs within sight of [from, to) are looked at.
 */
export function signScreen(route: WorldRoute, from: number, to: number): (chainage: number, lateral: number, radiusM: number) => boolean {
  const views = roadSignsFor(route).filter(s => s.chainage > from - SIGHT_M && s.chainage < to + SIGHT_M).map(s => {
    const x = section(route, s.chainage), eye = s.against ? (x.theirLeft + x.theirRight) / 2 : (x.laneLeft + x.laneRight) / 2;
    return { s: s.chainage, back: s.against ? 1 : -1, eye, near: s.lateral - s.widthM / 2, far: s.lateral + s.widthM / 2 };
  });
  return (chainage, lateral, radiusM) => views.some(v => {
    const ahead = (chainage - v.s) * v.back; // from the panel toward the driver
    if (ahead < -radiusM || ahead > SIGHT_M) return false;
    const t = Math.max(0, ahead) / SIGHT_M, a = v.near + (v.eye - v.near) * t, b = v.far + (v.eye - v.far) * t;
    return lateral > Math.min(a, b) - radiusM && lateral < Math.max(a, b) + radiusM;
  });
}
