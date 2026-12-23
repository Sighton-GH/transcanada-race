/**
 * Opt-in audit of the ground the game draws along the joined race route, in two dimensions
 * (tests/support/ground-audit.ts): places with no surface, open edges, terrain over pavement
 * (highway, other carriageway, shoulders, ramps, crossroads), loose second sheets, spikes, slivers
 * and flat slabs. Streams the tiles through the real installer in slices of 20 km, so memory
 * stays level; run a part of the route at a time, or several parts at once.
 *
 *   TCR_TERRAIN_AUDIT=0-240000 [TCR_TERRAIN_AUDIT_OUT=artifacts/temp/terrain-audit.json] npx vitest run tests/terrain-coverage-audit.test.ts
 *
 * tests/ground-surface.test.ts checks a few hard places the same way in the normal suite.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { expect, it } from 'vitest';
import { auditGround, type GroundAudit } from './support/ground-audit';
import { drawnTiles } from './support/ground-tiles';

const range = (process.env.TCR_TERRAIN_AUDIT ?? '').split('-').map(Number), SLICE_M = 20_000;
const out = process.env.TCR_TERRAIN_AUDIT_OUT;

it.skipIf(range.length !== 2 || !range.every(Number.isFinite))('measures the drawn ground along the joined route', { timeout: 8 * 3600_000 }, async () => {
  const [from, to] = range as [number, number], results: GroundAudit[] = [];
  for (let at = from; at < to; at += SLICE_M) {
    const end = Math.min(to, at + SLICE_M), { race, tiles } = await drawnTiles([[Math.max(0, at - 2600), end + 2600]]);
    for (const tile of tiles) if (tile.interval[1] > at && tile.interval[0] < end && (tile.interval[0] >= at || at === from)) results.push(auditGround(race, tiles, tile));
  }
  const total = (key: 'probes' | 'uncovered' | 'openEdgeM' | 'overPavement' | 'doubled' | 'steep' | 'needles' | 'flatM2') => Math.round(results.reduce((sum, r) => sum + r[key], 0));
  const summary = { range, tiles: results.length, probes: total('probes'), uncovered: total('uncovered'), openEdgeM: total('openEdgeM'), overPavement: total('overPavement'), doubled: total('doubled'), steep: total('steep'), needles: total('needles'), flatM2: total('flatM2') };
  console.info(JSON.stringify(summary));
  if (out) { mkdirSync(dirname(out), { recursive: true }); writeFileSync(out, JSON.stringify({ summary, tiles: results }, null, 1)); }
  expect(results.length).toBeGreaterThan(0);
  expect(summary.uncovered, 'places with no ground').toBe(0);
  expect(summary.overPavement, 'ground over pavement').toBe(0);
});
