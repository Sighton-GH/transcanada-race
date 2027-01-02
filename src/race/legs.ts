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
 * chainage up to Kamloops and stays within about 20 m of it beyond (each package's own length
 * drifts a little from the national chainage of its start). A new mapped section is a new
 * leg at the end of the list, and it simply extends the stage: its finish becomes the race
 * finish, and the finish of the section before it becomes a place checkpoint.
 */
import type { Geodetic } from '../world/geodesy';
import { ACTIVE_LEGS as HIGHWAY_1_LEGS } from './generated/active-route';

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
  for (let i = sections.length - 1; i > 0; i--) if (chainageM >= sections[i]!.startM) return sections[i]!;
  return sections[0]!;
}

/** A named checkpoint on the joined route. */
export interface RacePlace { id: string; name: string; area: string; startM: number }
/** The race finish on the joined route: the last section's line. */
export interface RaceFinish { name: string; detail: string; chainageM: number; legId: string }

/** Every named place, in road order: each section's places and the finish of every section but the last. */
export function racePlaces(sections: readonly RaceSection[] = RACE_SECTIONS): RacePlace[] {
  const places: RacePlace[] = [];
  // A town where one section ends and the next begins is named twice: as the section's finish and as the next
  // section's place a couple of kilometres further on. The second keeps its own id, so no two checkpoints share one.
  const taken = new Set<string>(), id = (base: string, legId: string) => { let out = base, n = 1; while (taken.has(out)) out = `${base}-${legId}${n++ > 1 ? `-${n}` : ''}`; taken.add(out); return out; };
  sections.forEach((section, i) => {
    for (const place of section.leg.places) places.push({ id: id(place.id, section.leg.id), name: place.name, area: place.area, startM: section.offsetM + place.chainageM });
    if (i === sections.length - 1) return;
    // Where this section's finish was: Hope's Douglas Street line is the next section's start.
    const finish = section.leg.finish, at = finish.kind === 'line' ? section.offsetM + finish.chainageM : sections[i + 1]!.startM;
    places.push({ id: id(slug(section.leg.to), section.leg.id), name: finish.name, area: section.leg.region, startM: at });
  });
  for (let i = 1; i < places.length; i++) if (!(places[i]!.startM > places[i - 1]!.startM)) throw new Error('Race places must be in road order');
  return places;
}
function slug(name: string): string { return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''); }

export function raceFinish(sections: readonly RaceSection[] = RACE_SECTIONS): RaceFinish {
  const last = sections.at(-1)!, finish = last.leg.finish;
  if (finish.kind !== 'line') throw new Error('The last race section needs a line finish');
  return { name: finish.name, detail: finish.detail, chainageM: last.offsetM + finish.chainageM, legId: last.leg.id };
}

/** The named place nearest to a chainage, the start and the finish among them. */
export function nearestPlace(chainageM: number, sections: readonly RaceSection[] = RACE_SECTIONS): { name: string; atM: number } {
  const finish = raceFinish(sections), all = [{ name: sections[0]!.leg.from, atM: 0 }, ...racePlaces(sections).map(place => ({ name: place.name, atM: place.startM })), { name: finish.name, atM: finish.chainageM }];
  return all.reduce((best, place) => Math.abs(place.atM - chainageM) < Math.abs(best.atM - chainageM) ? place : best);
}

/** What the HUD shows: where the car is, what is next, and the objective. */
export interface LegHud {
  eyebrow: string; place: string; objective: string; checkpoint: string;
  /** The same in short, for the overlay: how far to the next town, and what comes next on the way. */
  target?: string; next?: { name: string; km: string };
}
/** `nextIntervalM`: the next 10 km checkpoint, shown when it comes before the next place. */
export function raceHud(progressM: number, finished = false, sections: readonly RaceSection[] = RACE_SECTIONS, nextIntervalM?: number): LegHud {
  const places = racePlaces(sections), finish = raceFinish(sections), section = raceSectionAt(progressM, sections);
  const passed = places.filter(place => place.startM <= progressM).at(-1);
  const ahead = places.find(place => place.startM > progressM);
  const km = (m: number) => (Math.max(0, m) / 1000).toFixed(1);
  const road = `Highway 1 ${section.leg.heading}`;
  if (finished || progressM >= finish.chainageM) {
    return { eyebrow: finish.detail.toUpperCase(), place: finish.name, objective: `${finish.name} · Slowing to a stop past the line.`, checkpoint: `FINISH · ${finish.name.toUpperCase()}` };
  }
  const first = sections[0]!.leg;
  const eyebrow = (passed?.area ?? section.leg.region).toUpperCase();
  // The town the car is nearest, not the last one it passed: the place card and the position message must agree.
  const place = progressM < 1000 ? first.from : nearestPlace(progressM, sections).name;
  const distanceM = ahead ? ahead.startM - progressM : finish.chainageM - progressM;
  const target = ahead ? `${km(distanceM)} km to ${ahead.name}` : `${km(distanceM)} km to the finish at ${finish.name}`;
  // Inside the last 50 m the distance rounds to "0.0 km" and the line would only repeat the place the card already names.
  const atHand = Number(km(distanceM)) === 0;
  const interval = nextIntervalM !== undefined && nextIntervalM > progressM && nextIntervalM < finish.chainageM && (!ahead || nextIntervalM < ahead.startM) ? nextIntervalM : null;
  return {
    eyebrow, place, objective: atHand ? `Follow ${road}` : `Follow ${road} · ${target}`, target: atHand ? undefined : target,
    next: interval !== null ? { name: 'Checkpoint', km: km(interval - progressM) } : ahead ? { name: ahead.name, km: km(ahead.startM - progressM) } : { name: 'Finish', km: km(finish.chainageM - progressM) },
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
