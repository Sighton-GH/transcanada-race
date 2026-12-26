/** The baked race road (npm run race:bake) against the full loader it is made with: the same road, from 5.8 MB instead of 150. */
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { beforeAll, describe, expect, it } from 'vitest';
import { passingZones, PASSING_CELL_M } from '../src/world/passing-zones';
import { routeCurvatureSampler } from '../src/ai/rival-pace';
import { bakeRace, indexModule, type RaceBake } from '../src/race/bake';
import { RACE_INDEX } from '../src/race/generated/race-index';
import { openRaceWorld, type OpenRaceWorld } from '../src/race/open-race-world';
import { RACE_SECTIONS } from '../src/race/legs';
import { buildRoadChainageSampler, chainagePositions, routeChainageSampler } from '../src/world/road-chainage';
import { buildRoadGeometry, roadRows, roadRowsBetween } from '../src/world/road-surface';
import type { RaceWorld } from '../src/world/race-world';
import { corridorRoute, type RoutePackage, type RoutePoint } from '../src/world/route';
import { sectionCorridor } from '../src/world/section-registry';
import { tunnelSpans } from '../src/world/tunnel-lining';
import { besideFile, gzip, INDEX_MODULE, legFolders, RACE_FOLDER } from '../scripts/race-bake.mjs';
import { raceWorld } from './support/ground-tiles';
import { raceWorldFetch } from './support/race-world-fetch';

const EXACT_M = 944_000;
let full: RaceWorld, open: OpenRaceWorld, made: RaceBake, points: RoutePoint[], baked: RoutePoint[], corridors: Record<string, string>;
beforeAll(async () => {
  full = await raceWorld();
  corridors = Object.fromEntries(RACE_SECTIONS.map(s => [s.leg.routeId, JSON.stringify(sectionCorridor(s.leg.routeId))]));
  const folders = new Map(legFolders().map(leg => [leg.id, leg.folder]));
  made = await bakeRace(full, { beside: (id, kind) => Promise.resolve(besideFile(folders.get(id)!, kind)), gzip });
  open = await openRaceWorld(raceWorldFetch());
  points = full.route.points; baked = open.route.line!.points(open.route.frame);
}, 300_000);

describe('the baked race road', () => {
  it('is current: npm run race:bake', () => {
    const module = readFileSync(INDEX_MODULE, 'utf8').replace(/\r\n/g, '\n'), line = (text: string) => text.replace(/^ {2}line: .*$/m, '');
    // Another zlib packs the same line into other bytes, so the line is compared unpacked.
    expect(line(module)).toBe(line(indexModule(made.index)));
    expect(RACE_INDEX.line.contentSha256).toBe(made.index.line.contentSha256);
    expect(gunzipSync(readFileSync(RACE_FOLDER + RACE_INDEX.line.url.slice('/world/race'.length))).equals(made.line)).toBe(true);
    expect(readFileSync(RACE_FOLDER + RACE_INDEX.road.url.slice('/world/race'.length)).equals(made.files[1]!.bytes)).toBe(true);
  });

  it('keeps the identity of the road and everything its manifest says', () => {
    expect(RACE_INDEX.routeHash).toBe(full.manifest.route.sha256);
    expect(open.manifest).toEqual(full.manifest);
  });

  it('tells the player nothing under Credits that the packages said before there was water', () => {
    const said = open.manifest.knownLimitations.join(' ');
    expect(RACE_INDEX.sections.filter(s => s.water).length).toBeGreaterThanOrEqual(40);
    expect(said).not.toMatch(/No river surfaces/); expect(said).toMatch(/Lakes, rivers and the sea are drawn only near the road/);
  });

  it('is the same line: every number to Banff, then to a tenth of a millimetre, and every number again where tiles and sections meet', () => {
    expect(baked).toHaveLength(points.length); expect(open.route.length).toBe(full.route.length);
    const meets = new Set([...open.road.manifest.tiles.flatMap(t => [t.startChainage, t.endChainage]), ...RACE_SECTIONS.flatMap(s => [s.startM, s.endM])]);
    let worstM = 0, worstUp = 0, worstAlong = 0, worstWidth = 0, exact = 0, met = 0;
    for (let i = 0; i < points.length; i++) {
      const a = points[i]!, b = baked[i]!;
      if (a.sourceId !== b.sourceId || a.structure !== b.structure) throw new Error(`Another source or structure at ${a.chainage} m`);
      const same = a.lat === b.lat && a.lon === b.lon && a.height === b.height && a.chainage === b.chainage && a.width === b.width && a.x === b.x && a.y === b.y && a.z === b.z;
      if (a.chainage < EXACT_M || meets.has(a.chainage)) { if (!same) throw new Error(`Not exact at ${a.chainage} m`); if (a.chainage < EXACT_M) exact++; else met++; continue; }
      worstM = Math.max(worstM, Math.hypot(a.x - b.x, a.z - b.z)); worstUp = Math.max(worstUp, Math.abs(a.y - b.y)); worstAlong = Math.max(worstAlong, Math.abs(a.chainage - b.chainage)); worstWidth = Math.max(worstWidth, Math.abs(a.width - b.width));
    }
    expect(exact).toBeGreaterThan(100_000); expect(met).toBeGreaterThan(2000);
    expect(worstM).toBeLessThan(1e-4); expect(worstUp).toBeLessThan(1.1e-4); expect(worstAlong).toBeLessThan(5.1e-5); expect(worstWidth).toBeLessThan(5.1e-5);
  });

  it('has every tile the packages join to, and the same package data but for the points', () => {
    const { points: _full, ...own } = full.route.data, { points: _baked, ...read } = open.route.data;
    expect(read).toEqual(own); expect(open.road.manifest).toEqual(made.road.manifest);
    expect(open.road.manifest.tiles.length).toBeGreaterThan(2600);
    for (const s of RACE_SECTIONS.slice(1)) expect(open.road.manifest.tiles.some(t => t.startChainage === s.startM)).toBe(true);
  });

  it('answers every question about the carriageways as the packages do', () => {
    let divided = 0, tunnel = 0;
    const same = (m: number) => {
      const a = full.route, b = open.route, x = [a.hasOppositeCarriageway(m), a.twoWayAt(m), a.undividedAt(m), a.dividedShare(m)], y = [b.hasOppositeCarriageway(m), b.twoWayAt(m), b.undividedAt(m), b.dividedShare(m)];
      if (x.some((v, i) => v !== y[i])) throw new Error(`At ${m} m the packages say ${x.join()} and the index ${y.join()}`);
      if (x[0]) divided++;
    };
    for (let m = 0; m <= full.route.length; m += 37) same(m);
    for (const s of RACE_SECTIONS) for (const m of [s.startM, s.startM + .01, s.endM - .01]) same(m);
    for (const [from, to] of full.route.data.dividedSpans!) for (let d = -3; d < 900; d += 11) { same(Math.max(0, from + d)); same(Math.min(full.route.length, to - d)); }
    expect(divided).toBeGreaterThan(50_000);
    const spans = tunnelSpans(open.route), own = tunnelSpans(full.route);
    expect(spans).toHaveLength(own.length);
    spans.forEach(([from, to], i) => { tunnel++; expect(from).toBeCloseTo(own[i]![0], 3); expect(to).toBeCloseTo(own[i]![1], 3); });
    expect(tunnel).toBeGreaterThan(10);
    // Medians, open roadsides and traffic sides are asked for all along the road, before the packages are here.
    for (const [routeId, corridor] of Object.entries(open.road.file.corridors)) expect(JSON.stringify(corridor)).toBe(corridors[routeId]);
    expect(Object.keys(open.road.file.corridors)).toHaveLength(40);
  });

  it('samples and projects as the full road does', () => {
    for (const at of [0, 12_345.6, 171_200, 171_300, 943_000, 943_931, 944_200, 2_400_000, 4_187_982, 5_843_000, full.route.length]) {
      const a = full.route.sample(at), b = open.route.sample(at);
      if (at < 943_990) expect(b).toEqual(a);
      expect(Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)).toBeLessThan(3e-4); expect(Math.abs(a.heading - b.heading)).toBeLessThan(1e-4); expect(Math.abs(a.grade - b.grade)).toBeLessThan(2e-4);
      const x = a.x + Math.cos(a.heading) * 5, z = a.z - Math.sin(a.heading) * 5;
      for (const hint of [at, at - 80, undefined]) {
        const p = full.route.project(x, z, hint, 200), q = open.route.project(x, z, hint, 200);
        expect(Math.abs(p.chainage - q.chainage)).toBeLessThan(2e-3); expect(Math.abs(p.lateral - q.lateral)).toBeLessThan(3e-4);
        if (at < 943_900) expect(q).toEqual(p);
      }
    }
  });
});

describe('what is made of the road a stretch at a time', () => {
  it('has the rows of the whole road', { timeout: 60_000 }, () => {
    const route = full.route, all = roadRows(route), index = new Map(all.map((row, i) => [row.chainage, i]));
    for (const [from, to] of [[0, 900], [30, 60], [170_900, 171_900], [943_000, 944_800], [2_400_000, 2_402_000], [route.length - 700, route.length]] as const) {
      const rows = roadRowsBetween(route, from, to), first = index.get(rows[0]!.chainage)!;
      expect(rows).toEqual(all.slice(first, first + rows.length));
      const before = rows.filter(r => r.chainage < from).length, after = rows.filter(r => r.chainage > to).length;
      if (from > 0) expect(before).toBeGreaterThanOrEqual(2); else expect(first).toBe(0);
      if (to < route.length) expect(after).toBeGreaterThanOrEqual(2); else expect(rows.at(-1)).toEqual(all.at(-1));
      expect(before + after).toBeLessThan(60);
    }
  });

  it('finds a car on the pavement where the strip of the whole road does', { timeout: 60_000 }, () => {
    const leg = full.sections[2]!.world.route, whole = buildRoadGeometry(leg), wholeAt = buildRoadChainageSampler({ positions: chainagePositions(whole.positions, new Float32Array(whole.positions), whole.samples), indices: Uint32Array.from(whole.indices) }, whole.samples.map(s => s.chainage));
    // The joined road is cut into strips; a lone package is its own strip, made here with the same code.
    const at = routeChainageSampler(full.route), own = routeChainageSampler(leg);
    for (let m = 40; m < leg.length; m += 1733) for (const side of [-1, 1]) {
      const p = leg.sample(m), at = { x: p.x + Math.cos(p.heading) * side * p.width * .3, y: p.y + .1, z: p.z - Math.sin(p.heading) * side * p.width * .3 };
      expect(own(at, m)).toBe(wholeAt(at));
    }
    for (const m of [50, 3990, 4005, 943_925, 2_400_001, 5_843_990]) {
      const p = full.route.sample(m), found = at({ x: p.x + Math.cos(p.heading) * 2, y: p.y + .1, z: p.z - Math.sin(p.heading) * 2 }, m)!;
      expect(Math.abs(found - m)).toBeLessThan(.6);
    }
    expect(at({ x: 1e7, y: 0, z: 0 }, 50)).toBeUndefined();
  });

  it('has the bends of the whole road, and passing zones that do not depend on where the blocks end', { timeout: 60_000 }, () => {
    const route = open.route, zones = passingZones(route), bend = routeCurvatureSampler(m => route.sample(m), route.length), direct = (m: number) => { const a = route.sample(m - 5).heading, b = route.sample(m + 5).heading; return Math.abs(Math.atan2(Math.sin(b - a), Math.cos(b - a))) / 10; };
    for (const m of [2550, 2560, 171_520, 943_930, 3_000_000, 5_000_000]) expect(bend(m)).toBeCloseTo(direct(m), 6);
    // A lone package asked from its far end first gives the zones it gives from its start.
    const data = JSON.parse(readFileSync('assets/geodata/hwy1-hope-cache-creek/world' + RACE_INDEX.sections[1]!.route.url.slice('/world'.length), 'utf8')) as RoutePackage;
    const forward = passingZones(corridorRoute(structuredClone(data))), route2 = corridorRoute(data), backward = passingZones(route2), seen: boolean[] = [], back: boolean[] = [];
    for (let m = 0; m < route2.length; m += PASSING_CELL_M) seen.push(forward.ours(m), forward.theirs(m));
    for (let m = Math.floor(route2.length / PASSING_CELL_M) * PASSING_CELL_M; m >= 0; m -= PASSING_CELL_M) back.unshift(backward.ours(m), backward.theirs(m));
    expect(back).toEqual(seen);
    // Every zone is long enough to use, across the block ends (every 12.3 km) too.
    for (const side of [0, 1]) for (let i = side, run = 0; i <= seen.length + 1; i += 2) { if (seen[i] === false) { run++; continue; } if (run) expect(run * PASSING_CELL_M).toBeGreaterThanOrEqual(240); run = 0; }
    expect(zones.ours(3_100_000)).toBeTypeOf('boolean');
  });
});
