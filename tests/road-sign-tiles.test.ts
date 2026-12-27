/**
 * Road signs on real streamed Hope tiles: the installer hands the renderer each tile's sign
 * faces (drawn only) and galvanised metal (drawn and collided with), standing on the tile's
 * graded ground and clear of its road and shoulder pavement.
 */
import { solidPart } from '../src/app/surface-pieces';
import { frameSupports } from '../src/world/roadside-damage';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { WorldStreamingPilot } from '../src/app/world-streaming-pilot';
import type { SurfaceMesh } from '../src/render/world';
import { loadWorld } from '../src/world/load-world';
import { parseNationalManifest } from '../src/world/national-data';
import { SurfaceSampler } from '../src/world/surface-sampler';
import { roadSignsIn } from '../src/world/road-signs';
import type { Vec3 } from '../src/world/geodesy';

const FOLDER = 'assets/geodata/hope-drive/world';

it('installs sign faces and solid sign metal on real tiles, off the pavement', { timeout: 600_000 }, async () => {
  const fetcher: typeof fetch = async input => {
    const path = String(input);
    if (!/^\/world\/[a-zA-Z0-9_./-]+$/.test(path) || path.includes('..')) throw new Error('Unexpected world URL');
    return new Response(Uint8Array.from(readFileSync(join(FOLDER, path.slice('/world/'.length)))));
  };
  vi.stubGlobal('fetch', fetcher);
  const { route, manifest, terrain, chapterIndex } = await loadWorld(fetcher, 'hope-preview');
  const index = chapterIndex ?? parseNationalManifest(await (await fetcher('/world/stream-pilot/manifest.json')).json());
  // An overhead (Burnaby) tile and the exit 66 tile with its surveyed ramp.
  const tiles = index.tiles.filter(t => [30400, 65000].some(s => t.startChainage <= s && t.endChainage > s));
  const surfaces = new Map<string, Partial<Record<string, SurfaceMesh>> & { anchor?: Vec3 }>();
  const supports = new Map<string, object[]>();
  const collided: SurfaceMesh[] = [];
  const physics = { addSurface: (mesh: SurfaceMesh) => { collided.push(mesh); return {}; }, removeSurface: () => {}, trees: { addTile: (id:string, trunks:object[]) => {supports.set(id,trunks.filter(t=>frameSupports.has(t)));}, removeTile: () => {} } } as unknown as Parameters<typeof WorldStreamingPilot.install>[3];
  const renderer = {
    useStreamedSurfaces() {},
    installStreamedSurface(id: string, kind: string, mesh: SurfaceMesh, _uvs: readonly number[], anchor?: Readonly<Vec3>) {
      const entry = surfaces.get(id) ?? {}; entry[kind] = mesh; entry.anchor = { ...anchor! }; surfaces.set(id, entry); return () => {};
    },
  };
  const pilot = await WorldStreamingPilot.install(route, manifest.route.sha256, manifest.terrain!.sha256, physics, renderer, new AbortController().signal, undefined, 'handoff', chapterIndex, { waterLevelLocal: terrain.waterLevelLocal }, fetcher);
  try {
    for (const tile of tiles) {
      pilot.resetCoverage();
      expect((await pilot.prepareCoverage({ chainage: (tile.startChainage + tile.endChainage) / 2, velocityMps: 0, latencySeconds: 0, brakingDecelerationMps2: 6 })).ready).toBe(true);
    }
  } finally { pilot.dispose(); }
  for (const tile of tiles) {
    const e = surfaces.get(tile.id)!, faces = e.sign!, metal = e['sign-metal']!;
    const expected = roadSignsIn(route, tile.startChainage, tile.endChainage);
    expect(faces.signPanels?.map(p => p.id).sort()).toEqual(expected.map(s => s.id).sort());
    expect(collided).not.toContain(faces);
    const fixed=solidPart(metal,[]);
    if(metal.gantries!.length){
      expect(collided).toContain(metal);
      expect(fixed?.indices).toEqual(metal.gantries);
    }else{
      expect(collided).not.toContain(metal);
      expect(fixed).toBeNull();
    }
    const frames=metal.signFrames!;
    expect(supports.get(tile.id)?.length??0).toBe(frames.reduce((sum,f)=>sum+f.feet.length,0));
    for(const f of frames){
      expect(f.feet.length).toBeGreaterThan(0);
      expect(fixed?.indices.some(v=>v*3>=f.metalStart&&v*3<f.metalEnd)??false).toBe(false);
    }
    // Posts and poles: their feet are off the road and shoulder pavement (gore signs stand in the painted gore).
    const pavement = (['road', 'shoulder'] as const).map(k => new SurfaceSampler([e[k]!], 32)), a = e.anchor!;
    const goreIds = new Set(expected.filter(s => s.art.kind === 'exit-gore').map(s => s.id));
    // Where they stand themselves: one of the other direction can be a whole median away from our road.
    const gores = expected.filter(s => goreIds.has(s.id)).map(s => { const p = route.sample(s.chainage); return { x: p.x + Math.cos(p.heading) * s.lateral, z: p.z - Math.sin(p.heading) * s.lateral }; });
    let feet = 0;
    const bad: unknown[] = [];
    for (let v = 0; v < metal.positions.length / 3; v++) {
      const x = metal.positions[v * 3]!, y = metal.positions[v * 3 + 1]!, z = metal.positions[v * 3 + 2]!;
      const ground = new SurfaceSampler([e.terrain!], 32).sample(x, z)?.height;
      if (ground === undefined || y > ground + .1) continue; // only feet, below the ground
      feet++;
      if (gores.some(g => Math.hypot(g.x - (x + a.x), g.z - (z + a.z)) < 3)) continue;
      for (const p of pavement) { const hit = p.sample(x, z); if (hit && hit.height > y - 1 && hit.height < y + 3) bad.push({ tile: tile.id, x: x + a.x, z: z + a.z }); }
    }
    expect(feet).toBeGreaterThan(0);
    expect(bad.slice(0, 5)).toEqual([]);
  }
});
