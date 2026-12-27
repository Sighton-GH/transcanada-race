/** Real ramps, crossroads and overpasses (src/world/road-links.ts, road-link-meshes.ts) on a made-up interchange of every kind. */
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { WorldRoute, prepareHopeCorridor, type RoutePackage } from '../src/world/route';
import { registerRoadLinks } from '../src/world/road-link-data';
import { buildLinkTile } from '../src/world/road-link-meshes';
import { highwaySide, linkCrossingsOver, linkEdgeBreaks, linkNoses, linkOpenings, linkPlans, linkPoint, LINK_CLEARANCE_M, onLinkPavement, type GroupPlan, type LinkPlan } from '../src/world/road-links';
import { frameAt, insideInterchangeArea, interchangePlans } from '../src/world/interchanges';
import { westboundProfile } from '../src/world/westbound';
import { SurfaceSampler } from '../src/world/surface-sampler';
import { madeUpLinks } from './support/made-up-links';

const data = JSON.parse(readFileSync('assets/geodata/hope-drive/world/route-b49a78331277f987.json', 'utf8')) as RoutePackage, source = new WorldRoute(structuredClone(data));
prepareHopeCorridor(data);
const route = new WorldRoute(data, source);
let plan: GroupPlan;
const link = (id: string): LinkPlan => plan.links.find(l => l.spec.id === id)!;
beforeAll(() => { registerRoadLinks(madeUpLinks(route)); plan = linkPlans(route)[0]!; });
/** Distance out from the drawn outside lane line, on the row's own side of the highway. */
const outward = (row: LinkPlan['rows'][number], o: number, side: 1 | -1) => { const f = frameAt(route, row.s); return side * ((row.x + row.nx * o - f.x) * f.nx + (row.z + row.nz * o - f.z) * f.nz) - side * highwaySide(route, row.s, side).line; };

describe('mapped ramps and crossroads', () => {
  it('replaces the modelled diamonds of a route that has mapped links', () => { expect(interchangePlans(route)).toEqual([]); expect(plan.links).toHaveLength(5); });

  it('moves a ramp mapped beside the real carriageway to the one the game draws, and leaves the far end alone', () => {
    const rows = link('east-off').rows, late = rows.find(r => !r.beside && r.s > 65050)!;
    // Mapped 14 m out at km 65.1 from a carriageway drawn 12 m further left.
    expect(outward(late, (late.laneLeft + late.laneRight) / 2, 1)).toBeGreaterThan(5);
    expect(outward(late, (late.laneLeft + late.laneRight) / 2, 1)).toBeLessThan(16);
  });

  it('starts an exit with a taper and a parallel lane that touch the through pavement, up to a painted gore', () => {
    for (const [id, end, side] of [['east-off', 'leaves', 1], ['west-loop', 'leaves', -1], ['east-on', 'joins', 1], ['flyover', 'leaves', 1]] as const) {
      const ramp = link(id), half = ramp.rows.length / 2, beside = ramp.rows.filter((r, i) => r.beside && (end === 'leaves' ? i < half : i > half));
      expect(beside.length, id).toBeGreaterThan(20);
      for (const row of beside) {
        const inner = side > 0 === (row.nx * frameAt(route, row.s).nx + row.nz * frameAt(route, row.s).nz > 0) ? row.left : row.right;
        const gap = outward(row, inner, side) - Math.abs(highwaySide(route, row.s, side).paved - highwaySide(route, row.s, side).line);
        expect(gap, `${id} at ${row.s}`).toBeLessThan(.6);
        expect(Math.abs(linkPoint(row, inner)[1] - highwaySide(route, row.s, side).height), `${id} at ${row.s}`).toBeLessThan(.15);
      }
      expect(Math.abs(ramp[end]!.parallelM - ramp[end]!.taperM), id).toBeGreaterThan(40);
    }
  });

  it('keeps every link within a drivable grade and without steps', () => {
    for (const l of plan.links) {
      expect(l.grade, l.spec.id).toBeLessThan(.09);
      for (let i = 1; i < l.rows.length; i++) {
        // A row's origin moves from the highway's edge line to the ramp's middle at the nose; the lane does not.
        const [a, b] = [l.rows[i - 1]!, l.rows[i]!].map(r => linkPoint(r, (r.laneLeft + r.laneRight) / 2)) as unknown as [number[], number[]], run = Math.hypot(b[0]! - a[0]!, b[2]! - a[2]!), where = `${l.spec.id} at ${l.rows[i]!.u.toFixed(0)}`;
        expect(run, where).toBeLessThan(7.5);
        expect(Math.abs(b[1]! - a[1]!) / Math.max(2, run), where).toBeLessThan(.1);
      }
    }
  });

  it('carries the road and the flyover over both carriageways with room for traffic, on bridges', () => {
    expect(linkCrossingsOver(route)).toHaveLength(2);
    for (const id of ['road', 'flyover']) for (const row of link(id).rows) {
      const f = frameAt(route, row.s), d = (row.x - f.x) * f.nx + (row.z - f.z) * f.nz;
      if (row.beside || d > highwaySide(route, row.s, 1).paved || d < highwaySide(route, row.s, -1).paved) continue;
      expect(row.bridge, `${id} at ${d.toFixed(0)}`).toBe(true);
      expect(row.y - f.y, `${id} at ${d.toFixed(0)}`).toBeGreaterThan(LINK_CLEARANCE_M + 1.2);
    }
  });

  it('meets the crossroad at its own height where ramps end on it', () => {
    const road = link('road');
    for (const [id, end] of [['east-off', -1], ['east-on', 0], ['west-loop', -1]] as const) {
      const row = link(id).rows.at(end)!, near = road.rows.reduce((a, b) => Math.hypot(a.x - row.x, a.z - row.z) < Math.hypot(b.x - row.x, b.z - row.z) ? a : b);
      expect(Math.abs(row.y - near.y), id).toBeLessThan(.4);
    }
  });

  it('opens the guardrail and the edge line beside each ramp, and finds its gore for the EXIT sign', () => {
    const open = linkOpenings(route, 64000, 68000), breaks = linkEdgeBreaks(route, 64000, 68000);
    for (const s of [link('east-off').leaves!.goreM, link('east-on').joins!.goreM, link('flyover').leaves!.goreM]) {
      expect(open.some(o => o.side === 1 && o.fromM <= s && o.toM >= s), String(s)).toBe(true);
      expect(breaks.some(b => !b.mirrored && b.toM >= s - 1 && b.fromM <= s + 1), String(s)).toBe(true);
    }
    expect(open.some(o => o.side === 0)).toBe(true);
    const noses = linkNoses(route);
    expect(noses.map(n => n[0])).toContain('66');
    for (const [, s, lateral] of noses) expect(onLinkPavement(route, s, lateral), String(s)).toBe(false);
    // Halfway up the eastbound off ramp: its own land, though off the highway's.
    const row = link('east-off').rows[link('east-off').rows.length >> 1]!, f = frameAt(route, row.s);
    expect(row.beside).toBe(false);
    expect(insideInterchangeArea(route, row.s, (row.x - f.x) * f.nx + (row.z - f.z) * f.nz, 1)).toBe(true);
  });

  it('builds every stretch once, whatever the tiles, facing up', () => {
    const anchor = route.sample(65500), flat = new Float32Array([-3000, -.5, -3000, 3000, -.5, -3000, 3000, -.5, 3000, -3000, -.5, 3000]), ground = { positions: flat, indices: new Uint32Array([0, 2, 1, 0, 3, 2]) };
    const tile = (interval: readonly [number, number]) => buildLinkTile({ route, anchor, interval, terrain: ground });
    const whole = tile([64000, 68000]), parts = [tile([64000, 65111]), tile([65111, 65399]), tile([65399, 66530]), tile([66530, 68000])];
    const area = (m: { positions: Float32Array; indices: Uint32Array }) => { let sum = 0; for (let i = 0; i < m.indices.length; i += 3) { const [a, b, c] = [0, 1, 2].map(k => m.indices[i + k]! * 3) as [number, number, number], p = m.positions; sum += ((p[b + 2]! - p[a + 2]!) * (p[c]! - p[a]!) - (p[b]! - p[a]!) * (p[c + 2]! - p[a + 2]!)) / 2; } return sum; };
    expect(area(whole.road)).toBeGreaterThan(9000);
    expect(parts.reduce((n, t) => n + area(t.road), 0)).toBeCloseTo(area(whole.road), -1);
    for (const m of [whole.road, whole.skirts, whole.structure]) { expect(m.positions.every(Number.isFinite)).toBe(true); expect(m.indices.length).toBeGreaterThan(0); }
    // The deck is there to drive on over the highway.
    const c = linkCrossingsOver(route)[0]!, deck = new SurfaceSampler([whole.road], 32), crossing = plan.links.find(l => l.rows.some(r => r.s === c && r.bridge))!;
    // Over both directions, which are mapped 45 m apart here.
    for (const middle of [0, westboundProfile(route.id, c)!.centreM]) {
      const lateral = (r: LinkPlan['rows'][number]) => { const f = frameAt(route, r.s); return (r.x - f.x) * f.nx + (r.z - f.z) * f.nz; };
      const over = crossing.rows.filter(r => r.bridge && !r.beside).reduce((a, r) => Math.abs(lateral(r) - middle) < Math.abs(lateral(a) - middle) ? r : a), hit = deck.sample(over.x - anchor.x, over.z - anchor.z);
      expect(Math.abs(lateral(over) - middle)).toBeLessThan(5);
      expect(hit!.height + anchor.y - route.sample(over.s).y).toBeGreaterThan(6);
    }
    expect(whole.paint.length).toBeGreaterThan(8);
  });
});
