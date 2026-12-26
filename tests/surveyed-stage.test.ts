import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { geodesicDistance } from '../src/world/geodesy';
import type { RoutePackage } from '../src/world/route';
// @ts-expect-error The builder is a plain ES module script without type declarations.
import { loadStages, stageErrors } from '../scripts/hwy1/build-leg.mjs';
// @ts-expect-error A plain ES module script without type declarations.
import { loadSurvey, medianInBends, mendJogs, openRoadsides, roundCorners, surveyedStageErrors, surveyErrors, thin } from '../scripts/hwy1/surveyed-stage.mjs';

interface Station { lon: number; lat: number; height: number; chainage: number; sourceM: number; structure: string }
interface Stage { id: string; order: number; continues: string; surveyedCorridor?: true; candidate: { startM: number; endNearM: number } }
interface Report { candidateStartM: number; candidateEndM: number; lengthM: number }

const LAT = 50, MX = 111319.49 * Math.cos(LAT * Math.PI / 180), MY = 111132.95, STATION_M = 12;
/** Stations every 12 m along a polyline given in metres east and north. */
function road(corners: [number, number][]): Station[] {
  const out: Station[] = []; let along = 0;
  for (let k = 0; k + 1 < corners.length; k++) {
    const [ax, ay] = corners[k]!, [bx, by] = corners[k + 1]!, length = Math.hypot(bx - ax, by - ay), steps = Math.max(1, Math.round(length / STATION_M));
    for (let i = k ? 1 : 0; i <= steps; i++) {
      const t = i / steps, m = along + length * t;
      out.push({ lon: (ax + (bx - ax) * t) / MX, lat: LAT + (ay + (by - ay) * t) / MY, height: 100, chainage: m, sourceM: m, structure: 'road' });
    }
    along += length;
  }
  return out;
}
const heading = (a: Station, b: Station) => Math.atan2((b.lon - a.lon) * MX, (b.lat - a.lat) * MY) * 180 / Math.PI;
const wrap = (deg: number) => ((deg + 540) % 360) - 180;
const corners = (points: Station[]) => points.slice(1, -1).map((p, i) => Math.abs(wrap(heading(p, points[i + 2]!) - heading(points[i]!, p))));
/** Tightest radius of the line, over about 36 m. */
const tightest = (points: Station[]) => Math.min(...points.slice(2, -2).map((_, i) => {
  const a = points[i]!, b = points[i + 1]!, c = points[i + 3]!, d = points[i + 4]!, turn = Math.abs(wrap(heading(c, d) - heading(a, b))) * Math.PI / 180;
  return turn < 1e-6 ? Infinity : (d.chainage + c.chainage - a.chainage - b.chainage) / 2 / turn;
}));

describe('G19 road line of the surveyed stages', () => {
  it('eases a sideways jog of the source line without losing chainage', () => {
    // Two digitised pieces of one straight road, 4 m apart sideways.
    const points = road([[0, 0], [600, 0], [606, 4], [1200, 4]]);
    expect(Math.max(...corners(points))).toBeGreaterThan(30);
    const { mended, refused } = mendJogs(points, STATION_M) as { mended: { shiftM: number }[]; refused: unknown[] };
    expect(mended).toHaveLength(1);
    expect(refused).toHaveLength(0);
    expect(mended[0]!.shiftM).toBeLessThan(4);
    expect(Math.max(...corners(points))).toBeLessThan(5);
    for (let i = 1; i < points.length; i++) {
      const step = points[i]!.chainage - points[i - 1]!.chainage;
      expect(step).toBeGreaterThan(0);
      expect(step / geodesicDistance(points[i - 1]!, points[i]!)).toBeCloseTo(1, 2);
    }
  });

  it('leaves a real pair of street corners to be rounded instead', () => {
    const points = road([[0, 0], [400, 0], [400, 100], [800, 100]]);
    expect((mendJogs(points, STATION_M) as { mended: unknown[] }).mended).toHaveLength(0);
    const rounded = roundCorners(points, STATION_M) as { turnDeg: number; shiftM: number; kept?: true }[];
    expect(rounded.length).toBeGreaterThanOrEqual(2);
    expect(rounded.some(r => r.kept)).toBe(false);
    // The road still turns the corner, on a curve a car can follow, within the junction's own area.
    expect(points.some(p => Math.abs(p.lon * MX - 400) < 6 && Math.abs((p.lat - LAT) * MY - 50) < 8)).toBe(true);
    expect(tightest(points)).toBeGreaterThan(18);
    expect(Math.max(...rounded.map(r => r.shiftM))).toBeLessThan(22);
  });

  it('rounds one right-angle street corner to about a 32 m radius', () => {
    const points = road([[0, 0], [600, 0], [600, 600]]);
    roundCorners(points, STATION_M);
    expect(tightest(points)).toBeGreaterThan(24);
    expect(tightest(points)).toBeLessThan(60);
  });

  it('narrows the median inside a bend so the other carriageway keeps a radius', () => {
    const arc: [number, number][] = [];
    for (let a = 0; a <= 90; a += 3) arc.push([1000 + 120 * Math.sin(a * Math.PI / 180), 120 - 120 * Math.cos(a * Math.PI / 180)]);
    const points = road([[0, 0], ...arc, [1120, 1120]]);
    const gaps = medianInBends(points, [[0, 40], [points.at(-1)!.chainage, 40]]) as [number, number][];
    expect(gaps[0]![1]).toBe(40);
    expect(Math.min(...gaps.map(g => g[1]))).toBeLessThan(30);
    expect(Math.min(...gaps.map(g => g[1]))).toBeGreaterThanOrEqual(1.1);
    for (let i = 1; i < gaps.length; i++) expect(Math.abs(gaps[i]![1] - gaps[i - 1]![1])).toBeLessThanOrEqual(.045 * (gaps[i]![0] - gaps[i - 1]![0]) + 1e-9);
  });

  it('leaves a guardrail only where the ground falls away', () => {
    const points = road([[0, 0], [6000, 0]]);
    const open = openRoadsides(points, (i: number) => points[i]!.chainage > 3000 && points[i]!.chainage < 3400 ? 6 : .5) as { fromM: number; toM: number; outside: string }[];
    expect(open.every(s => s.outside === 'open')).toBe(true);
    expect(open.some(s => s.fromM < 3200 && s.toM > 3200)).toBe(false);
    expect(open.reduce((sum, s) => sum + s.toM - s.fromM, 0)).toBeGreaterThan(5000);
  });

  it('thins a line without leaving its tolerance', () => {
    const line = Array.from({ length: 200 }, (_, i) => [i * 10, 10 + 4 * Math.sin(i / 20)] as [number, number]), few = thin(line, .2) as [number, number][];
    expect(few.length).toBeLessThan(60);
    for (const [x, y] of line) {
      const k = Math.max(1, few.findIndex(p => p[0] >= x)), [ax, ay] = few[k - 1]!, [bx, by] = few[k]!;
      expect(Math.abs(ay + (by - ay) * (x - ax) / (bx - ax) - y)).toBeLessThanOrEqual(.2 + 1e-9);
    }
  });
});

describe('G19 surveyed stages from Banff to Borden-Carleton', () => {
  const stages = (loadStages() as Stage[]).filter(s => s.surveyedCorridor);
  const packaged = (id: string) => {
    const dir = `assets/geodata/hwy1-${id}`, world = `${dir}/world`;
    return {
      route: JSON.parse(readFileSync(`${world}/${readdirSync(world).find(f => /^route-[0-9a-f]{16}\.json$/.test(f))}`, 'utf8')) as RoutePackage,
      report: JSON.parse(readFileSync(`${dir}/report.json`, 'utf8')) as Report,
    };
  };

  it('describes all forty, each with a valid survey of its own', () => {
    expect(stages).toHaveLength(40);
    expect(stages[0]!.id).toBe('banff-kananaskis');
    expect(stages.at(-1)!.id).toBe('aulac-borden-carleton');
    for (const s of stages) {
      expect(surveyedStageErrors(s)).toEqual([]);
      expect(stageErrors(s, `${s.id}.json`)).toEqual([]);
      expect(surveyErrors(loadSurvey(s), s)).toEqual([]);
    }
    expect(surveyedStageErrors({ verticalSigmaM: 5 }).length).toBeGreaterThan(0);
  });

  it('builds a continuous road whose corridor data fits its own length', () => {
    let lengthM = 0;
    for (const s of stages) {
      const { route, report } = packaged(s.id), points = route.points, end = points.at(-1)!.chainage, corridor = route.corridor!;
      lengthM += end;
      expect(end).toBeCloseTo(report.lengthM, 2);
      expect(corridor.schema).toBe('tcr-section-corridor/1');
      expect(corridor.dividedTraffic).toBe(true);
      expect([820, 5000]).toContain(corridor.groundReachM);
      for (const [i, [m, gap]] of corridor.medianGaps.entries()) {
        expect(m).toBeGreaterThanOrEqual(i ? corridor.medianGaps[i - 1]![0] : 0);
        expect(m).toBeLessThanOrEqual(end + .1);
        expect(gap).toBeGreaterThanOrEqual(1.1);
        expect(gap).toBeLessThanOrEqual(70);
      }
      let last = 0;
      for (const o of corridor.roadsideSections) { expect(o.fromM).toBeGreaterThanOrEqual(last); expect(o.toM).toBeGreaterThan(o.fromM); expect(o.toM).toBeLessThanOrEqual(end + .1); last = o.toM; }
      if (!route.dividedSpans?.length) expect(corridor.medianGaps).toHaveLength(0);
      // No step of the line is folded, no grade is steeper than the steepest of the mountain stages.
      let sharpest = 0, steepest = 0;
      for (let i = 1; i < points.length; i++) {
        const a = points[i - 1]!, b = points[i]!, run = b.chainage - a.chainage;
        if (run <= 0) throw new Error(`${s.id}: chainage stops at ${a.chainage}`);
        steepest = Math.max(steepest, Math.abs(b.height - a.height) / run);
        if (i > 1) { const o = points[i - 2]!, k = Math.cos(a.lat * Math.PI / 180), h = (p: typeof a, q: typeof a) => Math.atan2((q.lon - p.lon) * k, q.lat - p.lat) * 180 / Math.PI; sharpest = Math.max(sharpest, Math.abs(wrap(h(a, b) - h(o, a)))); }
      }
      expect(sharpest, s.id).toBeLessThan(13);
      expect(steepest, s.id).toBeLessThan(.0865);
    }
    // The planned line runs 4,900 km from Banff to the end of the bridge road.
    expect(lengthM / 1000).toBeGreaterThan(4880);
    expect(lengthM / 1000).toBeLessThan(4920);
  });

  it('carries the Confederation Bridge as one deck of about 12.9 km', () => {
    const { route } = packaged('aulac-borden-carleton'), profile = route.corridor!.ownProfiles!.find(p => p.name === 'Confederation Bridge')!;
    const deck = route.points.filter(p => p.chainage >= profile.fromM && p.chainage <= profile.toM);
    expect(profile.toM - profile.fromM).toBeGreaterThan(12500);
    expect(profile.toM - profile.fromM).toBeLessThan(13500);
    expect(deck.every(p => p.structure === 'bridge' || p.chainage - profile.fromM < 60 || profile.toM - p.chainage < 60)).toBe(true);
  });
});
