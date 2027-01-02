import type { Geodetic } from './geodesy';
import { parseNationalManifest, type NationalManifest } from './national-data';
import { fetchVerifiedJson, loadWorldManifest, loadWorldRoute } from './route';
import type { DevelopmentWorld, WorldManifest, WorldRoute } from './route';
import { loadWorldTerrain } from './terrain';
import type { TerrainGrid } from './terrain';
import { PHASE4_OBSERVED_ATTRIBUTION, PHASE4_OBSERVED_ROUTE } from './generated/phase4-observed-cover';

export interface LoadedWorld {
  manifest: WorldManifest;
  route: WorldRoute;
  terrain: TerrainGrid;
  chapterIndex?: Readonly<NationalManifest>;
}

function sameOrigin(a: Geodetic, b: Geodetic): boolean {
  return a.lat === b.lat && a.lon === b.lon && a.height === b.height;
}

function validateWorldBootstrap(manifest: WorldManifest, route: WorldRoute, terrain: TerrainGrid): void {
  const routeOrigin = route.data.origin, terrainOrigin = terrain.data.origin;
  const numbers = [
    manifest.totalLength,
    manifest.route.bytes,
    manifest.route.startChainage,
    manifest.route.endChainage,
    manifest.terrain!.bytes,
    route.length,
    routeOrigin.lat,
    routeOrigin.lon,
    routeOrigin.height,
    terrainOrigin.lat,
    terrainOrigin.lon,
    terrainOrigin.height,
    terrain.waterLevelLocal,
    terrain.data.nativeResolutionMetres,
    ...terrain.data.renderGridSpacingMetres,
  ];
  if (!numbers.every(Number.isFinite)) throw new Error('Non-finite world bootstrap value');
  if (route.id !== manifest.route.id) throw new Error('World route identity mismatch');
  if (!sameOrigin(routeOrigin, terrainOrigin)) throw new Error('World route/terrain frame mismatch');
  if (Math.abs(route.length - manifest.totalLength) > 0.01 || route.fullRouteComplete !== manifest.fullRouteComplete) throw new Error('World manifest coverage mismatch');
}

/** A package's manifest and route, without its bootstrap terrain. */
export interface WorldShell { manifest: WorldManifest; route: WorldRoute }

/**
 * Reads a package's manifest and route only. The joined race route needs every section's road to build the joined
 * route, but a section's bootstrap terrain is only used to grade that section's own tiles, so the sections beyond the
 * first fetch it when their first tile is installed (src/world/race-world.ts).
 */
export async function loadWorldShell(fetcher: typeof fetch = fetch, development?: DevelopmentWorld): Promise<WorldShell> {
  const manifest = withObservedAttribution(await loadWorldManifest(fetcher, development));
  const route = await loadWorldRoute(fetcher, manifest, development);
  if (route.id !== manifest.route.id) throw new Error('World route identity mismatch');
  if (!Number.isFinite(manifest.totalLength) || !Number.isFinite(route.length)) throw new Error('Non-finite world bootstrap value');
  if (Math.abs(route.length - manifest.totalLength) > 0.01 || route.fullRouteComplete !== manifest.fullRouteComplete) throw new Error('World manifest coverage mismatch');
  return { manifest, route };
}

/** Keep the same route/terrain integrity checks for an independently loaded shell. */
export async function loadShellTerrain(shell: WorldShell, fetcher: typeof fetch = fetch, development?: DevelopmentWorld): Promise<TerrainGrid> {
  const terrain = await loadWorldTerrain(fetcher, shell.manifest, development);
  validateWorldBootstrap(shell.manifest, shell.route, terrain);
  return terrain;
}

function withObservedAttribution(source: WorldManifest): WorldManifest {
  return source.route.id === PHASE4_OBSERVED_ROUTE ? {...source, attribution: [...source.attribution, PHASE4_OBSERVED_ATTRIBUTION]} : source;
}

export async function loadWorld(fetcher: typeof fetch = fetch, development?: DevelopmentWorld): Promise<LoadedWorld> {
  const manifest = withObservedAttribution(await loadWorldManifest(fetcher, development));
  const [route, terrain] = await Promise.all([loadWorldRoute(fetcher, manifest, development), loadWorldTerrain(fetcher, manifest, development)]);
  validateWorldBootstrap(manifest, route, terrain);
  if (!manifest.chapterIndex) return { manifest, route, terrain };

  // The index references the two bootstrap digests. Only the outer manifest
  // references the index digest, so no package must contain its own hash.
  const index = parseNationalManifest(await fetchVerifiedJson(manifest.chapterIndex, async input => {
    const response = await fetcher(input, { mode: 'same-origin', redirect: 'error' });
    if (response.redirected) throw new Error('Redirected Hope streaming index');
    return response;
  }));
  if (!index.chapter || index.chapter.routeSha256 !== manifest.route.sha256 ||
      index.chapter.terrainSha256 !== manifest.terrain!.sha256) {
    throw new Error('Hope index does not match the loaded route and terrain');
  }
  return { manifest, route, terrain, chapterIndex: index };
}
