/**
 * Road signs along the Hope drive (Highway 1, Horseshoe Bay to Hope, eastbound).
 *
 * Sources (docs/ROAD-SIGNS.md has the full list and what is modelled):
 * - Exit numbers and the roads they serve: the BC Ministry of Transportation's highway exits
 *   list (exit numbers are kilometres east of Horseshoe Bay) and the Highway 1 exit list on
 *   Wikipedia for the kilometre of each crossroad. The legends are short forms of those names
 *   written for this game, in the style of BC guide signs; they are not copies of real panels.
 * - Kilometre to route chainage: calibrated on the route's own structures (Ironworkers
 *   Memorial bridge, Cassiar tunnel, Port Mann bridge) and the nine surveyed interchanges.
 * - Speed zones: an 80 km/h zone on the North Shore (news reports), 100 km/h from Whatcom
 *   Road to Hope (BC government, November 2018). The 90 km/h Vancouver-Burnaby zone and the
 *   100 km/h zone from the Port Mann bridge to Whatcom Road are modelled.
 * - Sign styles were checked against street-level imagery (overhead "next exits" panels in
 *   Burnaby, ground-mounted guide signs in the Fraser Valley, gantries at Hope); no imagery is
 *   used in the game.
 *
 * Where a crossroad has a surveyed interchange in tools/corridor/hope-highway-1.json, its signs
 * follow that interchange's eastbound exit ramp (direction sign at the gore, an EXIT sign in the
 * gore nose). Elsewhere the gore is estimated 400 m before the crossroad and only the advance
 * and direction signs are placed. Everything here is a pure function of the route, so
 * neighbouring streamed tiles agree on every sign.
 */
import type { WorldRoute } from './route';
import { crossSection } from './carriageway';
import { HOPE_ROUTE_ID } from './highway-lanes';
import { insideInterchangeArea, interchangePlans, onInterchangePavement, rampRow, type InterchangePlan, type RampPlan } from './interchanges';

export interface RouteShield { network: 'tch' | 'bc'; number: string; direction?: 'N' | 'S' | 'E' | 'W' }
/** What a sign face shows. Drawn by src/render/road-sign-art.ts in the game's own lettering. */
export type SignArt =
  | { kind: 'exit-advance'; exit: string; shields?: readonly RouteShield[]; lines: readonly string[]; distance: string }
  | { kind: 'exit-direction'; exit: string; shields?: readonly RouteShield[]; lines: readonly string[] }
  | { kind: 'exit-gore'; exit: string }
  | { kind: 'next-exits'; rows: readonly (readonly [string, string])[] }
  | { kind: 'destinations'; rows: readonly (readonly [string, string])[] }
  | { kind: 'speed'; kmh: number }
  | { kind: 'route-marker'; direction: 'EAST' }
  | { kind: 'community'; name: string; detail?: string }
  | { kind: 'warning'; symbol: 'curve-left' | 'curve-right' | 'deer' };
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
  /** Lateral offset of the cantilever pole (overhead signs only). */
  readonly poleLateral?: number;
  /** The panel's lowest edge stands this high above the higher of the ground and the road at the sign. */
  readonly clearanceM: number;
  /** Whether a diamond (warning) panel. */
  readonly diamond: boolean;
  readonly art: SignArt;
  readonly status: SignStatus;
  /** Stands on ramp pavement height (the gore nose) rather than the ground. */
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

/** Posted limits for eastbound traffic: [from chainage, km/h, status]. */
export const HOPE_SPEED_ZONES: readonly (readonly [number, number, SignStatus])[] = [
  [900, 80, 'modelled'], // West Vancouver: modelled as the North Shore limit
  [13900, 80, 'sourced'], // North Shore 80 km/h zone
  [24300, 90, 'modelled'], // Vancouver and Burnaby, after the Ironworkers bridge
  [46800, 100, 'modelled'], // Surrey to Whatcom Road, after the Port Mann bridge
  [chainageOfKm(95.51) + 600, 100, 'sourced'], // Whatcom Road to Hope (BC 2018)
];
export function postedSpeedKmh(chainage: number): number {
  let kmh = HOPE_SPEED_ZONES[0]![1];
  for (const [from, limit] of HOPE_SPEED_ZONES) if (chainage >= from) kmh = limit;
  return kmh;
}

/** Municipal boundaries crossed eastbound (chainage, name). Placed just past bridges where the line is mid-river. */
export const HOPE_COMMUNITIES: readonly { chainage: number; name: string; detail?: string; status: SignStatus }[] = [
  { chainage: 1100, name: 'West Vancouver', detail: 'District', status: 'modelled' },
  { chainage: chainageOfKm(14.2), name: 'North Vancouver', detail: 'District', status: 'modelled' },
  { chainage: 24300, name: 'Vancouver', status: 'sourced' },
  { chainage: chainageOfKm(28.02) + 150, name: 'Burnaby', status: 'sourced' },
  { chainage: chainageOfKm(40.9), name: 'Coquitlam', status: 'modelled' },
  { chainage: 46800, name: 'Surrey', status: 'modelled' },
  { chainage: chainageOfKm(57.4), name: 'Langley', detail: 'Township', status: 'modelled' },
  { chainage: chainageOfKm(74.4), name: 'Abbotsford', status: 'modelled' },
  { chainage: 106450, name: 'Chilliwack', status: 'modelled' },
  { chainage: chainageOfKm(158.5), name: 'Hope', detail: 'District', status: 'modelled' },
];

/** Towns named on the distance signs, by the exit that serves them. */
const DESTINATIONS: readonly (readonly [string, string])[] = [['Langley', '58'], ['Abbotsford', '90'], ['Chilliwack', '119'], ['Hope', '170']];
/** Exits after which a distance sign stands (rural stretches). */
const DESTINATION_SIGN_AFTER = new Set(['61', '73', '92', '109', '135', '153']);
/** Modelled wildlife warnings (the open Fraser Valley floor east of Rosedale). */
const WILDLIFE_WARNINGS = [chainageOfKm(141), chainageOfKm(156)];

const OVERHEAD_UNTIL_M = 62500;
/** Lateral clear distance from the paved edge to a ground sign's nearest edge. */
export const SIGN_EDGE_CLEARANCE_M = 2.5;
const GROUND_CLEARANCE_M = 2;
/** Overhead panels: lowest edge above the road. */
export const OVERHEAD_CLEARANCE_M = 5.4;
const MIN_SPACING_M = 70;

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
/** Panel size (metres) for a face: 300 mm capitals on guide signs, BC freeway sizes for regulatory and warning signs. */
export function signSize(art: SignArt): { width: number; height: number } {
  const longest = (rows: readonly string[]) => Math.max(0, ...rows.map(r => r.length));
  switch (art.kind) {
    case 'exit-advance': case 'exit-direction': {
      const shieldRow = art.shields?.length ? 1 : 0, rows = art.lines.length + shieldRow + (art.kind === 'exit-advance' ? 1 : 0);
      const width = clamp(Math.max(longest(art.lines) * .24 + 1.2, (art.shields?.length ?? 0) * 1.3 + 1), 3, 7);
      return { width, height: .6 + rows * .55 + .3 };
    }
    case 'exit-gore': return { width: 1.8, height: 1.2 };
    case 'next-exits': case 'destinations': {
      const width = clamp(longest(art.rows.map(r => r[0])) * .22 + 2.2, 3.4, 6.5);
      return { width, height: art.rows.length * .55 + .45 };
    }
    case 'speed': return { width: .9, height: 1.2 };
    case 'route-marker': return { width: .9, height: 1.3 };
    case 'community': return { width: clamp(art.name.length * .26 + 1, 2.6, 6), height: art.detail ? 1.5 : 1.1 };
    case 'warning': return { width: .9, height: .9 };
  }
}

/** A stable key for the face's appearance (signs that look the same share a texture slot). */
export function artKey(art: SignArt): string { return JSON.stringify(art); }

interface Candidate { art: SignArt; chainage: number; priority: number; status: SignStatus; mount: SignMount; moveM: number; fixed?: { lateral: number; onPavement?: boolean }; tag: string;
  /** Chainage limits a move must respect (an advance sign stays ahead of its exit's direction sign). */
  window?: readonly [number, number];
  /** Exit advance signs: the gore the posted distance counts to. */
  goreM?: number }

const isRoad = (route: WorldRoute, s: number) => {
  for (const d of [-12, 0, 12]) { const t = s + d; if (t < 0 || t > route.length || route.sample(t).structure !== 'road') return false; }
  return true;
};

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

function formatDistance(m: number): string {
  if (m < 950) return `${Math.max(100, Math.round(m / 100) * 100)} m`;
  return m < 9950 ? `${(Math.round(m / 100) / 10).toFixed(1)} km` : `${Math.round(m / 1000)} km`;
}

/** Points of tight curvature where a curve warning stands, from the route's own heading. */
function curveWarnings(route: WorldRoute, from: number, to: number): Array<{ chainage: number; symbol: 'curve-left' | 'curve-right' }> {
  const out: Array<{ chainage: number; symbol: 'curve-left' | 'curve-right' }> = [], step = 20, span = 160;
  let lastEnd = -Infinity;
  for (let s = from; s + span < to; s += step) {
    const a = route.sample(s).heading, b = route.sample(s + span).heading;
    let turn = b - a; while (turn > Math.PI) turn -= 2 * Math.PI; while (turn < -Math.PI) turn += 2 * Math.PI;
    const radius = span / Math.max(1e-6, Math.abs(turn));
    // A curve tighter than the design radius for the posted limit (about 400 m at 100 km/h, 250 m at 80).
    const limit = postedSpeedKmh(s) >= 100 ? 420 : postedSpeedKmh(s) >= 90 ? 330 : 250;
    if (radius < limit && s > lastEnd + 600) { out.push({ chainage: s - 180, symbol: turn > 0 ? 'curve-right' : 'curve-left' }); lastEnd = s + span; }
  }
  return out;
}

function candidates(route: WorldRoute): Candidate[] {
  const out: Candidate[] = [], plans = interchangePlans(route), end = Math.min(route.length, 171274) - 150;
  const exits = HOPE_EASTBOUND_EXITS.map(e => {
    const plan = plans.find(p => exitListNumber(p.spec.exit) === e.exit), ramp = plan && offRamp(plan);
    const crossroad = plan ? plan.crossroad.s : chainageOfKm(e.km);
    return { ...e, plan, ramp, crossroad, gore: ramp ? ramp.spec.goreM : crossroad - 400 };
  }).filter(e => e.gore > 600 && e.crossroad < end);
  const overhead = (s: number): SignMount => s < OVERHEAD_UNTIL_M ? 'overhead' : 'ground';
  exits.forEach((e, i) => {
    const prev = exits[i - 1], next = exits[i + 1], status: SignStatus = e.ramp ? 'sourced' : 'modelled';
    const room = prev ? e.gore - prev.crossroad : Infinity;
    // Advance sign about 1 km ahead (or halfway from the last crossroad where exits are closer), and 2 km on rural stretches.
    const advance = room > 1300 ? 1000 : Math.max(250, room * .55);
    out.push({ tag: `exit-${e.exit}-advance`, art: { kind: 'exit-advance', exit: e.exit, ...(e.shields ? { shields: e.shields } : {}), lines: e.lines, distance: advanceDistance(advance) }, goreM: e.gore, chainage: e.gore - advance, priority: 2, status, mount: overhead(e.gore - advance), moveM: 800, window: [Math.max(300, Math.min(prev ? prev.gore + 60 : 300, e.gore - 1500)), e.gore - 250] });
    if (room > 3000 && e.gore - 2000 > 600) out.push({ tag: `exit-${e.exit}-advance-2`, art: { kind: 'exit-advance', exit: e.exit, ...(e.shields ? { shields: e.shields } : {}), lines: e.lines, distance: '2 km' }, goreM: e.gore, chainage: e.gore - 2000, priority: 3, status, mount: 'ground', moveM: 150, window: [prev ? prev.crossroad + 300 : 300, e.gore - 1300] });
    // Direction sign where the exit lane starts to leave (the gore), with its arrow.
    out.push({ tag: `exit-${e.exit}-direction`, art: { kind: 'exit-direction', exit: e.exit, ...(e.shields ? { shields: e.shields } : {}), lines: e.lines }, chainage: e.gore, priority: 1, status, mount: overhead(e.gore), moveM: 300, window: [e.gore - 300, e.crossroad - 60] });
    if (e.ramp) {
      // EXIT sign in the painted gore nose, just past where the ramp pavement separates.
      // Where the painted gore is wide enough for the panel with 0.6 m clear on each side.
      const pin = row0Pin(route, e.ramp), width = signSize({ kind: 'exit-gore', exit: e.exit }).width;
      let q = e.ramp.qNose, row = rampRow(route, e.ramp, q, false);
      while (row.inside - pin < width + 1.2 && q < e.ramp.qEnd - 20) { q += 2; row = rampRow(route, e.ramp, q, false); }
      const w = (pin + row.inside) / 2;
      out.push({ tag: `exit-${e.exit}-gore`, art: { kind: 'exit-gore', exit: e.exit }, chainage: row.s, priority: 0, status, mount: 'ground', moveM: 0, fixed: { lateral: row.edge.line + w, onPavement: true } });
    }
    // After the on-ramp: next exits (metro) or town distances (rural), then the route marker.
    const after = e.crossroad + (e.plan ? Math.abs(e.plan.crossroad.s - e.gore) + 450 : 650);
    const ahead = exits.slice(i + 1, i + 4).filter(x => x.gore > after + 200);
    if (e.crossroad < OVERHEAD_UNTIL_M && ahead.length && ahead[0]!.gore - after > 1100) out.push({ tag: `exit-${e.exit}-next`, art: { kind: 'next-exits', rows: ahead.map(x => [x.lines[0]!, formatDistance(x.gore - after)] as const) }, chainage: after, priority: 4, status: 'modelled', mount: 'overhead', moveM: 150 });
    if (DESTINATION_SIGN_AFTER.has(e.exit)) {
      const rows: Array<readonly [string, string]> = [];
      for (const [name, ex] of DESTINATIONS) {
        const x = exits.find(y => y.exit === ex);
        if (x && x.crossroad > after + 1500 && rows.length < 3) rows.push([name, String(Math.round((x.crossroad - after) / 1000))]);
      }
      if (rows.length) out.push({ tag: `exit-${e.exit}-destinations`, art: { kind: 'destinations', rows }, chainage: after, priority: 4, status: 'modelled', mount: 'ground', moveM: 200 });
    }
    if (!next || next.gore - after > 1500) out.push({ tag: `exit-${e.exit}-marker`, art: { kind: 'route-marker', direction: 'EAST' }, chainage: after + 350, priority: 6, status: 'modelled', mount: 'ground', moveM: 200 });
  });
  // Speed limits: where each zone starts, then about every 5 km.
  HOPE_SPEED_ZONES.forEach(([from, kmh, status], i) => {
    const until = Math.min(end, HOPE_SPEED_ZONES[i + 1]?.[0] ?? end);
    for (let s = from; s < until - 800; s += 5000) out.push({ tag: `speed-${Math.round(s)}`, art: { kind: 'speed', kmh }, chainage: s, priority: s === from ? 1 : 5, status, mount: 'ground', moveM: 300 });
  });
  for (const c of HOPE_COMMUNITIES) if (c.chainage < end) out.push({ tag: `community-${c.name}`, art: { kind: 'community', name: c.name, ...(c.detail ? { detail: c.detail } : {}) }, chainage: c.chainage, priority: 3, status: c.status, mount: 'ground', moveM: 250 });
  for (const s of WILDLIFE_WARNINGS) if (s < end) out.push({ tag: `deer-${Math.round(s)}`, art: { kind: 'warning', symbol: 'deer' }, chainage: s, priority: 7, status: 'modelled', mount: 'ground', moveM: 400 });
  for (const c of curveWarnings(route, 1500, end)) out.push({ tag: `curve-${Math.round(c.chainage)}`, art: { kind: 'warning', symbol: c.symbol }, chainage: c.chainage, priority: 5, status: 'modelled', mount: 'ground', moveM: 60 });
  return out.filter(c => c.chainage > 300 && c.chainage < end);
}

/** Where a sign's panel centre and pole stand across the road at chainage s, or null if it would stand on pavement. */
function lateralFor(route: WorldRoute, s: number, mount: SignMount, width: number): { lateral: number; poleLateral?: number } | null {
  const c = crossSection(route.sample(s).width);
  if (mount === 'overhead') {
    const pole = c.pavedRightM + SIGN_EDGE_CLEARANCE_M - .5, lateral = c.rightEdgeM - width / 2 + .6;
    if (insideInterchangeArea(route, s, pole, 1)) return null;
    return { lateral, poleLateral: pole };
  }
  // Out past any ramp: step outward until both posts are off interchange ground.
  for (let extra = 0; extra <= 30; extra += 5) {
    const lateral = c.pavedRightM + SIGN_EDGE_CLEARANCE_M + extra + width / 2;
    if (![lateral - width / 2, lateral + width / 2].some(d => insideInterchangeArea(route, s, d, 1) || onInterchangePavement(route, s, d))) return { lateral };
  }
  return null;
}

const plansCache = new WeakMap<WorldRoute, PlacedSign[]>();
/**
 * Every sign of a route, sorted by chainage. Only the Hope Highway 1 route carries signs. Signs
 * keep at least 70 m apart on their side: a lower-priority sign moves along the road (within its
 * own allowance), off bridges and tunnels, or is left out.
 */
export function roadSignsFor(route: WorldRoute): readonly PlacedSign[] {
  const cached = plansCache.get(route);
  if (cached) return cached;
  const out: PlacedSign[] = [];
  if (route.id === HOPE_ROUTE_ID) {
    const taken: number[] = [];
    const list = candidates(route).sort((a, b) => a.priority - b.priority || a.chainage - b.chainage);
    for (const c of list) {
      const { width, height } = signSize(c.art);
      const tries = c.moveM === 0 ? [0] : [0, ...Array.from({ length: Math.ceil(c.moveM / 20) }, (_, i) => [(i + 1) * 20, -(i + 1) * 20]).flat()];
      for (const d of tries) {
        const s = c.chainage + d;
        if (s < 300 || s > route.length - 50 || (c.window && (s < c.window[0] || s > c.window[1]))) continue;
        const spacing = c.fixed ? 25 : MIN_SPACING_M;
        if (taken.some(t => Math.abs(t - s) < spacing)) continue;
        if (!c.fixed && !isRoad(route, s)) continue;
        const place = c.fixed ?? lateralFor(route, s, c.mount, width);
        if (!place) continue;
        taken.push(s);
        const art: SignArt = c.art.kind === 'exit-advance' && c.goreM !== undefined ? { ...c.art, distance: advanceDistance(c.goreM - s) } : c.art;
        out.push({ id: c.tag, chainage: s, lateral: place.lateral, widthM: width, heightM: height, mount: c.mount,
          ...('poleLateral' in place && place.poleLateral !== undefined ? { poleLateral: place.poleLateral } : {}),
          clearanceM: c.mount === 'overhead' ? OVERHEAD_CLEARANCE_M : c.art.kind === 'exit-gore' ? 1.2 : GROUND_CLEARANCE_M,
          diamond: c.art.kind === 'warning', art, status: c.status, ...('onPavement' in place && place.onPavement ? { onPavement: true } : {}) });
        break;
      }
    }
    out.sort((a, b) => a.chainage - b.chainage);
  }
  plansCache.set(route, out);
  return out;
}

/** The signs whose chainage lies in [from, to) (a streamed tile's interval). */
export function roadSignsIn(route: WorldRoute, from: number, to: number): PlacedSign[] {
  return roadSignsFor(route).filter(s => s.chainage >= from && s.chainage < to);
}
