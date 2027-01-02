/**
 * Every road sign of the race road, checked on the ground, pavement and structures the game
 * really builds: no face reaches into the ground, a bridge, an overpass or a building, no post
 * stands on pavement, and every sign the placement rules put down is drawn.
 *
 * The normal run checks a sample of the stretches where signs are hardest to place. The whole
 * road takes some minutes; run it after changing signs, ramps, structures or ground:
 *
 *   TCR_SIGN_CLEARANCE=0-944000 [TCR_SIGN_CLEARANCE_OUT=artifacts/temp/signs.json] npx vitest run tests/road-sign-clearance.test.ts
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { expect, it, vi } from 'vitest';
import { WorldStreamingPilot, type PilotSection } from '../src/app/world-streaming-pilot';
import type { SurfaceMesh } from '../src/render/world';
import type { Vec3 } from '../src/world/geodesy';
import { loadRaceWorldWithTerrains, type RaceWorldWithTerrains } from '../src/world/race-world';
import { roadSignsFor, type PlacedSign } from '../src/world/road-signs';
import { SurfaceSampler } from '../src/world/surface-sampler';
import { raceWorldFetch } from './support/race-world-fetch';

const range = (process.env.TCR_SIGN_CLEARANCE ?? '').split('-').map(Number), whole = range.length === 2 && range.every(Number.isFinite);
const out = process.env.TCR_SIGN_CLEARANCE_OUT;
/** Horseshoe Bay, North Shore ramps, Cassiar, Burnaby, Port Mann, Langley, Hope, a canyon wall, Kamloops, a snowshed, Golden, Lake Louise. */
const SAMPLE = [1500, 11000, 24500, 30400, 48500, 65000, 96100, 145153, 170000, 196500, 442500, 728000, 805500, 884000];

function pilotSections(race: RaceWorldWithTerrains): PilotSection[] {
  return race.sections.map(section => ({ route: section.world.route, startM: section.startM, endM: section.endM, offsetM: section.offsetM,
    routeSha256: section.world.manifest.route.sha256, terrainSha256: section.world.manifest.terrain!.sha256, fetch: section.fetch, servedAt: section.leg.servedAt,
    grading: { waterLevelLocal: section.world.terrain.waterLevelLocal, ground: (x: number, z: number) => section.world.terrain.sampleHeight(x, z) } }));
}
interface Built { anchor: Vec3; mesh: Partial<Record<string, SurfaceMesh>> }

it('stands every sign clear of the ground, pavement, structures and buildings', { timeout: 3 * 3600_000 }, async () => {
  vi.stubGlobal('fetch', raceWorldFetch());
  const race = await loadRaceWorldWithTerrains(raceWorldFetch()), { route, manifest } = race;
  const signs = new Map<string, PlacedSign>();
  for (const [i, section] of race.sections.entries()) for (const sign of roadSignsFor(section.world.route)) {
    const s = sign.chainage + section.offsetM;
    if (s >= section.startM && s < section.endM) signs.set(`${i}:${sign.id}`, sign);
  }
  const built = new Map<string, Built>(), order: string[] = [], seen = new Set<string>(), bad: Array<Record<string, unknown>> = [];
  let checked = 0, lifted = 0;
  const physics = { addSurface: () => ({}), removeSurface: () => {}, trees: { addTile: () => {}, removeTile: () => {} } } as unknown as Parameters<typeof WorldStreamingPilot.install>[3];
  const renderer = {
    useStreamedSurfaces() {},
    installStreamedSurface(id: string, kind: string, mesh: SurfaceMesh, _uvs: readonly number[], anchor?: Readonly<Vec3>) {
      const entry = built.get(id) ?? { anchor: { ...anchor! }, mesh: {} }; if (!built.has(id)) order.push(id);
      entry.mesh[kind] = mesh; built.set(id, entry);
      return () => {};
    },
  };
  const samplers = new Map<string, SurfaceSampler>();
  const sampler = (id: string, kind: string) => { const key = `${id}/${kind}`, mesh = built.get(id)?.mesh[kind]; if (!mesh) return undefined; let s = samplers.get(key); if (!s) samplers.set(key, s = new SurfaceSampler([mesh], 24)); return s; };
  /** Surface of a kind over a point, between two heights, on this tile or the ones beside it. */
  const hit = (tiles: string[], kinds: readonly string[], p: Vec3, from: number, to: number) => {
    for (const id of tiles) for (const kind of kinds) { const a = built.get(id)!.anchor, s = sampler(id, kind)?.sample(p.x - a.x, p.z - a.z, from - a.y, to - a.y); if (s) return { kind, y: s.height + a.y }; }
    return undefined;
  };
  const check = (index: number) => {
    const id = order[index]!, tile = built.get(id)!, faces = tile.mesh.sign;
    if (seen.has(id)) return;
    seen.add(id);
    // Everything the placement rules put on this tile is there.
    const interval = tile.mesh.terrain?.interval;
    if (interval) {
      const drawn = new Set(faces?.signPanels!.map(panel => panel.id)), at = route.project(tile.anchor.x, tile.anchor.z).chainage, section = race.sections.findIndex(s => at < s.endM);
      for (const sign of roadSignsFor(race.sections[section]!.world.route)) {
        const chainage = sign.chainage + race.sections[section]!.offsetM;
        if (chainage >= Math.max(interval[0], race.sections[section]!.startM) && chainage < Math.min(interval[1], race.sections[section]!.endM) && !drawn.has(sign.id)) bad.push({ what: 'not drawn', id: sign.id, chainage: Math.round(chainage) });
      }
    }
    if (!faces) return;
    const near = order.slice(Math.max(0, index - 2), index + 3), a = tile.anchor;
    for (const panel of faces.signPanels!) {
      const v = (k: number): Vec3 => { const i = (panel.firstVertex + k) * 3; return { x: faces.positions[i]! + a.x, y: faces.positions[i + 1]! + a.y, z: faces.positions[i + 2]! + a.z }; };
      const [bl, br, tr] = [v(0), v(1), v(2)], at = route.project(bl.x, bl.z), section = race.sections.findIndex(s => at.chainage < s.endM), sign = signs.get(`${section}:${panel.id}`) ?? [...signs].find(([key]) => key.endsWith(`:${panel.id}`))?.[1];
      checked++;
      const wrong = (what: string, more: Record<string, unknown> = {}) => bad.push({ what, id: panel.id, art: panel.art.kind, chainage: Math.round(at.chainage), ...more });
      if (!sign) { wrong('unknown sign'); continue; }
      if (sign.mount === 'ground' && bl.y - at.sample.y > sign.clearanceM + 2.5) lifted++;
      for (const t of [0, .5, 1]) {
        const p = { x: bl.x + (br.x - bl.x) * t, y: bl.y, z: bl.z + (br.z - bl.z) * t };
        const ground = hit(near, ['terrain'], p, bl.y - .1, bl.y + 60);
        if (ground) wrong('in the ground', { by: +(ground.y - bl.y).toFixed(2) });
        const deck = hit(near, ['structure'], p, bl.y - .1, tr.y + .1) ?? (route.sample(at.chainage).structure === 'bridge' ? undefined : hit(near, ['structure'], p, tr.y, tr.y + 9));
        if (deck) wrong('inside or under a structure', { above: +(deck.y - tr.y).toFixed(2) });
        const roof = hit(near, ['roof'], p, bl.y, bl.y + 60);
        if (roof) wrong('inside a building');
        if (sign.mount === 'ground' && !sign.onPavement) { const pavement = hit(near, ['road', 'shoulder'], p, bl.y - 6, bl.y + 1); if (pavement) wrong('over pavement'); }
      }
    }
  };
  const pilot = await WorldStreamingPilot.install(route, manifest.route.sha256, manifest.terrain!.sha256, physics, renderer, new AbortController().signal, undefined, 'handoff', undefined, { waterLevelLocal: race.terrain.waterLevelLocal }, undefined, pilotSections(race));
  try {
    const stops = whole ? Array.from({ length: Math.ceil((Math.min(route.length, range[1]!) - range[0]!) / 1500) }, (_, i) => range[0]! + i * 1500) : SAMPLE;
    for (const chainage of stops) {
      pilot.resetCoverage();
      expect((await pilot.prepareCoverage({ chainage, velocityMps: 0, latencySeconds: 0, brakingDecelerationMps2: 6 })).ready).toBe(true);
      // Check all but the newest tiles, whose neighbours ahead are still to come, then forget the old ones.
      for (let i = 0; i < order.length - (whole ? 2 : 0); i++) check(i);
      while (order.length > 14) { const id = order.shift()!; built.delete(id); for (const key of samplers.keys()) if (key.startsWith(`${id}/`)) samplers.delete(key); }
    }
    for (let i = 0; i < order.length; i++) check(i);
  } finally { pilot.dispose(); }
  const report = { range: whole ? range : 'sample', signsOnRoute: signs.size, panelsChecked: checked, liftedOverBanks: lifted, problems: bad.length, examples: bad.slice(0, 400) };
  console.info(JSON.stringify({ ...report, examples: bad.slice(0, 12) }));
  if (out) { mkdirSync(dirname(out), { recursive: true }); writeFileSync(out, JSON.stringify(report, null, 1)); }
  expect(checked).toBeGreaterThan(whole ? 0 : 60);
  expect(bad).toEqual([]);
});
