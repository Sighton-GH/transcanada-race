import type { Geodetic } from './geodesy';
import { loadWorldManifest, loadWorldRoute } from './route';
import type { WorldManifest, WorldRoute } from './route';
import { loadWorldTerrain } from './terrain';
import type { TerrainGrid } from './terrain';

export interface LoadedWorld {
  manifest: WorldManifest;
  route: WorldRoute;
  terrain: TerrainGrid;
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

export async function loadWorld(fetcher: typeof fetch = fetch): Promise<LoadedWorld> {
  const manifest = await loadWorldManifest(fetcher);
  const [route, terrain] = await Promise.all([loadWorldRoute(fetcher, manifest), loadWorldTerrain(fetcher, manifest)]);
  validateWorldBootstrap(manifest, route, terrain);
  return { manifest, route, terrain };
}
