/**
 * Development-only roadside tree survey (opt-in).
 *
 * Streams the Hope tiles around each chainage, selects every generated tree and
 * measures, per side of the road, how many trees stand within distance bands of
 * that side's outermost pavement and how close the nearest one is. Used to compare
 * tree placement between versions; see docs/ROADSIDE-VEGETATION.md.
 *
 *   TCR_TREE_SURVEY=assets/geodata/hope-drive/world TCR_TREE_SURVEY_OUT=artifacts/temp/tree-survey.json \
 *   [TCR_TREE_SURVEY_CHAINAGES=1200,24700] npx vitest run tests/tree-survey.test.ts
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { expect, it, vi } from 'vitest';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Matrix } from '@babylonjs/core/Maths/math.vector';
import { WorldStreamingPilot } from '../src/app/world-streaming-pilot';
import { QUALITY } from '../src/render/quality';
import { crossSection } from '../src/world/carriageway';
import { oppositeAt } from '../src/world/medians';
import { loadWorld } from '../src/world/load-world';
import { nullScene, nullWorld } from './support/null-scene';

const folder = process.env.TCR_TREE_SURVEY;
const out = process.env.TCR_TREE_SURVEY_OUT ?? 'artifacts/temp/tree-survey.json';
const chainages = (process.env.TCR_TREE_SURVEY_CHAINAGES ?? '1200,3700,24700,31000,45500,60000,90000,120000,140000,165000').split(',').map(Number).filter(Number.isFinite);
const WINDOW_M = 400, BANDS = [0, 5, 10, 15, 20, 30, 50, 80, 150];

it.skipIf(!folder)('surveys roadside tree placement', async () => {
  const fetcher: typeof fetch = async input => {
    const path = String(input);
    if (!/^\/world\/[a-zA-Z0-9_./-]+$/.test(path) || path.includes('..')) throw new Error('Unexpected world URL');
    return new Response(Uint8Array.from(readFileSync(join(folder!, path.slice('/world/'.length)))));
  };
  vi.stubGlobal('fetch', fetcher);
  const { engine, scene, restore } = nullScene();
  const report: Record<string, unknown>[] = [];
  try {
    const { route, manifest, terrain, chapterIndex } = await loadWorld(fetcher, 'hope-preview');
    const world = nullWorld(scene, route, terrain, QUALITY.High, 'streamed');
    const surfaces = { useStreamedSurfaces: world.useStreamedSurfaces, installStreamedSurface: world.installStreamedSurface };
    const noCollision = { addSurface: () => ({}), removeSurface: () => {} } as unknown as Parameters<typeof WorldStreamingPilot.install>[3];
    const opposite = (c: number) => (route as unknown as { hasOppositeCarriageway?: (c: number) => boolean }).hasOppositeCarriageway?.(c) ?? false;
    for (const chainage of chainages) {
      const viewer = await WorldStreamingPilot.install(route, manifest.route.sha256, manifest.terrain!.sha256, noCollision, surfaces, new AbortController().signal, undefined, 'handoff', chapterIndex, { waterLevelLocal: terrain.waterLevelLocal });
      try {
        viewer.resetCoverage();
        expect((await viewer.prepareCoverage({ chainage, velocityMps: 30, latencySeconds: 4, brakingDecelerationMps2: 6 })).ready).toBe(true);
        world.setQuality({ ...QUALITY.High, trees: 1e6 });
        world.update(0, 0, 'summer', route.sample(chainage));
        const trunk = world.trees.find(m => m.name === 'forest-trunks') as Mesh;
        const matrices: Matrix[] = trunk.thinInstanceCount ? trunk.thinInstanceGetWorldMatrices() : [];
        const sides = { left: { n: 0, bands: BANDS.slice(1).map(() => 0), min: Infinity, gaps: [] as number[], heights: [] as number[] }, right: { n: 0, bands: BANDS.slice(1).map(() => 0), min: Infinity, gaps: [] as number[], heights: [] as number[] } };
        let onPavement = 0, onOpposite = 0, onBridgeDeck = 0;
        for (const m of matrices) {
          const x = m.m[12]! + trunk.position.x, z = m.m[14]! + trunk.position.z, size = Math.hypot(m.m[0]!, m.m[1]!, m.m[2]!);
          const p = route.project(x, z, chainage, WINDOW_M * 3);
          if (Math.abs(p.chainage - chainage) > WINDOW_M) continue;
          const c = crossSection(p.sample.width), o = opposite(p.chainage) ? oppositeAt(route, p.chainage, p.sample.width) : null;
          if (p.lateral > c.pavedLeftM && p.lateral < c.pavedRightM) onPavement++;
          if (o && p.lateral > o.pavedOuterM && p.lateral < o.pavedInnerM) onOpposite++;
          if (p.sample.structure === 'bridge' && Math.abs(p.lateral) < (o ? -o.pavedOuterM : c.pavedRightM) + 3) onBridgeDeck++;
          const right = p.lateral > 0, beyond = right ? p.lateral - c.pavedRightM : (o ? o.pavedOuterM : c.pavedLeftM) - p.lateral;
          const s = right ? sides.right : sides.left;
          s.n++; s.min = Math.min(s.min, beyond); s.heights.push(20.3 * size);
          const band = BANDS.findIndex((b, i) => i > 0 && beyond < b);
          if (band > 0) s.bands[band - 1]!++;
          if (beyond < 40) s.gaps.push(p.chainage);
        }
        const summary = (s: typeof sides.left) => {
          const along = s.gaps.sort((a, b) => a - b), gaps = along.slice(1).map((v, i) => v - along[i]!);
          const h = s.heights.sort((a, b) => a - b);
          return {
            perKm: Math.round(s.n / (2 * WINDOW_M / 1000)),
            perKmWithin40m: Math.round(along.length / (2 * WINDOW_M / 1000)),
            bandsPerKm: Object.fromEntries(BANDS.slice(1).map((b, i) => [`${BANDS[i]}-${b}m`, Math.round(s.bands[i]! / (2 * WINDOW_M / 1000))])),
            nearestM: Number.isFinite(s.min) ? +s.min.toFixed(1) : null,
            longestGapWithin40mM: gaps.length ? Math.round(Math.max(...gaps)) : null,
            medianHeightM: h.length ? +h[h.length >> 1]!.toFixed(1) : null,
          };
        };
        const row = { chainage, structure: route.sample(chainage).structure ?? 'road', opposite: opposite(chainage), total: matrices.length, onPavement, onOpposite, onBridgeDeck, left: summary(sides.left), right: summary(sides.right) };
        report.push(row);
        process.stderr.write(`${JSON.stringify(row)}\n`);
      } finally { viewer.dispose(); }
    }
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, JSON.stringify(report, null, 2) + '\n');
    world.dispose();
  } finally { vi.unstubAllGlobals(); restore(); scene.dispose(); engine.dispose(); }
}, 1_800_000);
