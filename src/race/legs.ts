/**
 * The race is one stage from Horseshoe Bay to the end of the mapped road. Its sections (legs)
 * come from tools/legs/highway-1-legs.json; scripts/race-legs.mjs validates it against each
 * leg's world package and the corridor survey and writes src/race/generated/highway-1-legs.ts.
 * Edit the JSON, never the generated module.
 *
 * Each section is one world package with its own chainage from zero (served under `servedAt`).
 * src/world/race-world.ts joins them, in road order, into one route in one shared frame
 * (`frameOrigin`). A section starts at its `joinOffsetM`, where its first point lies on the road
 * of the section before it, and ends where the next one starts: joined chainage is national
 * chainage up to Kamloops and stays within about 20 m of it to Banff (each package's own length
 * drifts a little from the national chainage of its start); beyond, the survey's figures differ by up
 * to 1.2 km. A new mapped section is a new
 * leg at the end of the list, and it simply extends the stage: its finish becomes the race
 * finish, and the finish of the section before it becomes a place checkpoint.
 */
import type { Geodetic } from '../world/geodesy';
import { indexAt } from '../world/route-sections';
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
  /** Name of the road where it is not Highway 1 (Highway 17, Autoroute 20, Route 2). */
  roadName?: string;
  /** Where the road takes another name inside the leg (leg chainage, in order): Highway 17 becomes Highway 417 before Arnprior.
   * `heading` where that road does not run the leg's way: Highway 17 leaves North Bay eastward, Highway 11 came south. */
  roadChanges?: readonly { fromM: number; name: string; heading?: RaceLeg['heading'] }[];
  /** Chainage of the start grid when this leg was raced on its own (only the first leg's grid is used now). */
  gridM: number;
  lengthM: number; nationalChainageOffsetM: number;
  /** Joined race chainage of the leg's chainage zero (scripts/race-legs.mjs). */
  joinOffsetM: number;
  places: readonly LegPlace[]; finish: LegFinish; next?: string;
}
export interface RaceLegList { checked: string; note: string; licences: readonly string[]; frameOrigin: Geodetic; legs: readonly RaceLeg[] }

export const RACE_LEGS: readonly RaceLeg[] = HIGHWAY_1_LEGS.legs;
export const FIRST_LEG_ID = RACE_LEGS[0]!.id;
/** Origin of the one local frame the joined race route, its tiles and the physics live in. */
export const RACE_FRAME_ORIGIN: Readonly<Geodetic> = Object.freeze({ ...HIGHWAY_1_LEGS.frameOrigin });

export function legById(id: string): RaceLeg | undefined { return RACE_LEGS.find(leg => leg.id === id); }
export function legForRoute(routeId: string): RaceLeg | undefined { return RACE_LEGS.find(leg => leg.routeId === routeId); }
export function nextLeg(leg: RaceLeg): RaceLeg | undefined { return leg.next ? legById(leg.next) : undefined; }

/** Where a section lies on the joined race route (joined chainage). */
export interface RaceSection { leg: RaceLeg; startM: number; endM: number; offsetM: number }

/** The race's sections in road order, from the first leg along `next`. */
export function raceSections(legs: readonly RaceLeg[] = RACE_LEGS): RaceSection[] {
  const ordered: RaceLeg[] = [];
  for (let leg: RaceLeg | undefined = legs[0]; leg; leg = leg.next ? legs.find(other => other.id === leg!.next) : undefined) {
    if (ordered.includes(leg)) throw new Error('The race legs loop back on themselves');
    ordered.push(leg);
  }
  return ordered.map((leg, i) => {
    const following = ordered[i + 1], startM = leg.joinOffsetM;
    const endM = following ? following.joinOffsetM : startM + leg.lengthM;
    if (!(endM > startM) || endM > startM + leg.lengthM + .01) throw new Error(`The ${leg.title} section does not reach the next section`);
    return { leg, startM, endM, offsetM: startM };
  });
}
export const RACE_SECTIONS: readonly RaceSection[] = raceSections();

/** The section of the joined route at a chainage (a section's end belongs to the next one). */
export function raceSectionAt(chainageM: number, sections: readonly RaceSection[] = RACE_SECTIONS): RaceSection {
  return sections[indexAt(sections, chainageM)]!;
}

/** A named checkpoint on the joined route. */
export interface RacePlace { id: string; name: string; area: string; startM: number }
/** The race finish on the joined route: the last section's line. */
export interface RaceFinish { name: string; detail: string; chainageM: number; legId: string }

/** What is worked out from a list of sections once: the HUD asks for it on every frame. */
function once<T>(make: (sections: readonly RaceSection[]) => T): (sections?: readonly RaceSection[]) => T {
  const made = new WeakMap<readonly RaceSection[], T>();
  return (sections = RACE_SECTIONS) => { let value = made.get(sections); if (value === undefined) made.set(sections, value = make(sections)); return value; };
}
/** Every named place, in road order: each section's places and the finish of every section but the last. */
export const racePlaces = once((sections): readonly RacePlace[] => {
  const places: RacePlace[] = [];
  sections.forEach((section, i) => {
    for (const place of section.leg.places) places.push({ id: place.id, name: place.name, area: place.area, startM: section.offsetM + place.chainageM });
    if (i === sections.length - 1) return;
    // Where this section's finish was: Hope's Douglas Street line is the next section's start.
    const finish = section.leg.finish, at = finish.kind === 'line' ? section.offsetM + finish.chainageM : sections[i + 1]!.startM;
    // A provincial border is the first place of the province beyond it.
    places.push({ id: slug(section.leg.to), name: finish.name, area: (/ border$/.test(finish.name) ? sections[i + 1]! : section).leg.region, startM: at });
  });
  for (let i = 1; i < places.length; i++) if (!(places[i]!.startM > places[i - 1]!.startM)) throw new Error('Race places must be in road order');
  return places;
});
function slug(name: string): string { return name.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''); }

export const raceFinish = once((sections): RaceFinish => {
  const last = sections.at(-1)!, finish = last.leg.finish;
  if (finish.kind !== 'line') throw new Error('The last race section needs a line finish');
  return { name: finish.name, detail: finish.detail, chainageM: last.offsetM + finish.chainageM, legId: last.leg.id };
});

/** The road at a joined chainage: its name and the way it runs. */
export function roadAt(chainageM: number, sections: readonly RaceSection[] = RACE_SECTIONS): { name: string; heading: RaceLeg['heading'] } {
  const { leg, offsetM } = raceSectionAt(chainageM, sections), change = leg.roadChanges?.filter(other => offsetM + other.fromM <= chainageM).at(-1);
  return { name: change?.name ?? leg.roadName ?? 'Highway 1', heading: change?.heading ?? leg.heading };
}
/** The name of the road at a joined chainage. */
export function roadNameAt(chainageM: number, sections: readonly RaceSection[] = RACE_SECTIONS): string { return roadAt(chainageM, sections).name; }

/** What the HUD shows: where the car is, what is next, and the objective. */
export interface LegHud { eyebrow: string; place: string; objective: string; checkpoint: string }
/** `nextIntervalM`: the next 10 km checkpoint, shown when it comes before the next place. */
export function raceHud(progressM: number, finished = false, sections: readonly RaceSection[] = RACE_SECTIONS, nextIntervalM?: number): LegHud {
  const places = racePlaces(sections), finish = raceFinish(sections), section = raceSectionAt(progressM, sections);
  const at = indexAt(places, progressM), reached = places[at]!.startM <= progressM;
  const passed = reached ? places[at] : undefined, ahead = reached ? places[at + 1] : places[at];
  const km = (m: number) => (Math.max(0, m) / 1000).toFixed(1);
  const { name, heading } = roadAt(progressM, sections), road = `${name} ${heading}`;
  if (finished || progressM >= finish.chainageM) {
    return { eyebrow: finish.detail.toUpperCase(), place: finish.name, objective: `${finish.name} · Slowing to a stop past the line.`, checkpoint: `FINISH · ${finish.name.toUpperCase()}` };
  }
  const first = sections[0]!.leg;
  const eyebrow = (passed?.area ?? section.leg.region).toUpperCase();
  const place = progressM < 1000 ? first.from : passed?.name ?? road;
  const target = ahead ? `${km(ahead.startM - progressM)} km to ${ahead.name}` : `${km(finish.chainageM - progressM)} km to the finish at ${finish.name}`;
  const interval = nextIntervalM !== undefined && nextIntervalM > progressM && nextIntervalM < finish.chainageM && (!ahead || nextIntervalM < ahead.startM) ? nextIntervalM : null;
  return {
    eyebrow, place, objective: `Follow ${road} · ${target}`,
    checkpoint: interval !== null ? `NEXT · KM ${Math.round(interval / 1000)} ${km(interval - progressM)} KM`
      : ahead ? `NEXT · ${ahead.name.toUpperCase()} ${km(ahead.startM - progressM)} KM` : `FINISH · ${finish.name.toUpperCase()} ${km(finish.chainageM - progressM)} KM`,
  };
}

/**
 * Maps a same-origin `/world/...` request onto a leg's folder, so the unchanged world loader
 * reads the leg package. Only `/world/` paths are rewritten.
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
