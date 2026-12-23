import { describe, expect, it } from 'vitest';
import { HOPE_HIGHWAY_1_CORRIDOR } from '../src/world/generated/hope-highway-1';
import { hovLineAt, hovSectionAt } from '../src/world/hov-lanes';
import { carriagewayLayout, carriagewayWidthForLanes, oppositeCarriageway } from '../src/world/carriageway';
import { carriagewayMarkingLines, HOV_LINE_WIDTH_M, type MarkingLine } from '../src/render/road-markings';
import type { RoadMeshSample } from '../src/world/road-surface';

const HOPE = HOPE_HIGHWAY_1_CORRIDOR.routeId, width = carriagewayWidthForLanes(4), layout = carriagewayLayout(width);
/** A straight road along +z: lateral offsets are x. */
const rows = (from: number, to: number): RoadMeshSample[] => Array.from({ length: (to - from) / 6 + 1 }, (_, i) => ({ chainage: from + i * 6, x: 0, y: 0, z: from + i * 6, width, heading: 0, structure: 'road' }) as unknown as RoadMeshSample);
const middle = (line: MarkingLine) => line.rows.map(r => (r.left[0] + r.right[0]) / 2);

describe('HOV lanes', () => {
  it('run on the left lane from Vancouver to 264 Street in Langley, inside stretches with three lanes or more', () => {
    const [section] = HOPE_HIGHWAY_1_CORRIDOR.hovSections!;
    expect(section!.sources!.length).toBeGreaterThan(0);
    for (const at of [29000, 45500, 60000, 64000, 71000]) expect(hovSectionAt(HOPE, at), String(at)).toBe(section);
    for (const at of [20000, 28800, 72000, 120000]) expect(hovLineAt(HOPE, at), String(at)).toBeUndefined();
    expect(hovSectionAt('hwy1-golden-banff-dev-v1', 45500)).toBeUndefined();
  });

  it('are broken to cross between interchanges and solid beside them', () => {
    const at = HOPE_HIGHWAY_1_CORRIDOR.interchanges!.find(i => i.exit === '53')!.chainageM;
    expect(hovLineAt(HOPE, at)).toBe('solid');
    expect(hovLineAt(HOPE, at + 1500)).toBe('broken');
  });

  it('replace the lane line beside the left lane, on both carriageways', () => {
    const lines = carriagewayMarkingLines(rows(1200, 1500), () => true, undefined, undefined, undefined, undefined, c => c < 1296 ? 'solid' : c < 1404 ? 'broken' : undefined);
    const first = layout.dividersM.at(-1)!, mirror = oppositeCarriageway(width).centreM;
    for (const mirrored of [false, true]) {
      const x = mirrored ? mirror - first : first, mine = lines.filter(l => l.mirrored === mirrored), beside = mine.filter(l => l.kind === 'hov' && middle(l).every(m => Math.abs(m - x) < 1e-6));
      // One solid stretch, then a dash every 12 m, and nothing past the end of the lane.
      expect(beside[0]!.rows[0]!.v).toBe(1200); expect(beside[0]!.rows.at(-1)!.v).toBeCloseTo(1296);
      expect(beside).toHaveLength(1 + 9);
      for (const l of beside) expect(Math.abs(l.rows[0]!.right[0] - l.rows[0]!.left[0])).toBeCloseTo(HOV_LINE_WIDTH_M);
      const ordinary = mine.filter(l => l.kind === 'dash' && middle(l).every(m => Math.abs(m - x) < 1e-6));
      expect(ordinary.length).toBeGreaterThan(5);
      expect(Math.min(...ordinary.map(l => l.rows[0]!.v))).toBeGreaterThanOrEqual(1404);
    }
  });

  it('carry diamonds in the middle of the lane', () => {
    const lines = carriagewayMarkingLines(rows(1170, 1530), () => false, undefined, undefined, undefined, undefined, () => 'broken');
    const strokes = lines.filter(l => l.kind === 'hov' && l.rows.at(-1)!.v - l.rows[0]!.v < 2);
    expect(strokes).toHaveLength(8);
    const lane = (layout.leftEdgeM + layout.dividersM.at(-1)!) / 2;
    for (const l of strokes) for (const m of middle(l)) expect(Math.abs(m - lane)).toBeLessThan(.6);
    expect(new Set(strokes.map(l => Math.round(l.rows[0]!.v / 300)))).toEqual(new Set([4, 5]));
  });
});
