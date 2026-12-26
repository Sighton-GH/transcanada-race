/**
 * Opens the race road from what the bake made (race-index.ts), without any section: every tile with its place, and
 * the corridor data that is asked for all along the road. The page and the tile worker both start with this.
 */
import { parseNationalManifest, type NationalManifest, type NationalTileDescriptor } from '../world/national-data';
import { fetchVerifiedJson } from '../world/route';
import { registerJoinedRoute } from '../world/route-sections';
import { registerGroundMaterials, registerSection } from '../world/section-registry';
import { RACE_INDEX } from './generated/race-index';
import { RACE_SECTIONS } from './legs';
import type { RaceIndex, RaceRoadFile } from './race-index';

export interface OpenRoad {
  readonly index: RaceIndex;
  readonly file: RaceRoadFile;
  readonly manifest: Readonly<NationalManifest>;
  /** Every tile by id, with the index of its section. */
  readonly tiles: ReadonlyMap<string, { readonly index: number; readonly tile: Readonly<NationalTileDescriptor> }>;
}

export async function openRaceRoad(fetcher: typeof fetch = (input, init) => fetch(input, init), index: RaceIndex = RACE_INDEX): Promise<OpenRoad> {
  if (index.sections.length !== RACE_SECTIONS.length || index.sections.some((s, i) => { const own = RACE_SECTIONS[i]!; return s.routeId !== own.leg.routeId || s.startM !== own.startM || s.endM !== own.endM || s.offsetM !== own.offsetM; })) {
    throw new Error('The race index does not match the race sections; run npm run race:bake');
  }
  const file = await fetchVerifiedJson<RaceRoadFile>(index.road, fetcher);
  if (file.schema !== 'tcr-race-road/1' || file.tileCounts.length !== index.sections.length) throw new Error('Unknown race road file');
  const manifest = parseNationalManifest(file.manifest), tiles = new Map<string, { index: number; tile: Readonly<NationalTileDescriptor> }>();
  let next = 0;
  file.tileCounts.forEach((count, section) => { for (const end = next + count; next < end; next++) { const tile = manifest.tiles[next]!; tiles.set(tile.id, { index: section, tile }); } });
  if (next !== manifest.tiles.length) throw new Error('The race road file does not say where its tiles belong');
  for (const [routeId, corridor] of Object.entries(file.corridors)) registerSection(routeId, { corridor });
  registerGroundMaterials(file.groundMaterials);
  registerJoinedRoute(index.routeId, index.sections.map(({ routeId, startM, endM, offsetM }) => ({ routeId, startM, endM, offsetM })));
  return { index, file, manifest, tiles };
}
