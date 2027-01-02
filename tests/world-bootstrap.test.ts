import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { loadShellTerrain, loadWorld, loadWorldShell } from '../src/world/load-world';
import { sha256 } from '../src/world/route';
import type { WorldManifest } from '../src/world/route';
import type { TerrainPackage } from '../src/world/terrain';

interface ProductionWorldBytes {
  manifestBytes: ArrayBuffer;
  routeBytes: ArrayBuffer;
  terrainBytes: ArrayBuffer;
  manifest: WorldManifest;
}

function copyBytes(data: Uint8Array): ArrayBuffer {
  const copy = new ArrayBuffer(data.byteLength);
  new Uint8Array(copy).set(data);
  return copy;
}
function fileBytes(path: string): ArrayBuffer { return copyBytes(readFileSync(path)); }
function textBytes(text: string): ArrayBuffer { return copyBytes(new TextEncoder().encode(text)); }
function jsonBytes(value: unknown): ArrayBuffer { return textBytes(JSON.stringify(value)); }
function text(data: ArrayBuffer): string { return new TextDecoder().decode(data); }

function productionWorldBytes(): ProductionWorldBytes {
  const manifestBytes = fileBytes('public/world/route-manifest.json');
  const manifest = JSON.parse(text(manifestBytes)) as WorldManifest;
  return {
    manifestBytes,
    manifest,
    routeBytes: fileBytes(`public${manifest.route.url}`),
    terrainBytes: fileBytes(`public${manifest.terrain!.url}`),
  };
}

function serveWorld(files: ProductionWorldBytes): { fetcher: typeof fetch; requests: string[] } {
  const bodies = new Map<string, ArrayBuffer>([
    ['/world/route-manifest.json', files.manifestBytes],
    [files.manifest.route.url, files.routeBytes],
    [files.manifest.terrain!.url, files.terrainBytes],
  ]);
  const requests: string[] = [];
  const fetcher = (async (input: RequestInfo | URL) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (!url.startsWith('/world/')) throw new Error(`Unexpected non-same-origin request: ${url}`);
    requests.push(url);
    const body = bodies.get(url);
    return body ? new Response(body.slice(0)) : new Response('missing', { status: 404 });
  }) as typeof fetch;
  return { fetcher, requests };
}

describe('G02.05/G03.02/G18.05 production world bootstrap', () => {
  it('loads the real route and terrain through exactly one manifest snapshot', async () => {
    const files = productionWorldBytes();
    const server = serveWorld(files);
    const world = await loadWorld(server.fetcher);
    expect(server.requests).toHaveLength(3);
    expect(server.requests[0]).toBe('/world/route-manifest.json');
    expect(server.requests.filter(url => url === '/world/route-manifest.json')).toHaveLength(1);
    expect(server.requests.filter(url => url === files.manifest.route.url)).toHaveLength(1);
    expect(server.requests.filter(url => url === files.manifest.terrain!.url)).toHaveLength(1);
    expect(world.manifest).toEqual(files.manifest);
    expect(world.route.id).toBe(files.manifest.route.id);
    expect(world.route.length).toBeCloseTo(7913.866240722993, 9);
    expect(world.route.fullRouteComplete).toBe(false);
    expect(world.terrain.columns).toBe(256);
    expect(world.terrain.rows).toBe(256);
    expect(world.terrain.positions.slice(0, 3)).toEqual([-8623.8059, -19.9417, 2700.401]);
    expect(world.terrain.data.origin).toEqual(world.route.data.origin);
  });

  it('rejects a deliberately mixed terrain frame with a valid recomputed terrain descriptor hash', async () => {
    const files = productionWorldBytes();
    const terrain = JSON.parse(text(files.terrainBytes)) as TerrainPackage;
    terrain.origin = { ...terrain.origin, height: terrain.origin.height + 1 };
    const mixedTerrainBytes = jsonBytes(terrain);
    const manifest = structuredClone(files.manifest);
    manifest.terrain = { ...manifest.terrain!, sha256: await sha256(mixedTerrainBytes), bytes: mixedTerrainBytes.byteLength };
    const server = serveWorld({ ...files, manifestBytes: jsonBytes(manifest), terrainBytes: mixedTerrainBytes });
    await expect(loadWorld(server.fetcher)).rejects.toThrow(/frame mismatch/);
    expect(server.requests.filter(url => url === '/world/route-manifest.json')).toHaveLength(1);
    const deferred = serveWorld({ ...files, manifestBytes: jsonBytes(manifest), terrainBytes: mixedTerrainBytes });
    const shell = await loadWorldShell(deferred.fetcher);
    expect(deferred.requests).not.toContain(manifest.terrain!.url);
    await expect(loadShellTerrain(shell, deferred.fetcher)).rejects.toThrow(/frame mismatch/);
  });

  it('rejects a valid route package bound to the wrong manifest route identity', async () => {
    const files = productionWorldBytes();
    const manifest = structuredClone(files.manifest);
    manifest.route = { ...manifest.route, id: 'wrong-route-identity' };
    const server = serveWorld({ ...files, manifestBytes: jsonBytes(manifest) });
    await expect(loadWorld(server.fetcher)).rejects.toThrow(/route identity mismatch/);
    expect(server.requests.filter(url => url === '/world/route-manifest.json')).toHaveLength(1);
  });

  it.each(['missing', 'nonfinite'] as const)('rejects %s manifest totalLength before using either package', async kind => {
    const files = productionWorldBytes();
    const raw = structuredClone(files.manifest) as unknown as Record<string, unknown>;
    let manifestText: string;
    if (kind === 'missing') {
      delete raw.totalLength;
      manifestText = JSON.stringify(raw);
    } else {
      raw.totalLength = '__TOTAL_LENGTH__';
      manifestText = JSON.stringify(raw).replace('"__TOTAL_LENGTH__"', '1e999');
    }
    const server = serveWorld({ ...files, manifestBytes: textBytes(manifestText) });
    await expect(loadWorld(server.fetcher)).rejects.toThrow(/totalLength/);
    expect(server.requests).toEqual(['/world/route-manifest.json']);
  });
});
