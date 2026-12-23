import { describe, expect, it } from 'vitest';
import { vegetationIsCurrent } from '../scripts/vegetation-stretches.mjs';
import { twoWayMarkingLines } from '../src/render/road-markings';
import { twoWayLayout, undividedSection } from '../src/world/carriageway';
import type { RoadMeshSample } from '../src/world/road-surface';
import { appendTunnelLining, TUNNEL_CROWN_M, tunnelProfile, tunnelSpanAt, tunnelSpans } from '../src/world/tunnel-lining';
// @ts-expect-error The builder is a plain ES module script without type declarations.
import { MAX_GRADE, MAX_PASSING_SPAN_M, laneTable, profileTables } from '../scripts/hwy1/build-leg.mjs';

describe('G19 two-way undivided Highway 1 legs beyond Hope', () => {
  it('lays lanes out either side of the yellow centre line', () => {
    expect(twoWayLayout(9)).toMatchObject({ lanes: 2, centreLineM: 0, dividersM: [] });
    const passing = twoWayLayout(12.6);
    expect(passing.lanes).toBe(3);
    // The odd lane is a passing lane in the travel direction (right of the centre line).
    expect(passing.centreLineM).toBeLessThan(0);
    expect(passing.dividersM).toHaveLength(1);
    expect(passing.dividersM[0]).toBeGreaterThan(passing.centreLineM);
    expect(twoWayLayout(16.2)).toMatchObject({ lanes: 4, centreLineM: 0 });
    const section = undividedSection(9);
    expect(section.pavedRightM).toBeCloseTo(-section.pavedLeftM, 9);
  });

  it('paints a double yellow centre line and two white edge lines', () => {
    const rows: RoadMeshSample[] = [0, 12, 24].map(chainage => ({ chainage, x: 0, y: 0, z: chainage, width: 9, heading: 0, lat: 0, lon: 0, height: 0, sourceId: 'test', structure: 'road', grade: 0 }) as RoadMeshSample);
    const lines = twoWayMarkingLines(rows);
    expect(lines.filter(l => l.kind === 'median')).toHaveLength(2);
    expect(lines.filter(l => l.kind === 'edge')).toHaveLength(2);
    expect(lines.filter(l => l.kind === 'dash')).toHaveLength(0);
    const x = lines.filter(l => l.kind === 'median').map(l => (l.rows[0]!.left[0] + l.rows[0]!.right[0]) / 2).sort((a, b) => a - b);
    expect(x[0]).toBeLessThan(0);
    expect(x[1]).toBeGreaterThan(0);
  });

  it('lines tunnels from the first to the last tunnel station, with portals at both ends', () => {
    const route = { points: [{ chainage: 0, structure: 'road' }, { chainage: 12, structure: 'tunnel' }, { chainage: 24, structure: 'tunnel' }, { chainage: 36, structure: 'road' }] };
    const spans = tunnelSpans(route);
    expect(spans).toEqual([[12, 24]]);
    expect(tunnelSpanAt(spans, 11.8)).toBeDefined();
    expect(tunnelSpanAt(spans, 30)).toBeUndefined();
    const profile = tunnelProfile(5.5);
    expect(Math.max(...profile.map(p => p[1]))).toBeCloseTo(TUNNEL_CROWN_M, 6);
    expect(profile[0]![0]).toBe(-5.5);
    const positions: number[] = [], uvs: number[] = [], indices: number[] = [];
    const faces = appendTunnelLining([
      { chainage: 12, centre: [0, 0, 12], right: [1, 0], halfSpanM: 5.5, portal: -1 },
      { chainage: 24, centre: [0, 0, 24], right: [1, 0], halfSpanM: 5.5, portal: 1 },
    ], positions, uvs, indices);
    // Lining between the rows, and two portal frames with the box they stand in (tunnel-lining.ts), each with both windings.
    expect(faces).toBeGreaterThan(3 * 2 * 2 * (profile.length - 1));
    expect(indices.length).toBe(faces * 3);
    expect(Math.max(...indices)).toBeLessThan(positions.length / 3);
  });

  it('fits the road profile within the grade limit and bypasses a wrong stretch', () => {
    // A 3% grade with a 60 m-high false hump over 300 m (a portal reconstruction error) and a
    // bridge whose candidate sags to the river bed.
    const samples = [];
    for (let m = 0; m <= 6000; m += 10) {
      const h = 100 + .03 * m + (m > 2000 && m < 2300 ? 60 : 0) - (m > 4000 && m < 4100 ? 25 : 0);
      samples.push([0, 0, m, h - 20, h]);
    }
    const profile = { profiles: [
      { structure: 'None', startChainage: 0, endChainage: 6000, numericCandidateAvailable: true, samples },
      { structure: 'Bridge', startChainage: 4000, endChainage: 4100, numericCandidateAvailable: true, samples: [] },
    ] };
    const t = profileTables(profile, 500, 5500);
    for (let i = 1; i < t.road.length; i++) expect(Math.abs(t.road[i] - t.road[i - 1]) / (t.axis[i] - t.axis[i - 1])).toBeLessThanOrEqual(MAX_GRADE + 1e-9);
    const at = (m: number) => t.road[t.axis.findIndex((a: number) => a >= m)];
    expect(Math.abs(at(2150) - (100 + .03 * 2150))).toBeLessThan(1);
    expect(Math.abs(at(4050) - (100 + .03 * 4050))).toBeLessThan(1);
    expect(t.cleaning.structures).toBe(1);
  });

  it('plants the Hope to Cache Creek leg from its current vegetation data', () => {
    expect(vegetationIsCurrent('tools/vegetation/hwy1-hope-cache-creek.json')).toEqual({ ok: true, errors: [] });
  });

  it('keeps NRN passing lanes only over plausible lengths', () => {
    const corridor = {
      carriageways: [{ layout: 'two-lane', lanesEachWay: 1, geo: { from: 0, to: 20000 } }],
      auxiliaryLanes: [{ totalLanes: 3, geo: { from: 1000, to: 3000 } }, { totalLanes: 4, geo: { from: 5000, to: 5000 + MAX_PASSING_SPAN_M + 1 } }],
    };
    const lanes = laneTable(corridor, (geo: { from: number; to: number }) => geo);
    expect(lanes(2000)).toBe(3);
    expect(lanes(6000)).toBe(2);
    expect(lanes(15000)).toBe(2);
  });
});
