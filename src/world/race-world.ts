import {joinedId} from './generated/region-ends';
/**
 * The race road as one route: every section's world package (src/race/legs.ts), joined in road
 * order into a single WorldRoute in one shared local frame (RACE_FRAME_ORIGIN), so the drive
 * from Horseshoe Bay runs on without stopping where one package ends and the next begins.
 *
 * - Chainage of the joined route is a section's own chainage plus its join offset (where it
 *   starts on the road of the section before it): national chainage to Kamloops, within about
 *   20 m of it beyond. The Horseshoe Bay to Hope package keeps its chainage, so its saves keep theirs.
 * - Sections meet within a few metres; the first JOIN_BLEND_M of each is bent onto the end of
 *   the one before it (its line here, its tiles in src/app/race-section-tiles.ts).
 * - Each section keeps its own WorldRoute (route.sections), in its own package frame.
 *   Everything that belongs to one package (corridor grading, medians, interchanges, trees,
 *   scenery) is built from its section, with the section's own chainage and frame, exactly
 *   as when the package was raced alone, and then moved rigidly into the shared frame.
 * - Tiles keep their geodetic mesh origins, so every package's tiles stream into the shared
 *   frame unchanged (src/app/world-streaming-pilot.ts, installRaceSections).
 * - The bootstrap terrain is the first package's (it covers the launch area only), moved
 *   rigidly into the shared frame.
 */
import type { RaceSection } from '../race/legs';
import { RACE_FRAME_ORIGIN, RACE_SECTIONS, legWorldFetch } from '../race/legs';
import { LocalFrame, type Geodetic, type Quaternion, type Vec3 } from './geodesy';
import { loadShellTerrain, loadWorld, loadWorldShell, type LoadedWorld, type WorldShell } from './load-world';
import { WorldRoute, type RouteCoordinate, type RoutePackage, type WorldManifest, type WorldRouteSection } from './route';
import { JOIN_BLEND_M, joinOffset, registerJoinedRoute, type JoinBend } from './route-sections';
import { stallLimited, withRetries } from './steady-fetch';
import { TerrainGrid } from './terrain';

/** Id of the joined race route (and of its saves and replays). */
export const RACE_ROUTE_ID = joinedId;

/** A section's package: its terrain is there from the start for the first section, and fetched on demand for the rest. */
export type SectionWorld = Omit<LoadedWorld, 'terrain'> & { terrain?: TerrainGrid };

export interface RaceWorldSection extends RaceSection {
  /** The section's own package (its route stays in the package's own frame). */
  world: SectionWorld;
  /** Reads `/world/...` from the section's folder. */
  fetch: typeof fetch;
  /**
   * The section's bootstrap terrain, fetched the first time it is asked for and kept on `world.terrain` from then on.
   * Only the first section's comes with its package: the joined route needs every section's road before the menu, but
   * a section's terrain only grades that section's own tiles (about 1.3 MB less to wait for at the start).
   */
  terrainReady: () => Promise<TerrainGrid>;
}
export interface RaceWorld extends LoadedWorld {
  sections: readonly RaceWorldSection[];
  /**
   * Identity of the joined road, one per number of sections: `routeHashes[n - 1]` names the
   * route made of the first n sections. The last one is this route's (manifest.route.sha256).
   * A save made before a section was added names a shorter prefix and still loads.
   */
  routeHashes: readonly string[];
}

/** A fully populated terrain snapshot for offline compilers, audits and test fixtures. */
export interface RaceWorldWithTerrains extends RaceWorld {
  sections: readonly (RaceWorldSection & { world: LoadedWorld })[];
}

/** Fetches every section's terrain at once: what a caller needs before it grades tiles itself (the tests' installers). */
export async function allSectionTerrains(race: RaceWorld): Promise<void> { await Promise.all(race.sections.map(section => section.terrainReady())); }

/** The joined race world with every section's terrain fetched: what a caller needs before it grades tiles itself. */
export async function loadRaceWorldWithTerrains(fetcher?: typeof fetch, sections?: readonly RaceSection[], origin?: Geodetic): Promise<RaceWorldWithTerrains> {
  const race = await loadRaceWorld(fetcher, sections, origin);
  await allSectionTerrains(race);
  return race as RaceWorldWithTerrains;
}

/** Sea level of the first package's water plane, moved into the shared frame. */
export interface WaterPlane { centre: Vec3; rotation: Quaternion }
/** The bootstrap terrain grid with the pose of its water plane (the shared frame's origin is far away). */
export class RaceTerrainGrid extends TerrainGrid { waterPlane?: WaterPlane }

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
}
/** Route identity of the first `count` sections: package route and terrain digests, in order, with their offsets. */
export async function joinedRouteHash(sections: ReadonlyArray<Pick<RaceSection, 'startM' | 'endM' | 'offsetM'> & { routeId: string; routeSha256: string }>, origin: Geodetic): Promise<string> {
  return sha256Hex(JSON.stringify({ id: RACE_ROUTE_ID, origin: [origin.lat, origin.lon, origin.height],
    sections: sections.map(s => [s.routeId, s.routeSha256, s.offsetM, s.startM, s.endM]) }));
}

/**
 * Where the section before ends (at its `beforeM`), less where this one starts (at `atM`), in
 * this section's own frame: the offset its first JOIN_BLEND_M are bent by. Only the sideways and
 * vertical parts: a step along the road is taken up by the join offset of the chainage, and
 * bending it in would stretch or squeeze the road's length.
 */
export function sectionJoinDelta(before: WorldRoute, beforeM: number, route: WorldRoute, atM: number): Vec3 {
  const end = before.frame.transformTo(route.frame).point(before.sample(Math.min(before.length, beforeM))), start = route.sample(atM);
  const d = { x: end.x - start.x, y: end.y - start.y, z: end.z - start.z }, tx = Math.sin(start.heading), tz = Math.cos(start.heading), along = d.x * tx + d.z * tz;
  return { x: d.x - along * tx, y: d.y, z: d.z - along * tz };
}

/** The whole bend of a section's start onto the section before it: the offset above, the turn
 * between the two bearings and the difference of the two grades (src/world/route-sections.ts). */
export function sectionJoinBend(before: WorldRoute, beforeM: number, route: WorldRoute, atM: number): JoinBend {
  const start = route.sample(atM), end = before.sample(Math.min(before.length, beforeM) - 1e-6);
  const d = before.frame.transformTo(route.frame).direction({ x: Math.sin(end.heading), y: end.grade, z: Math.cos(end.heading) }), turn = Math.atan2(d.x, d.z) - start.heading;
  return { delta: sectionJoinDelta(before, beforeM, route, atM), start: { x: start.x, z: start.z }, turnRad: Math.atan2(Math.sin(turn), Math.cos(turn)), grade: d.y / Math.hypot(d.x, d.z) - start.grade };
}

/** Joins section routes (each in its own frame) into one route package in the frame at `origin`. */
export function joinRoutePackages(sections: ReadonlyArray<{ route: WorldRoute } & Pick<RaceSection, 'startM' | 'endM' | 'offsetM'>>, origin: Geodetic, title: string): RoutePackage {
  const points: RouteCoordinate[] = [], dividedSpans: Array<[number, number]> = [], sourceIds = new Set<string>(), status = new Set<string>();
  const addSpan = (from: number, to: number) => {
    const last = dividedSpans.at(-1);
    if (last && from - last[1] < 1e-6) last[1] = Math.max(last[1], to); else dividedSpans.push([from, to]);
  };
  sections.forEach((section, i) => {
    const data = section.route.data, last = i === sections.length - 1;
    const fromLocal = section.startM - section.offsetM, toLocal = section.endM - section.offsetM;
    // The start of a section bends onto the end of the one before it, as its tiles do (route-sections.ts).
    const before = sections[i - 1], frame = section.route.frame;
    const bend = before ? sectionJoinBend(before.route, section.startM - before.offsetM, section.route, fromLocal) : null;
    for (const point of data.points) {
      if (point.chainage < fromLocal - 1e-9 || (!last && point.chainage >= toLocal - .01)) continue;
      let moved: Partial<RouteCoordinate> = {};
      if (bend && point.chainage - fromLocal < JOIN_BLEND_M) {
        const at = frame.toLocal(point), d = joinOffset(bend, at, point.chainage - fromLocal), g = frame.toGlobal({ x: at.x + d.x, y: at.y + d.y, z: at.z + d.z });
        moved = { lat: g.lat, lon: g.lon, height: g.height };
      }
      points.push({ ...point, ...moved, chainage: section.offsetM + point.chainage });
    }
    for (const id of data.sourceIds) sourceIds.add(id);
    status.add(data.elevationStatus);
    if (data.undivided !== true) addSpan(section.startM, section.endM);
    else for (const [from, to] of data.dividedSpans ?? []) {
      const a = Math.max(section.startM, section.offsetM + from), b = Math.min(section.endM, section.offsetM + to);
      if (b > a) addSpan(a, b);
    }
  });
  const end = points.at(-1)!.chainage;
  for (const span of dividedSpans) span[1] = Math.min(span[1], end);
  const first = sections[0]!.route.data;
  return {
    schemaVersion: 1, id: RACE_ROUTE_ID, title, fullRouteComplete: false,
    elevationStatus: [...status].join(' '), sourceIds: [...sourceIds], origin: { ...origin }, points,
    meshVertexJoinsFromM: 0, meshStationSpacingM: 12, ...(sections.some(s => s.route.data.eased) ? { eased: true } : {}),
    ...(first.startApproach ? { startApproach: structuredClone(first.startApproach) } : {}),
    productionReady: false, collisionReady: false, roadSurfaceVerified: false,
    undivided: true, dividedSpans: dividedSpans.filter(([a, b]) => b > a),
    sectionJoins: sections.slice(1).map(section => section.startM),
  };
}

/** Moves a terrain grid rigidly from its own frame into another one, keeping its water plane's pose. */
export function terrainInFrame(terrain: TerrainGrid, frame: LocalFrame): RaceTerrainGrid {
  const own = new LocalFrame(terrain.data.origin), transform = own.transformTo(frame), positions: number[] = new Array(terrain.positions.length);
  for (let i = 0; i < positions.length; i += 3) {
    const p = transform.point({ x: terrain.positions[i]!, y: terrain.positions[i + 1]!, z: terrain.positions[i + 2]! });
    positions[i] = p.x; positions[i + 1] = p.y; positions[i + 2] = p.z;
  }
  const level = terrain.waterLevelLocal, centre = transform.point({ x: 0, y: level, z: 0 });
  // Source corridor heights are keyed by the package frame's exact vertex coordinates; the
  // moved grid keeps its own (coarser) heights instead.
  const { corridorGround: _corridorGround, ...data } = terrain.data;
  const grid = new RaceTerrainGrid({ ...data, origin: { ...frame.origin }, positions, waterLevelLocal: centre.y });
  grid.waterPlane = { centre, rotation: { ...transform.quaternion } };
  return grid;
}

/**
 * Loads every section's package (each checked against its own manifests as before) and joins
 * them. `fetcher` reads same-origin `/world/...`; a section beyond the first is under its
 * `servedAt` folder.
 */
/** Length over which a section's road takes up the width of the section before it: a lane is added over
 * about this length at highway speed (a 3.6 m lane at a 1:40 taper is 144 m). */
export const JOIN_WIDTH_TAPER_M = 160;
/** The packages were compiled one by one, so their widths step at the joins (9 m to 16.2 m at Cache
 * Creek) and the divided road to Hope stops at a two-way one. Tapers both, in the sections' own routes. */
export function matchJoinWidths(sections: ReadonlyArray<{ route: WorldRoute } & Pick<RaceSection, 'startM' | 'endM' | 'offsetM'>>): void {
  for (let i = 1; i < sections.length; i++) {
    const before = sections[i - 1]!, after = sections[i]!, endM = before.endM - before.offsetM, startM = after.startM - after.offsetM;
    const width = before.route.sample(endM).width;
    after.route.widen(0, (chainage, own) => { const t = (chainage - startM) / JOIN_WIDTH_TAPER_M; return t >= 1 ? undefined : width + (own - width) * (t <= 0 ? 0 : t * t * (3 - 2 * t)); });
    if (before.route.dividedShare(endM) === 1 && after.route.dividedShare(startM) === 0) before.route.data.undividedFromM = endM;
  }
}

/** Loads the route shells and first terrain once, leaving later terrain available on demand. The geometry
 * worker uses the same checked, retryable section loader without assembling a second joined route. */
export async function loadRaceSections(fetcher: typeof fetch = (input, init) => fetch(input, init), sections: readonly RaceSection[] = RACE_SECTIONS): Promise<RaceWorldSection[]> {
  const worlds = await Promise.all(sections.map((section, i) => {
    const sectionFetch = legWorldFetch(section.leg, fetcher);
    // The first section's package contains the joined route's bootstrap terrain.
    const load: () => Promise<LoadedWorld | WorldShell> = i === 0 ? () => loadWorld(stallLimited(sectionFetch), 'hope-preview') : () => loadWorldShell(stallLimited(sectionFetch), 'hope-preview');
    return withRetries(load).then(world => ({ world, fetch: sectionFetch }));
  }));
  const loaded: RaceWorldSection[] = sections.map((section, i) => {
    const { world: packageWorld, fetch: sectionFetch } = worlds[i]!;
    const world = packageWorld as SectionWorld;
    let terrain: Promise<TerrainGrid> | undefined;
    // The first section's terrain came with its package; the rest fetch theirs once, on the first ask.
    const terrainReady = () => (terrain ??= world.terrain ? Promise.resolve(world.terrain) : withRetries(() => loadShellTerrain(world, stallLimited(sectionFetch), 'hope-preview')).then(grid => {
      world.terrain = grid;
      return grid;
    }).catch(error => {
      // A later player retry must be able to fetch again after all network attempts failed.
      terrain = undefined;
      throw error;
    }));
    if (world.manifest.chapterIndex || world.chapterIndex) throw new Error(`The ${section.leg.title} section cannot be a release chapter of the race route`);
    if (world.route.id !== section.leg.routeId) throw new Error(`The ${section.leg.title} section loaded ${world.route.id}, not ${section.leg.routeId}`);
    if (Math.abs((world.route.data.nationalChainageOffsetMetres ?? 0) - section.leg.nationalChainageOffsetM) > 1e-6) throw new Error(`The ${section.leg.title} section is not at its national chainage`);
    if (world.route.length < section.endM - section.offsetM - .01) throw new Error(`The ${section.leg.title} section ends before the next one starts`);
    return { ...section, world, fetch: sectionFetch, terrainReady };
  });
  matchJoinWidths(loaded.map(s => ({ route: s.world.route, startM: s.startM, endM: s.endM, offsetM: s.offsetM })));
  return loaded;
}

/** Loads the race sections and assembles the joined route in its shared frame. */
export async function loadRaceWorld(fetcher: typeof fetch = (input, init) => fetch(input, init), sections: readonly RaceSection[] = RACE_SECTIONS, origin: Geodetic = RACE_FRAME_ORIGIN): Promise<RaceWorld> {
  const loaded = await loadRaceSections(fetcher, sections), frame = new LocalFrame(origin);
  const first = loaded[0]!.world;
  // The first section's package carries the bootstrap terrain (loadRaceWorld above).
  const terrain = terrainInFrame(first.terrain!, frame);
  const routeSections: WorldRouteSection[] = loaded.map(s => ({ route: s.world.route, startM: s.startM, endM: s.endM, offsetM: s.offsetM }));
  const last = sections.at(-1)!.leg, title = `${sections[0]!.leg.from} to ${last.to} · race route`;
  const route = new WorldRoute(joinRoutePackages(routeSections, origin, title), undefined, routeSections);
  registerJoinedRoute(route.id, loaded.map(s => ({ routeId: s.leg.routeId, startM: s.startM, endM: s.endM, offsetM: s.offsetM })));
  const identities = loaded.map(s => ({ routeId: s.leg.routeId, routeSha256: s.world.manifest.route.sha256, startM: s.startM, endM: s.endM, offsetM: s.offsetM }));
  const routeHashes = await Promise.all(identities.map((_, n) => joinedRouteHash(identities.slice(0, n + 1), origin)));
  const manifest: WorldManifest = {
    schemaVersion: 1, id: RACE_ROUTE_ID, title, fullRouteComplete: false, totalLength: route.length,
    coverage: `${title} (${loaded.map(s => s.world.manifest.coverage).join('; ')})`,
    route: { id: RACE_ROUTE_ID, url: '/world/route-manifest.json', sha256: routeHashes.at(-1)!, bytes: 1, startChainage: 0, endChainage: route.length },
    terrain: first.manifest.terrain!,
    attribution: [...new Set(loaded.flatMap(s => s.world.manifest.attribution))],
    knownLimitations: [...new Set(loaded.flatMap(s => s.world.manifest.knownLimitations))],
  };
  return { manifest, route, terrain, sections: loaded, routeHashes };
}
