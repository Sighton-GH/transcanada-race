import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { PhysicsWorld } from '../src/app/physics-world';
import { WorldStreamingPilot } from '../src/app/world-streaming-pilot';
import { createVehicleState, getVehicleDefinition } from '../src/vehicles';
import { loadWorld } from '../src/world/load-world';
import { BARRIER_HEIGHT_M, ROAD_CLEARANCE_M } from '../src/world/corridor-grading';

const folder = 'assets/geodata/hope-drive/world';
interface Captured { tileId: string; kind: string; positions: Float32Array; indices: Uint32Array; anchor: { x: number; y: number; z: number } }

afterEach(() => vi.unstubAllGlobals());

async function installHope(grading: boolean) {
  const fetcher: typeof fetch = async input => {
    const path = String(input);
    if (!/^\/world\/[a-zA-Z0-9_./-]+$/.test(path) || path.includes('..')) throw new Error('Unexpected world URL');
    return new Response(Uint8Array.from(readFileSync(join(folder, path.slice('/world/'.length)))));
  };
  vi.stubGlobal('fetch', fetcher);
  const { route, manifest, chapterIndex } = await loadWorld(fetcher, 'hope-preview');
  const model = getVehicleDefinition('atlas-v16');
  const start = route.sample(0);
  const vehicle = createVehicleState(model, { x: start.x, y: start.y + 1, z: start.z });
  vehicle.heading = start.heading;
  const physics = await PhysicsWorld.create(null, null, vehicle);
  const captured: Captured[] = [];
  const pilot = await WorldStreamingPilot.install(route, manifest.route.sha256, manifest.terrain!.sha256, physics, {
    useStreamedSurfaces() {},
    installStreamedSurface(tileId, kind, mesh, _uvs, anchor) {
      captured.push({ tileId, kind, positions: Float32Array.from(mesh.positions), indices: Uint32Array.from(mesh.indices), anchor: { x: anchor?.x ?? 0, y: anchor?.y ?? 0, z: anchor?.z ?? 0 } });
      return () => {};
    },
  }, new AbortController().signal, undefined, 'handoff', chapterIndex, grading ? { waterLevelLocal: -1e6 } : undefined);
  return { route, pilot, physics, captured };
}

function heightAt(surface: Captured, x: number, z: number): number | null {
  const p = surface.positions, i = surface.indices, lx = x - surface.anchor.x, lz = z - surface.anchor.z;
  let best: number | null = null;
  for (let t = 0; t < i.length; t += 3) {
    const a = i[t]! * 3, b = i[t + 1]! * 3, c = i[t + 2]! * 3;
    const det = (p[b + 2]! - p[c + 2]!) * (p[a]! - p[c]!) + (p[c]! - p[b]!) * (p[a + 2]! - p[c + 2]!);
    if (Math.abs(det) < 1e-9) continue;
    const l1 = ((p[b + 2]! - p[c + 2]!) * (lx - p[c]!) + (p[c]! - p[b]!) * (lz - p[c + 2]!)) / det;
    const l2 = ((p[c + 2]! - p[a + 2]!) * (lx - p[c]!) + (p[a]! - p[c]!) * (lz - p[c + 2]!)) / det;
    const l3 = 1 - l1 - l2;
    if (l1 < -1e-6 || l2 < -1e-6 || l3 < -1e-6) continue;
    const y = l1 * p[a + 1]! + l2 * p[b + 1]! + l3 * p[c + 1]! + surface.anchor.y;
    best = best === null ? y : Math.max(best, y);
  }
  return best;
}

it('keeps streamed Hope terrain below the road and closes the gap beside it', async () => {
  const { route, pilot, captured } = await installHope(true);
  try {
    const terrain = captured.filter(s => s.kind === 'terrain');
    expect(terrain.length).toBeGreaterThan(0);
    let checked = 0, beside = 0;
    for (let chainage = 20; chainage < 2400; chainage += 37) {
      const s = route.sample(chainage);
      const nx = Math.cos(s.heading), nz = -Math.sin(s.heading);
      const sample = (offset: number) => {
        const x = s.x + nx * offset, z = s.z + nz * offset;
        return terrain.map(t => heightAt(t, x, z)).filter((y): y is number => y !== null);
      };
      for (const offset of [-s.width / 2, 0, s.width / 2]) {
        for (const y of sample(offset)) { expect(y).toBeLessThan(s.y - ROAD_CLEARANCE_M + .05); checked++; }
      }
      // Just past the shoulder there is ground to drive back up on, both sides.
      for (const side of [-1, 1]) {
        const ys = sample(side * (s.width / 2 + 4));
        if (ys.length) { beside++; expect(Math.abs(Math.max(...ys) - s.y)).toBeLessThan(6); }
      }
    }
    expect(checked).toBeGreaterThan(50);
    expect(beside).toBeGreaterThan(80);
  } finally { pilot.dispose(); }
}, 60_000);

it('adds a median barrier along the divided carriageway', async () => {
  const { pilot, captured } = await installHope(true);
  try {
    const shoulders = captured.filter(s => s.kind === 'shoulder');
    const plain = (await installHope(false)).captured.filter(s => s.kind === 'shoulder');
    const top = (s: Captured) => { let y = -Infinity; for (let i = 1; i < s.positions.length; i += 3) y = Math.max(y, s.positions[i]!); return y + s.anchor.y; };
    for (const shoulder of shoulders) {
      const before = plain.find(p => p.tileId === shoulder.tileId)!;
      expect(shoulder.positions.length).toBeGreaterThan(before.positions.length);
      expect(top(shoulder)).toBeGreaterThan(top(before) + BARRIER_HEIGHT_M * .5);
    }
  } finally { pilot.dispose(); }
}, 60_000);
