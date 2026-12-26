/**
 * The start of the normal game: the whole race road as one route, with one section of it loaded. Everything about
 * the other sections comes from the baked index and line until the drive gets there (src/app/race-section-store.ts).
 * It is the same route that loadRaceWorld (src/world/race-world.ts) joins from every package, which the tests check.
 */
import { RaceSectionStore } from '../app/race-section-store';
import { readBoundedBytes } from '../world/bounded-bytes';
import { rigidFrame } from '../world/drive-frame';
import type { Geodetic } from '../world/geodesy';
import type { LoadedWorld } from '../world/load-world';
import { terrainInFrame } from '../world/race-world';
import { decodeRoadLine, type RoadLine } from '../world/road-line';
import { WorldRoute, sha256, type WorldManifest, type WorldRouteSection } from '../world/route';
import { SectionProfile } from '../world/section-profile';
import { RACE_INDEX } from './generated/race-index';
import { RACE_SECTIONS, type RaceSection } from './legs';
import { openRaceRoad, type OpenRoad } from './open-race-road';
import type { RaceIndex } from './race-index';

export interface OpenRaceWorld extends LoadedWorld {
  /** Every section with its leg; the packages themselves are in `store`. */
  sections: readonly RaceSection[];
  road: OpenRoad;
  store: RaceSectionStore;
  /** What a save of the earlier Horseshoe Bay to Hope drive names. */
  hope: { id: string; routeHash: string; origin: Geodetic };
}

/** Downloads and checks the baked line. */
export async function loadRoadLine(fetcher: typeof fetch, { line }: RaceIndex): Promise<RoadLine> {
  const response = await fetcher(line.url);
  if (!response.ok || !response.body) throw new Error(`World data unavailable (${response.status}): ${line.url}`);
  const packed = await readBoundedBytes(response.body, line.bytes);
  if (await sha256(packed.buffer) !== line.sha256) throw new Error(`World package checksum mismatch: ${line.url}`);
  return decodeRoadLine(await readBoundedBytes(new Blob([packed]).stream().pipeThrough(new DecompressionStream('gzip')), line.contentBytes));
}

/** The joined route over a baked line, with each section's carriageway rules from the index. */
export function bakedRoute(road: OpenRoad, line: RoadLine): WorldRoute {
  const sections: WorldRouteSection[] = road.index.sections.map(s => ({ startM: s.startM, endM: s.endM, offsetM: s.offsetM, level: { origin: s.origin, joinBend: s.joinBend }, ...(s.openings ? { corridor: true } : {}), route: new SectionProfile({
    id: s.routeId, length: s.length, undivided: s.undivided, dividedSpans: s.dividedSpans, undividedFromM: s.undividedFromM, corridor: s.dividedTraffic === undefined ? undefined : { dividedTraffic: s.dividedTraffic },
    structureAt: chainage => route.sample(s.offsetM + chainage).structure,
    openingOf: span => s.openings![s.dividedSpans!.findIndex(([from]) => from === span[0])]!,
  }) }));
  const route: WorldRoute = new WorldRoute({ ...road.file.route, points: [] }, undefined, sections, line);
  if (route.length !== road.index.lengthM) throw new Error('The race line does not match the race index');
  return route;
}

export async function openRaceWorld(fetcher: typeof fetch = (input, init) => fetch(input, init), index: RaceIndex = RACE_INDEX): Promise<OpenRaceWorld> {
  const opened = openRaceRoad(fetcher, index), lined = loadRoadLine(fetcher, index);
  lined.catch(() => undefined);
  const road = await opened, store = new RaceSectionStore(road, fetcher), launch = store.ensure(0);
  launch.catch(() => undefined);
  const route = bakedRoute(road, await lined), { section, terrain } = await launch, { file } = road;
  const manifest: WorldManifest = {
    schemaVersion: 1, id: index.routeId, title: file.title, fullRouteComplete: false, totalLength: route.length, coverage: file.coverage,
    route: { id: index.routeId, url: '/world/route-manifest.json', sha256: index.routeHash, bytes: 1, startChainage: 0, endChainage: route.length },
    terrain: { ...index.sections[0]!.terrain },
    attribution: [...file.attribution], knownLimitations: [...file.knownLimitations],
  };
  // The launch area is at the western end, where the frame is rigid.
  return { manifest, route, terrain: terrainInFrame(terrain, rigidFrame(route.frame)), sections: RACE_SECTIONS, road, store,
    hope: { id: section.route.id, routeHash: section.routeSha256, origin: section.route.data.origin } };
}
