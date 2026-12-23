import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { loadWorld } from '../src/world/load-world';
import type { WorldRoute } from '../src/world/route';
import { crossSection } from '../src/world/carriageway';
import { oppositeAt } from '../src/world/medians';
import { ROAD_SURFACE_RISE_M } from '../src/world/road-surface';
import { SurfaceSampler } from '../src/world/surface-sampler';
import { HOPE_HIGHWAY_1_CORRIDOR } from '../src/world/generated/hope-highway-1';
import {
  RAMP_LANE_M, buildInterchangeTile, crossroadCentreY, edgeLineBreaks, frameAt, insideInterchangeArea, interchangePlans,
  onInterchangePavement, rampOpenings, rampPoint, rampRow, type InterchangePlan,
} from '../src/world/interchanges';
import { HOPE_ROUTE_ID } from '../src/world/highway-lanes';
import { registerRoadLinks } from '../src/world/road-link-data';

// The game draws the mapped ramps and crossroads here (tests/road-links*.test.ts, tests/mapped-ramp-drive.test.ts);
// this file holds the modelled ones to their rules, which a route without mapped roads still gets.
registerRoadLinks({ routeId: HOPE_ROUTE_ID, groups: null });

const folder = 'assets/geodata/hope-drive/world';
afterEach(() => vi.unstubAllGlobals());

let route: WorldRoute;
let plans: InterchangePlan[];
beforeAll(async () => {
  const fetcher: typeof fetch = async input => {
    const path = String(input);
    if (!/^\/world\/[a-zA-Z0-9_./-]+$/.test(path) || path.includes('..')) throw new Error('Unexpected world URL');
    return new Response(Uint8Array.from(readFileSync(join(folder, path.slice('/world/'.length)))));
  };
  vi.stubGlobal('fetch', fetcher);
  route = (await loadWorld(fetcher, 'hope-preview')).route;
  vi.unstubAllGlobals();
  plans = interchangePlans(route);
}, 60_000);

/** The tile pieces of one whole interchange, in world coordinates. */
function wholeTile(plan: InterchangePlan) {
  const anchor = { x: plan.crossroad.ox, y: plan.crossroad.groundY, z: plan.crossroad.oz };
  const tile = buildInterchangeTile({ route, anchor, interval: [plan.fromM - 10, plan.toM + 10], plans: [plan] });
  return { anchor, tile };
}

/** Lateral bands (route coordinates) of the main line's paved carriageways, shoulders included. */
function pavedBands(chainage: number): Array<[number, number]> {
  const width = route.sample(chainage).width, c = crossSection(width), bands: Array<[number, number]> = [[c.pavedLeftM, c.pavedRightM]];
  if (route.hasOppositeCarriageway(chainage)) { const o = oppositeAt(route, chainage, width); bands.push([o.pavedOuterM, o.pavedInnerM]); }
  return bands;
}

describe('Hope interchanges (tools/corridor/hope-highway-1.json)', () => {
  it('plans every interchange of the corridor file in exit order, diamonds with four ramps, with modelled evidence', () => {
    const specs = HOPE_HIGHWAY_1_CORRIDOR.interchanges ?? [];
    expect(specs.length).toBeGreaterThanOrEqual(6);
    expect(plans.map(p => p.spec.id)).toEqual(specs.map(s => s.id));
    const exits = plans.map(p => parseInt(p.spec.exit, 10));
    expect([...exits].sort((a, b) => a - b)).toEqual(exits);
    for (const plan of plans) {
      expect(plan.spec.evidence.length, plan.spec.id).toBeGreaterThan(40);
      expect(plan.spec.status).toBe('modelled');
      const kinds = plan.ramps.map(r => `${r.spec.carriageway}-${r.spec.kind}`).sort();
      if (plan.spec.type === 'diamond') expect(kinds).toEqual(['against-off', 'against-on', 'with-off', 'with-on']);
      else expect(new Set(kinds).size, plan.spec.id).toBe(kinds.length);
      // Exits come before the crossroad in each direction of travel, entries after it.
      for (const ramp of plan.ramps) {
        const before = ramp.spec.goreM < plan.crossroad.s;
        expect(before === (ramp.spec.carriageway === 'with' ? ramp.spec.kind === 'off' : ramp.spec.kind === 'on'), `${plan.spec.id} ${ramp.spec.carriageway} ${ramp.spec.kind}`).toBe(true);
        expect(ramp.qStart).toBeLessThan(ramp.qParallel);
        expect(ramp.qNose).toBeGreaterThan(0);
        expect(ramp.qEnd).toBeGreaterThan(ramp.qNose);
      }
    }
    // Interchanges do not overlap one another.
    for (let i = 1; i < plans.length; i++) expect(plans[i]!.fromM).toBeGreaterThan(plans[i - 1]!.toM);
  });

  it('gives every crossroad bridge at least 5 m of clear height over the main line and keeps its piers and abutments off the pavement', () => {
    for (const plan of plans) {
      const { anchor, tile } = wholeTile(plan), x = plan.crossroad;
      expect(x.undersideY - x.highwayY, plan.spec.id).toBeGreaterThanOrEqual(5);
      expect(tile.structure.indices.length, plan.spec.id).toBeGreaterThan(0);
      let low = 0, over = 0;
      for (const [label, surface] of [['structure', tile.structure], ['road', tile.road]] as const) {
        const p = surface.positions;
        for (let i = 0; i < p.length; i += 3) {
          const wx = p[i]! + anchor.x, wy = p[i + 1]! + anchor.y, wz = p[i + 2]! + anchor.z;
          const near = route.project(wx, wz, x.s, 400);
          if (Math.abs(near.chainage - x.s) > x.halfPavedM + 6) continue;
          // Ramp pavement joins the outside shoulders on purpose; only travel lanes and the inside shoulders must stay clear.
          const bands = label === 'road' ? pavedBands(near.chainage).map(([a, b], k) => k === 0 ? [a, crossSection(near.sample.width).rightEdgeM] : [oppositeAt(route, near.chainage, near.sample.width).centreM - crossSection(near.sample.width).rightEdgeM, b]) : pavedBands(near.chainage);
          if (!bands.some(([a, b]) => near.lateral > a! + .05 && near.lateral < b! - .05)) continue;
          over++;
          const pavement = frameAt(route, near.chainage).y + ROAD_SURFACE_RISE_M;
          if (wy - pavement < 5) low++;
        }
      }
      expect(over, `${plan.spec.id} has a deck over the main line`).toBeGreaterThan(0);
      expect(low, `${plan.spec.id} vertices lower than 5 m over the main line`).toBe(0);
    }
  });

  it('builds every ramp as one continuous drivable ribbon from its taper to the crossroad, with gentle grades', () => {
    for (const plan of plans) {
      const { anchor, tile } = wholeTile(plan), sampler = new SurfaceSampler([tile.road], 16);
      for (const ramp of plan.ramps) {
        const name = `${plan.spec.id} ${ramp.spec.carriageway}-${ramp.spec.kind}`;
        let previous: [number, number, number] | null = null, holes = 0, worstGrade = 0, worstStep = 0;
        for (let q = ramp.qStart + .5; q <= ramp.qEnd; q += 1) {
          const row = rampRow(route, ramp, q, q < ramp.qNose);
          if (row.outside - row.inside < .8) continue;
          const point = rampPoint(row, (row.inside + row.outside) / 2);
          const h = sampler.sampleHeight(point[0] - anchor.x, point[2] - anchor.z);
          if (h === undefined) { holes++; continue; }
          worstStep = Math.max(worstStep, Math.abs(h + anchor.y - point[1]));
          if (previous) {
            const run = Math.hypot(point[0] - previous[0], point[2] - previous[2]);
            worstGrade = Math.max(worstGrade, Math.abs(point[1] - previous[1]) / run);
          }
          previous = point;
        }
        expect(holes, `${name} holes`).toBe(0);
        // The sampled pavement is the planned ramp (to within the overlap where the ramp meets the crossroad).
        expect(worstStep, `${name} surface`).toBeLessThan(.25);
        expect(worstGrade, `${name} grade`).toBeLessThan(.08);
        // The ramp's end meets the crossroad surface without a step.
        const end = rampRow(route, ramp, ramp.qEnd, false), centre = rampPoint(end, (end.laneIn + end.laneOut) / 2);
        const r = (centre[0] - plan.crossroad.ox) * plan.crossroad.nx + (centre[2] - plan.crossroad.oz) * plan.crossroad.nz;
        expect(Math.abs(centre[1] - (crossroadCentreY(plan, r) - .02 * plan.crossroad.halfPavedM)), `${name} terminal`).toBeLessThan(.15);
        expect(end.laneOut - end.laneIn, name).toBeCloseTo(RAMP_LANE_M, 1);
        // Before the gore the ramp lane runs beside the through lanes on the same pavement height.
        const start = rampRow(route, ramp, ramp.qStart + 1, true);
        expect(Math.abs(rampPoint(start, start.inside)[1] - start.edge.height), `${name} taper joins the shoulder`).toBeLessThan(.05);
      }
    }
  });

  it('opens the guardrail and edge line only where ramps leave or join, and keeps trees off ramps', () => {
    const openings = rampOpenings(route, plans), breaks = edgeLineBreaks(route, plans);
    expect(breaks).toHaveLength(plans.reduce((n, p) => n + p.ramps.length, 0));
    for (const plan of plans) for (const ramp of plan.ramps) {
      const side = ramp.spec.carriageway === 'with' ? 1 : 0;
      expect(openings.some(o => o.side === side && o.fromM <= ramp.spec.goreM && o.toM >= ramp.spec.goreM), `${plan.spec.id} opening`).toBe(true);
      const mid = rampRow(route, ramp, (ramp.qNose + ramp.qEnd) / 2, false), lateral = mid.edge.line + mid.edge.sign * (mid.laneIn + mid.laneOut) / 2;
      expect(onInterchangePavement(route, mid.s, lateral)).toBe(true);
      expect(insideInterchangeArea(route, mid.s, lateral, 4)).toBe(true);
    }
    // Far from any interchange nothing is opened or kept clear.
    const far = 27_000;
    expect(plans.every(p => far < p.fromM - 500 || far > p.toM + 500)).toBe(true);
    expect(openings.some(o => o.fromM <= far && o.toM >= far)).toBe(false);
    expect(insideInterchangeArea(route, far, 25)).toBe(false);
  });
});
