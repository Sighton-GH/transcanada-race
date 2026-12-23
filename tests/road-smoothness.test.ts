import { expect, it } from 'vitest';
import { mixedMarkingLines, twoWayMarkingLines, type MarkingLine } from '../src/render/road-markings';
import { carriagewayLayout, openingSection, twoWayLayout } from '../src/world/carriageway';
import { EASED_SCALE_TOLERANCE, easeCentreline } from '../src/world/centreline-easing';
import { LocalFrame } from '../src/world/geodesy';
import { PASSING_CELL_M, passingZones } from '../src/world/passing-zones';
import { loadRaceWorld } from '../src/world/race-world';
import { roadRows, rowPoint, type RoadMeshSample } from '../src/world/road-surface';
import { raceWorldFetch } from './support/race-world-fetch';

/** Turn in degrees at the middle of three ground points. */
function turn(a: readonly number[], b: readonly number[], c: readonly number[]): number {
  const h = Math.atan2(c[0]! - b[0]!, c[2]! - b[2]!) - Math.atan2(b[0]! - a[0]!, b[2]! - a[2]!);
  return Math.abs(Math.atan2(Math.sin(h), Math.cos(h))) * 180 / Math.PI;
}
/** Largest turn of a chain, passing over vertices closer than 0.3 m (their angle is rounding, not shape). */
function worstTurn(points: readonly (readonly number[])[], at: (i: number) => number): { deg: number; chainage: number } {
  let worst = { deg: 0, chainage: 0 };
  const kept: number[] = [];
  points.forEach((p, i) => { const q = points[kept.at(-1)!]; if (!q || Math.hypot(p[0]! - q[0]!, p[2]! - q[2]!) > .3) kept.push(i); });
  for (let k = 1; k + 1 < kept.length; k++) {
    const deg = turn(points[kept[k - 1]!]!, points[kept[k]!]!, points[kept[k + 1]!]!);
    if (deg > worst.deg) worst = { deg, chainage: at(kept[k]!) };
  }
  return worst;
}
const loaded = loadRaceWorld(raceWorldFetch());

it('G02 bends the centreline and both pavement and gravel edges by at most 3 degrees per vertex over the whole race', async () => {
  const { route } = await loaded, rows = roadRows(route), at = (i: number) => rows[i]!.chainage;
  const edge = (lateral: (row: RoadMeshSample) => number) => worstTurn(rows.map(row => rowPoint(row, lateral(row), 0)), at);
  const section = (row: RoadMeshSample) => openingSection(row.width, route.dividedShare(row.chainage));
  const worst = { centre: edge(() => 0), pavedLeft: edge(r => section(r).pavedLeftM), pavedRight: edge(r => section(r).pavedRightM), vergeLeft: edge(r => section(r).vergeLeftM), vergeRight: edge(r => section(r).vergeRightM) };
  console.info(JSON.stringify(worst));
  // Unsmoothed source stations bend by up to 44 degrees.
  for (const [name, { deg, chainage }] of Object.entries(worst)) expect(deg, `${name} at ${chainage}`).toBeLessThan(3);
  // No edge folds back on the inside of a tight bend.
  for (let i = 1; i < rows.length; i++) for (const side of [section(rows[i]!).vergeLeftM, section(rows[i]!).vergeRightM]) {
    const a = rowPoint(rows[i - 1]!, side, 0), b = rowPoint(rows[i]!, side, 0), h = rows[i]!.heading;
    expect((b[0] - a[0]) * Math.sin(h) + (b[2] - a[2]) * Math.cos(h), `edge runs forward at ${rows[i]!.chainage}`).toBeGreaterThan(0);
  }
}, 120_000);

it('G02 paints every solid line round bends without a corner over the whole race', async () => {
  const { route } = await loaded, rows = roadRows(route);
  const lines: MarkingLine[] = mixedMarkingLines(rows, c => route.undividedAt(c), () => false, undefined, undefined, undefined, c => route.dividedShare(c), passingZones(route));
  let worst = { deg: 0, chainage: 0 };
  for (const line of lines) {
    const w = worstTurn(line.rows.map(r => r.left.map((v, k) => (v + r.right[k]!) / 2)), i => line.rows[i]!.v);
    if (w.deg > worst.deg) worst = w;
    if (line.kind === 'dash') expect(line.rows.at(-1)!.v - line.rows[0]!.v).toBeLessThanOrEqual(3 + 1e-6);
  }
  console.info(JSON.stringify({ lines: lines.length, ...worst }));
  expect(worst.deg, `at ${worst.chainage}`).toBeLessThan(3);
}, 120_000);

it('eases a sharp corner into an arc near the mapped line, keeping its stations and chainage', () => {
  const origin = { lon: -120, lat: 50, height: 0 }, frame = new LocalFrame(origin);
  // 300 m north, a 30 degree corner, 300 m on; a station every 12 m.
  const points = Array.from({ length: 51 }, (_, i) => {
    const s = i * 12, on = Math.max(0, s - 300), x = on * .5, z = Math.min(s, 300) + on * Math.cos(Math.PI / 6);
    return { ...frame.toGlobal({ x, y: 0, z }), height: 0, chainage: s, width: 9, sourceId: 'a' };
  });
  const { points: eased, report } = easeCentreline(points, origin), local = eased.map(p => frame.toLocal(p));
  expect(worstTurn(local.map(p => [p.x, 0, p.z]), i => eased[i]!.chainage).deg).toBeLessThan(1.6);
  expect(report.maxShiftM).toBeLessThanOrEqual(3.01);
  expect(report.maxScaleError).toBeLessThan(EASED_SCALE_TOLERANCE);
  for (const p of points) expect(eased.some(q => q.chainage === p.chainage)).toBe(true);
  // Rows are added in the bend, not along the straights.
  expect(eased.filter(p => p.chainage < 200).length).toBeLessThan(25);
  expect(eased[0]).toMatchObject({ lat: points[0]!.lat, lon: points[0]!.lon });
});

it('changes lane lines gradually with the width of the road', () => {
  for (const layout of [carriagewayLayout, twoWayLayout]) for (let w = 7; w < 20; w += .01) {
    const a = layout(w), b = layout(w + .01);
    expect(Math.abs(b.leftEdgeM - a.leftEdgeM), `left edge at ${w}`).toBeLessThan(.03);
    expect(Math.abs(b.rightEdgeM - a.rightEdgeM), `right edge at ${w}`).toBeLessThan(.03);
    if ('centreLineM' in a && 'centreLineM' in b) expect(Math.abs((b.centreLineM as number) - (a.centreLineM as number))).toBeLessThan(.05);
  }
});

it('breaks the centre line only where the road ahead is visible, with at least one solid line elsewhere', async () => {
  const { route } = await loaded, zones = passingZones(route);
  let open = 0, twoWay = 0;
  for (let c = 0; c < route.length - PASSING_CELL_M; c += PASSING_CELL_M) {
    if (!route.undividedAt(c)) { expect(zones.ours(c + 1) && zones.theirs(c + 1)).toBe(true); continue; }
    twoWay++;
    if (!zones.ours(c + 1) || !zones.theirs(c + 1)) open++;
  }
  console.info(JSON.stringify({ twoWayKm: twoWay * .012, passingKm: open * .012 }));
  expect(open / twoWay).toBeGreaterThan(.03);
  expect(open / twoWay).toBeLessThan(.7);
  // Without zones the centre line is double solid.
  const rows = roadRows(route).filter(r => r.chainage > 223_000 && r.chainage < 223_200);
  expect(twoWayMarkingLines(rows).filter(l => l.kind === 'median')).toHaveLength(2);
}, 60_000);
