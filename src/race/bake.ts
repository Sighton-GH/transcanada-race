/**
 * Bakes the race road: everything the game must know of all sections before it can open one, worked out once with
 * the game's own loader (loadRaceWorld, which stays the reference the tests compare with). Not part of the game's
 * bundle: run by scripts/race-bake.mjs and by the tests.
 */
import { joinedManifest, type PilotSection } from '../app/race-section-tiles';
import { parseNationalManifest, type NationalManifest } from '../world/national-data';
import { encodeRoadLine } from '../world/road-line';
import { RACE_ROUTE_ID, type RaceWorld } from '../world/race-world';
import { sectionJoinBend } from '../world/section-join-bend';
import { sha256 } from '../world/route';
import type { SectionCompanions, SectionCorridorData } from '../world/section-registry';
import { sceneryFor } from '../world/canyon-scenery';
import type { ScenerySpec } from '../world/scenery-spec';
import type { RaceFile, RaceIndex, RaceIndexSection, RaceRoadFile } from './race-index';

/** Every number up to here is kept as it is: the seven sections the race had before it went on beyond Banff. */
export const EXACT_LINE_M = 944_000;
export const RACE_FOLDER = '/world/race/';

export interface BakeSources {
  /** A section's planting or water file as it lies beside its package, or null while there is none. */
  beside(legId: string, kind: 'companions' | 'water'): Promise<{ url: string; bytes: Uint8Array<ArrayBuffer> } | null>;
  gzip(bytes: Uint8Array): Uint8Array<ArrayBuffer>;
}
export interface RaceBake { index: RaceIndex; road: RaceRoadFile; files: Array<{ name: string; bytes: Uint8Array<ArrayBuffer> }>; /** Uncompressed line. */ line: Uint8Array<ArrayBuffer> }

const fileOf = ({ url, sha256: digest, bytes }: RaceFile): RaceFile => ({ url, sha256: digest, bytes });
const described = async (url: string, bytes: Uint8Array<ArrayBuffer>): Promise<RaceFile> => ({ url, sha256: await sha256(bytes.slice().buffer), bytes: bytes.length });

export async function bakeRace(race: RaceWorld, sources: BakeSources): Promise<RaceBake> {
  const { route, manifest: world } = race, points = route.data.points, manifests: Readonly<NationalManifest>[] = [], sections: RaceIndexSection[] = [];
  const corridors: Record<string, SectionCorridorData> = {}, groundMaterials: Record<string, ScenerySpec['materials'][string]> = {};
  for (const [i, section] of race.sections.entries()) {
    const own = section.world.route, before = race.sections[i - 1], listed = new Uint8Array(await (await section.fetch('/world/stream-pilot/manifest.json')).arrayBuffer());
    manifests.push(parseNationalManifest(JSON.parse(new TextDecoder().decode(listed))));
    const beside: Record<'companions' | 'water', RaceFile | null> = { companions: null, water: null };
    let scenery = sceneryFor(own.id);
    for (const kind of ['companions', 'water'] as const) {
      const file = await sources.beside(section.leg.id, kind);
      if (!file) continue;
      const data = JSON.parse(new TextDecoder().decode(file.bytes)) as SectionCompanions;
      if (data.schema !== `tcr-section-${kind}/1` || data.routeId !== own.id) throw new Error(`${file.url} of ${section.leg.id} does not belong to ${own.id}`);
      if (kind === 'companions') scenery ??= data.scenery ?? undefined;
      beside[kind] = await described(file.url, file.bytes);
    }
    // The first section that names a material decides it, as the drawn world does when it loads them in road order.
    for (const [key, material] of Object.entries(scenery?.materials ?? {})) groundMaterials[key] ??= material;
    const { corridor, dividedSpans, undividedFromM } = own.data;
    if (corridor) corridors[own.id] = corridor;
    sections.push({
      routeId: own.id, length: own.length, startM: section.startM, endM: section.endM, offsetM: section.offsetM, nationalChainageOffsetM: own.data.nationalChainageOffsetMetres ?? 0, origin: own.data.origin,
      route: fileOf(section.world.manifest.route), terrain: fileOf(section.world.manifest.terrain!),
      tiles: await described('/world/stream-pilot/manifest.json', listed), ...beside,
      undivided: own.undivided, ...(dividedSpans?.length ? { dividedSpans } : {}), ...(undividedFromM === undefined ? {} : { undividedFromM }),
      ...(corridor ? { dividedTraffic: corridor.dividedTraffic, openings: (dividedSpans ?? []).map(span => own.openingOf(span)) } : {}),
      joinWidthM: before ? before.world.route.sample(before.endM - before.offsetM).width : null,
      joinBend: before ? sectionJoinBend(before.world.route, section.startM - before.offsetM, own, section.startM - section.offsetM) : null,
    });
  }
  const pilot = race.sections.map((s): PilotSection => ({ route: s.world.route, startM: s.startM, endM: s.endM, offsetM: s.offsetM, routeSha256: s.world.manifest.route.sha256, terrainSha256: s.world.manifest.terrain!.sha256, fetch: s.fetch, servedAt: s.leg.servedAt }));
  const joined = joinedManifest(pilot, manifests, route.length);
  const tileCounts = pilot.map(() => 0);
  for (const { section } of joined.tiles.values()) tileCounts[pilot.indexOf(section)]!++;

  // Where tiles and sections end, the road is at the very chainage and place the tiles say.
  const exact = points.findIndex(p => p.chainage >= EXACT_LINE_M), kept = exact < 0 || points.length - exact < 2 ? points.length - 2 : exact, exactRows = new Set<number>();
  for (const tile of joined.manifest.tiles) for (const at of [tile.startChainage, tile.endChainage]) {
    const i = route.firstPointFrom(at);
    if (points[i]?.chainage !== at) throw new Error(`Tile ${tile.id} does not start and end on a station of the road (${at} m)`);
    if (i >= kept) exactRows.add(i);
  }
  for (const s of sections) for (const at of [s.startM, s.endM]) { const i = Math.min(points.length - 1, route.firstPointFrom(at)); if (i >= kept) exactRows.add(i); }
  const line = new Uint8Array(encodeRoadLine(points, kept, [...exactRows].sort((a, b) => a - b))), packed = sources.gzip(line);
  const { points: _points, ...bare } = route.data;
  const road: RaceRoadFile = { schema: 'tcr-race-road/1', title: route.title, coverage: world.coverage, attribution: world.attribution, knownLimitations: world.knownLimitations,
    route: bare, manifest: joined.manifest, tileCounts, corridors, groundMaterials };
  const roadBytes = new TextEncoder().encode(JSON.stringify(road));
  const lineFile = await described('', packed), roadFile = await described('', roadBytes), lineName = `line-${lineFile.sha256.slice(0, 16)}.bin`, roadName = `tiles-${roadFile.sha256.slice(0, 16)}.json`;
  const index: RaceIndex = { schema: 'tcr-race-index/1', routeId: RACE_ROUTE_ID, routeHash: world.route.sha256, lengthM: route.length,
    line: { ...lineFile, url: RACE_FOLDER + lineName, contentBytes: line.length, contentSha256: await sha256(line.slice().buffer) }, road: { ...roadFile, url: RACE_FOLDER + roadName }, sections };
  return { index, road, line, files: [{ name: lineName, bytes: packed }, { name: roadName, bytes: roadBytes }] };
}

/** src/race/generated/race-index.ts. */
export function indexModule(index: RaceIndex): string {
  const { sections, ...rest } = index;
  return `// Generated by scripts/race-bake.mjs from the section packages. Do not edit; run \`npm run race:bake\`.
import type { RaceIndex } from '../race-index';

export const RACE_INDEX: RaceIndex = {
${Object.entries(rest).map(([key, value]) => `  ${key}: ${JSON.stringify(value)},`).join('\n')}
  sections: [
${sections.map(section => `    ${JSON.stringify(section)},`).join('\n')}
  ],
};
`;
}
