import { expect, it } from 'vitest';
import { WEST } from '../src/world/generated/westbound';
import { mappedPilotSpan } from '../src/world/westbound';

it('G02 keeps all six mapped pairs of covered ways and their separate portal limits', () => {
  const route = { id: 'hwy1-golden-banff-dev-v1' };
  const stretch = WEST[route.id]!.find((r) => r.last - r.first > 60_000)!;
  const east = stretch.east.filter((span) => span.kind === 'tunnel');
  const west = stretch.west.filter((span) => span.kind === 'tunnel');
  expect(east.map((p) => p.way)).toEqual([53026476, 269994559, 269994560, 301944417, 48572265, 48572267]);
  expect(west.map((p) => p.way)).toEqual([53026478, 269994569, 269994555, 301944418, 48572266, 48572268]);
  for (const span of east) {
    const s = stretch.first + (span.from + span.to) / 2;
    const a = mappedPilotSpan(route, s, 'east')!;
    const b = mappedPilotSpan(route, s, 'west')!;
    expect(a.way).toBe(span.way);
    expect(b.kind).toBe('tunnel');
    expect(b.way).not.toBe(a.way);
    expect(a.from).toBeCloseTo(stretch.first + span.from);
    expect(a.to).toBeCloseTo(stretch.first + span.to);
  }
  expect(east[1]!.from).not.toBe(west[1]!.from);
});
