/**
 * Race stages (legs) along Highway 1. The source of truth is tools/legs/highway-1-legs.json;
 * scripts/race-legs.mjs validates it against each leg's world package and the corridor survey
 * and writes src/race/generated/highway-1-legs.ts. Edit the JSON, never the generated module.
 *
 * Each leg is one world package with its own frame (served under `servedAt`). A player who
 * finishes a leg continues on the next one: the race clock, the car and the result of every
 * finished leg carry over (see LegCarry). Checkpoints are real places along the leg.
 */
import { HIGHWAY_1_LEGS } from './generated/highway-1-legs';

export interface LegPlace {
  id: string; name: string; area: string;
  /** Leg chainage of the checkpoint (local metres from the leg start). */
  chainageM: number;
  /** Distance from the source position to the road, metres. */
  offsetM: number;
  status: 'checked' | 'modelled'; evidence: string;
}
export type LegFinish =
  | { kind: 'hope-water-avenue'; name: string; detail: string }
  | { kind: 'line'; name: string; detail: string; chainageM: number; status: 'checked' | 'modelled'; evidence: string };
export interface RaceLeg {
  id: string; title: string; routeId: string;
  /** Same-origin folder that holds the leg's world package (route-manifest.json, tiles). */
  servedAt: string;
  from: string; to: string; region: string; chapter?: string;
  heading: 'north' | 'south' | 'east' | 'west';
  /** divided: one carriageway each way (the Hope drive); two-way: one undivided road. */
  road: 'divided' | 'two-way';
  roadSpeedKmh: number;
  /** Chainage of the start grid: the player and the field line up here, in from the start of the road mesh. */
  gridM: number;
  lengthM: number; nationalChainageOffsetM: number;
  places: readonly LegPlace[]; finish: LegFinish; next?: string;
}
export interface RaceLegList { checked: string; note: string; licences: readonly string[]; legs: readonly RaceLeg[] }

export const RACE_LEGS: readonly RaceLeg[] = HIGHWAY_1_LEGS.legs;
export const FIRST_LEG_ID = RACE_LEGS[0]!.id;

export function legById(id: string): RaceLeg | undefined { return RACE_LEGS.find(leg => leg.id === id); }
export function legForRoute(routeId: string): RaceLeg | undefined { return RACE_LEGS.find(leg => leg.routeId === routeId); }
export function nextLeg(leg: RaceLeg): RaceLeg | undefined { return leg.next ? legById(leg.next) : undefined; }
/** 1-based stage number in race order. */
export function stageNumber(leg: RaceLeg): number { return RACE_LEGS.indexOf(leg) + 1; }

/** The chainage at which this leg is scored, when it is a plain line finish. */
export function finishChainage(leg: RaceLeg): number | null { return leg.finish.kind === 'line' ? leg.finish.chainageM : null; }

/** Named checkpoints for the campaign: every place, in road order. */
export function legCheckpoints(leg: RaceLeg): ReadonlyArray<{ id: string; name: string; startM: number }> {
  return leg.places.map(place => ({ id: place.id, name: place.name, startM: place.chainageM }));
}

/**
 * Maps a same-origin `/world/...` request onto a leg's folder, so the unchanged world loader
 * and streaming pilot read the leg package. Only `/world/` paths are rewritten.
 */
export function legWorldFetch(leg: RaceLeg, inner: typeof fetch = (input, init) => fetch(input, init)): typeof fetch {
  if (!/^\/world\/(legs\/[a-z0-9-]+\/)?$/.test(leg.servedAt)) throw new Error('Invalid leg world folder');
  if (leg.servedAt === '/world/') return inner;
  return (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.pathname + input.search : input.url;
    if (typeof input !== 'string' || !url.startsWith('/world/') || url.startsWith('/world/legs/')) return inner(input, init);
    return inner(leg.servedAt + url.slice('/world/'.length), init);
  };
}

/** What the HUD shows on a leg: where the car is, what is next, and the objective. */
export interface LegHud { eyebrow: string; place: string; objective: string; checkpoint: string }
export function legHud(leg: RaceLeg, progressM: number, finished = false): LegHud {
  const passed = leg.places.filter(place => place.chainageM <= progressM).at(-1);
  const ahead = leg.places.find(place => place.chainageM > progressM);
  const finishM = finishChainage(leg) ?? leg.lengthM;
  const km = (m: number) => (Math.max(0, m) / 1000).toFixed(1);
  const road = `Highway 1 ${leg.heading}`;
  if (finished || progressM >= finishM) {
    return { eyebrow: leg.finish.detail.toUpperCase(), place: leg.finish.name, objective: `${leg.finish.name} · Slowing to a stop past the line.`, checkpoint: `FINISH · ${leg.finish.name.toUpperCase()}` };
  }
  const eyebrow = (passed?.area ?? `STAGE ${stageNumber(leg)} · ${leg.from}`).toUpperCase();
  const place = progressM < 1000 ? leg.from : passed?.name ?? road;
  const target = ahead ? `${km(ahead.chainageM - progressM)} km to ${ahead.name}` : `${km(finishM - progressM)} km to the finish at ${leg.finish.name}`;
  return {
    eyebrow, place, objective: `Follow ${road} · ${target}`,
    checkpoint: ahead ? `NEXT · ${ahead.name.toUpperCase()} ${km(ahead.chainageM - progressM)} KM` : `FINISH · ${leg.finish.name.toUpperCase()} ${km(finishM - progressM)} KM`,
  };
}

/** Result of a finished leg, kept for the following legs. `times` holds every racer's stage
 * time (null: did not finish the stage), so overall standings can be summed. */
export interface LegResult { legId: string; timeS: number; rank: number; field: number; times: Record<string, number | null> }
/**
 * What carries from one leg to the next: the field, the car and its setup, and the race
 * clock (world time continues from the moment the previous leg finished).
 */
export interface LegCarry {
  schemaVersion: 1; toLegId: string; carId: string; mode: 'campaign' | 'free-drive'; seed: number;
  season: 'spring' | 'summer' | 'autumn' | 'winter'; difficulty: 'relaxed' | 'balanced' | 'relentless';
  weather: 'clear' | 'rain' | 'fog' | 'snow';
  /** World UTC time when the previous leg finished; the next leg's clock starts here. */
  startUtcMs: number;
  results: LegResult[];
  tuning?: unknown; cosmetics?: unknown;
  /** Race money carried to the next stage (round 6); absent in older carry-overs. */
  credits?: number;
}
const SEASONS = ['spring', 'summer', 'autumn', 'winter'], DIFFICULTIES = ['relaxed', 'balanced', 'relentless'], WEATHER = ['clear', 'rain', 'fog', 'snow'];
export function validateLegCarry(value: unknown): LegCarry {
  const c = value as LegCarry;
  if (!c || typeof c !== 'object' || c.schemaVersion !== 1 || !legById(c.toLegId) || typeof c.carId !== 'string' || !c.carId ||
      !['campaign', 'free-drive'].includes(c.mode) || !Number.isSafeInteger(c.seed) || !SEASONS.includes(c.season) ||
      !DIFFICULTIES.includes(c.difficulty) || !WEATHER.includes(c.weather) || !Number.isFinite(c.startUtcMs) || !Array.isArray(c.results) ||
      (c.credits !== undefined && !(typeof c.credits === 'number' && Number.isFinite(c.credits) && c.credits >= 0 && c.credits <= 10_000_000)) ||
      c.results.some(r => !r || !legById(r.legId) || !(r.timeS > 0) || !Number.isInteger(r.rank) || r.rank < 1 || !Number.isInteger(r.field) || r.rank > r.field ||
        !r.times || typeof r.times !== 'object' || r.times.player !== r.timeS || Object.values(r.times).some(t => t !== null && !(Number.isFinite(t) && t > 0)))) {
    throw new Error('Invalid stage carry-over');
  }
  return structuredClone(c);
}
/** Total race time over the finished legs plus the current leg's time. */
export function cumulativeTimeS(results: readonly LegResult[], currentS = 0): number {
  return results.reduce((sum, r) => sum + r.timeS, 0) + currentS;
}
/**
 * Overall standings after the finished legs plus the current one: each racer's summed time,
 * racers who missed a stage after every racer with a full set, ties by id.
 */
export function overallStandings(results: readonly LegResult[], current: Record<string, number | null>): Array<{ id: string; timeS: number | null }> {
  const stages = [...results.map(r => r.times), current];
  const ids = new Set(stages.flatMap(times => Object.keys(times)));
  const rows = [...ids].map(id => {
    const times = stages.map(times => times[id]);
    return { id, timeS: times.every(t => typeof t === 'number') ? times.reduce<number>((sum, t) => sum + (t as number), 0) : null };
  });
  return rows.sort((a, b) => (a.timeS === null ? 1 : 0) - (b.timeS === null ? 1 : 0) || (a.timeS ?? 0) - (b.timeS ?? 0) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}
