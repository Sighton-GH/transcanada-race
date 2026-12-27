import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { PhysicsWorld } from '../src/app/physics-world';
import { WorldStreamingPilot } from '../src/app/world-streaming-pilot';
import { createVehicleState, getVehicleDefinition } from '../src/vehicles';
import { BARRIER_MEDIAN_GAP_M, crossSection, oppositeCarriageway } from '../src/world/carriageway';
import { HOPE_HIGHWAY_1_CORRIDOR } from '../src/world/generated/hope-highway-1';
import { appendRailRun, CABLE_HEIGHTS_M, W_BEAM } from '../src/world/median-rails';
import { CONCRETE_MEDIAN_M, medianAt, medianProfile, NARROW_MEDIAN_M, oppositeAt, outsideOpenAt } from '../src/world/medians';
import { westboundProfile } from '../src/world/westbound';
import { loadWorld } from '../src/world/load-world';
import type { WorldRoute } from '../src/world/route';
import { loadJson, validateCorridor, type RouteFile } from '../scripts/corridor-sections.mjs';

const HOPE = HOPE_HIGHWAY_1_CORRIDOR.routeId;
const spec = loadJson('tools/corridor/hope-highway-1.json');
const routeFile = loadJson(spec.routeFile) as RouteFile;

describe('median sections of the Hope drive (tools/corridor/hope-highway-1.json)', () => {
  it('keeps the concrete barrier in Metro Vancouver, Surrey, Langley to 264 Street, Abbotsford and central Chilliwack', () => {
    for (const km of [2, 20, 30, 40, 45.5, 50, 58, 84, 92, 95, 116, 118, 119.5]) {
      const m = medianAt(HOPE, km * 1000);
      expect(m, `km ${km}`).toMatchObject({ kind: 'concrete-barrier', barrier: 'concrete', swaleDepthM: 0 });
      expect(m.gapM, `km ${km}`).toBeLessThan(CONCRETE_MEDIAN_M);
    }
    // In between, the map has the two roads far apart: open grass, and never a wall along it.
    for (const km of [10, 55, 60, 65, 70, 85, 90, 94]) {
      const m = medianAt(HOPE, km * 1000);
      expect(m, `km ${km}`).toMatchObject({ kind: 'grass', barrier: 'none' });
      expect(m.gapM, `km ${km}`).toBeGreaterThan(CONCRETE_MEDIAN_M);
    }
  });

  it('takes every width from the two mapped roads, and the barrier from the corridor file', () => {
    for (let s = 2500; s < 169000; s += 250) {
      const m = medianAt(HOPE, s), listed = medianProfile(HOPE_HIGHWAY_1_CORRIDOR, s);
      expect(m.gapM, `${s}`).toBe(westboundProfile(HOPE, s)!.gapM);
      if (m.gapM < NARROW_MEDIAN_M) expect(m.barrier, `${s}`).toBe('concrete');
      else if (listed.kind === 'grass' && listed.gapM === 14) expect(m.barrier, `${s}`).toBe(listed.barrier);
    }
  });

  it('gives the Fraser Valley a sunken grass median: Aldergrove, Sumas Prairie to Hope', () => {
    for (const km of [75, 98, 100, 106, 136, 140, 150, 160, 167]) {
      const m = medianAt(HOPE, km * 1000);
      expect(m.gapM, `km ${km}`).toBeGreaterThanOrEqual(10);
      expect(m.swaleDepthM, `km ${km}`).toBeGreaterThan(.5);
    }
    // Narrower on the map between these, but still grass.
    for (const km of [75, 80, 98, 100, 110, 114, 121, 125, 140, 150, 160, 167]) {
      const m = medianAt(HOPE, km * 1000);
      expect(m.kind, `km ${km}`).toBe('grass');
      expect(m.swaleDepthM, `km ${km}`).toBeGreaterThan(.15);
      expect(m.barrier, `km ${km}`).not.toBe('concrete');
    }
    // Cable barrier where it was reported (east of Young Road to Annis Road) and on to Bridal Falls.
    for (const km of [121, 123, 126, 128.5, 135]) expect(medianAt(HOPE, km * 1000).barrier, `km ${km}`).toBe('cable');
    for (const km of [80, 100, 110, 145, 160]) expect(medianAt(HOPE, km * 1000).barrier, `km ${km}`).toBe('none');
  });

  it('gives every section a place, evidence and a modelled or checked status', () => {
    const sections = HOPE_HIGHWAY_1_CORRIDOR.medianSections ?? [];
    expect(sections.length).toBeGreaterThanOrEqual(4);
    for (const s of [...sections, ...(HOPE_HIGHWAY_1_CORRIDOR.roadsideSections ?? [])]) {
      expect(s.place.length).toBeGreaterThan(5);
      expect(s.evidence.length).toBeGreaterThan(40);
      expect(['modelled', 'checked']).toContain(s.status);
    }
  });

  const listed = (s: number) => medianProfile(HOPE_HIGHWAY_1_CORRIDOR, s);
  it('eases the other carriageway out and back over the taper, with no step', () => {
    const taper = HOPE_HIGHWAY_1_CORRIDOR.medianTaperM!;
    let previous = listed(0).gapM, widest = 0;
    for (let s = 0; s < 171000; s += 5) {
      const gap = listed(s).gapM;
      widest = Math.max(widest, Math.abs(gap - previous));
      previous = gap;
    }
    // 12.9 m over a 300 m taper: at most about 0.33 m sideways per 5 m (1:15), never a jump.
    expect(widest).toBeLessThan(5 * 1.6 * (14 - BARRIER_MEDIAN_GAP_M) / taper);
    expect(listed(73900 - taper).gapM).toBe(BARRIER_MEDIAN_GAP_M);
    expect(listed(73900).gapM).toBeCloseTo(14, 6);
    // Touching sections (cable barrier starts at Young Road) keep the full width across the join.
    for (const s of [138300, 138400, 138500]) expect(listed(s).gapM, `${s}`).toBeCloseTo(14, 6);
  });

  it('draws the narrowing median as the concrete barrier, never a gap without one', () => {
    for (let s = 73500; s <= 73900; s += 10) {
      const m = listed(s);
      if (m.gapM < NARROW_MEDIAN_M) expect(m.barrier).toBe('concrete');
      else expect(m.swaleDepthM).toBeGreaterThan(0);
    }
  });

  it('moves the other carriageway out by the median width', () => {
    const w = 9.2, c = crossSection(w);
    expect(oppositeCarriageway(w).pavedInnerM).toBeCloseTo(c.pavedLeftM - BARRIER_MEDIAN_GAP_M, 9);
    const o = oppositeAt({ id: HOPE }, 125000, w);
    expect(c.pavedLeftM - o.pavedInnerM).toBeCloseTo(westboundProfile(HOPE, 125000, w)!.gapM, 6);
    const own = crossSection(westboundProfile(HOPE, 125000, w)!.width);
    expect(o.pavedInnerM - o.pavedOuterM).toBeCloseTo(own.pavedRightM - own.pavedLeftM, 9);
    // Other routes keep the barrier.
    expect(medianAt('some-other-route', 125000).gapM).toBe(BARRIER_MEDIAN_GAP_M);
  });

  it('marks the farm stretches open (no roadside guardrail except on bridges)', () => {
    for (const km of [78, 100, 110, 125, 130]) expect(outsideOpenAt(HOPE, km * 1000), `km ${km}`).toBe(true);
    for (const km of [5, 30, 60, 90, 150, 165]) expect(outsideOpenAt(HOPE, km * 1000), `km ${km}`).toBe(false);
  });
});

describe('median section validation (scripts/corridor-sections.mjs)', () => {
  const variant = (change: (s: typeof spec) => void) => { const copy = structuredClone(spec); change(copy); return validateCorridor(copy, routeFile); };
  it('accepts the corridor file', () => expect(validateCorridor(spec, routeFile)).toEqual([]));
  it('refuses widths outside a kind\'s range and barriers on the wrong kind', () => {
    expect(variant(s => { s.medianSections[0].widthM = 2; }).join()).toMatch(/widthM must be 4 to 40/);
    expect(variant(s => { s.medianSections[0].barrier = 'concrete'; }).join()).toMatch(/barrier must be one of none, cable/);
    expect(variant(s => { s.medianSections[0].kind = 'w-beam'; }).join()).toMatch(/barrier must be left out/);
    expect(variant(s => { s.medianSections[0].kind = 'hedge'; }).join()).toMatch(/kind must be one of/);
  });
  it('refuses a taper that runs into an interchange, a bridge or the next section', () => {
    // 264 Street interchange reaches 73502 m.
    expect(variant(s => { s.medianSections[0].fromM = 73600; }).join()).toMatch(/overlaps interchange exit-73-264-street/);
    // Bridge at 78603-78640 m.
    expect(variant(s => { s.medianSections[0].toM = 78500; }).join()).toMatch(/runs onto a bridge or tunnel/);
    expect(variant(s => { s.medianSections[2].fromM = 115100; }).join()).toMatch(/within two median tapers/);
    expect(variant(s => { s.medianSections[3].widthM = 12; }).join()).toMatch(/touches the previous section with another width/);
    expect(variant(s => { delete s.medianSections[0].evidence; }).join()).toMatch(/evidence is required/);
  });
  it('refuses unknown roadside kinds and overlapping roadside sections', () => {
    expect(variant(s => { s.roadsideSections[0].outside = 'wall'; }).join()).toMatch(/outside must be one of open/);
    expect(variant(s => { s.roadsideSections[1].fromM = 80000; }).join()).toMatch(/roadsideSections\[1\] overlaps/);
  });
  it('profiles a w-beam median like a grass one, with the rail down the middle', () => {
    const corridor = { routeId: 'x', medianTaperM: 200, medianSections: [{ fromM: 1000, toM: 2000, kind: 'w-beam' as const, widthM: 6, place: 'p', evidence: 'e', status: 'modelled' as const }] };
    expect(medianProfile(corridor, 1500)).toMatchObject({ kind: 'w-beam', barrier: 'w-beam', gapM: 6 });
    expect(medianProfile(corridor, 500)).toMatchObject({ kind: 'concrete-barrier', gapM: BARRIER_MEDIAN_GAP_M });
  });
});

describe('median rails (src/world/median-rails.ts)', () => {
  const rows = Array.from({ length: 6 }, (_, i) => ({ chainage: i * 10, base: [0, 1, i * 10] as const, across: [1, 0] as const }));
  for (const kind of ['cable', 'w-beam'] as const) it(`builds a ${kind} barrier at its real height, on posts`, () => {
    const p: number[] = [], u: number[] = [], i: number[] = [];
    appendRailRun(kind, rows, p, u, i);
    expect(i.length).toBeGreaterThan(0);
    expect(u.length).toBe(p.length / 3 * 2);
    expect(Math.max(...i)).toBe(p.length / 3 - 1);
    const ys = p.filter((_, k) => k % 3 === 1).map(y => y - 1), xs = p.filter((_, k) => k % 3 === 0);
    expect(Math.min(...ys)).toBeCloseTo(-.3, 6); // posts set into the ground
    expect(Math.max(...ys)).toBeLessThanOrEqual(kind === 'cable' ? .9 : W_BEAM.topM + 1e-6);
    // Narrow: a cable line under 10 cm across, a double W-beam under 60 cm.
    expect(Math.max(...xs) - Math.min(...xs)).toBeLessThan(kind === 'cable' ? .1 : .6);
    if (kind === 'cable') for (const h of CABLE_HEIGHTS_M) expect(ys.some(y => Math.abs(y - h) < .03)).toBe(true);
  });
});

describe('graded Fraser Valley corridor (streamed Hope tiles)', () => {
  const folder = 'assets/geodata/hope-drive/world';
  interface Captured { kind: string; positions: Float32Array; indices: Uint32Array; anchor: { x: number; y: number; z: number } }
  const captured: Captured[] = [];
  let route: WorldRoute, pilot: WorldStreamingPilot;
  beforeAll(async () => {
    const fetcher: typeof fetch = async input => {
      const path = String(input);
      if (!/^\/world\/[a-zA-Z0-9_./-]+$/.test(path) || path.includes('..')) throw new Error('Unexpected world URL');
      return new Response(Uint8Array.from(readFileSync(join(folder, path.slice('/world/'.length)))));
    };
    vi.stubGlobal('fetch', fetcher);
    const world = await loadWorld(fetcher, 'hope-preview');
    route = world.route;
    const start = route.sample(0), vehicle = createVehicleState(getVehicleDefinition('atlas-v16'), { x: start.x, y: start.y + 1, z: start.z });
    const physics = await PhysicsWorld.create(null, null, vehicle);
    pilot = await WorldStreamingPilot.install(route, world.manifest.route.sha256, world.manifest.terrain!.sha256, physics, {
      useStreamedSurfaces() {},
      installStreamedSurface(_id, kind, mesh, _uvs, anchor) {
        captured.push({ kind, positions: Float32Array.from(mesh.positions), indices: Uint32Array.from(mesh.indices), anchor: { x: anchor?.x ?? 0, y: anchor?.y ?? 0, z: anchor?.z ?? 0 } });
        return () => {};
      },
    }, new AbortController().signal, undefined, 'handoff', world.chapterIndex, { waterLevelLocal: world.terrain.waterLevelLocal });
    for (const s of [100000, 106300, 125000, 136000]) {
      pilot.resetCoverage();
      expect((await pilot.prepareCoverage({ chainage: s, velocityMps: 0, latencySeconds: 0, brakingDecelerationMps2: 6 })).ready).toBe(true);
    }
  }, 300_000);
  afterAll(() => { pilot?.dispose(); vi.unstubAllGlobals(); });

  /** Every vertex of a surface kind near a chainage, as route chainage, lateral offset and height above the route. */
  const vertices = (kind: string, from: number, to: number) => {
    const out: Array<{ chainage: number; lateral: number; dy: number; bridge: boolean }> = [];
    for (const s of captured.filter(c => c.kind === kind)) for (let i = 0; i < s.positions.length; i += 3) {
      const x = s.positions[i]! + s.anchor.x, y = s.positions[i + 1]! + s.anchor.y, z = s.positions[i + 2]! + s.anchor.z;
      const p = route.project(x, z, (from + to) / 2, (to - from) / 2 + 200);
      if (p.chainage < from || p.chainage > to || p.distance > 80) continue;
      out.push({ chainage: p.chainage, lateral: p.lateral, dy: y - p.sample.y, bridge: p.sample.structure === 'bridge' });
    }
    return out;
  };

  it('has no concrete wall beside the road on the Sumas Prairie and Rosedale farm stretches, except bridge parapets', () => {
    for (const [from, to] of [[97000, 114000], [121000, 127000]] as const) {
      const outside = vertices('barrier', from, to).filter(v => v.lateral > 0);
      // Parapets end at the bridge ends; allow one row's length past them.
      expect(outside.filter(v => !v.bridge && !outside.some(b => b.bridge && Math.abs(b.chainage - v.chainage) < 15)).length, `${from}-${to}`).toBe(0);
    }
  });

  it('has no concrete median barrier in the grass median, only on twin bridges', () => {
    const median = [...vertices('barrier', 97000, 114000), ...vertices('barrier', 121000, 127000)].filter(v => v.lateral < 0);
    const offBridge = median.filter(v => !v.bridge && !median.some(b => b.bridge && Math.abs(b.chainage - v.chainage) < 15));
    expect(offBridge.length).toBe(0);
    // The Vedder Canal bridges stand apart: parapets on both inside edges.
    const vedder = median.filter(v => v.chainage > 106250 && v.chainage < 106330);
    expect(vedder.some(v => v.lateral > -8)).toBe(true);
    expect(vedder.some(v => v.lateral < -16)).toBe(true);
  });

  it('sinks a grass swale between the carriageways and puts the cable barrier in it', () => {
    const at = 136000, s = route.sample(at), c = crossSection(s.width), o = oppositeAt(route, at, s.width);
    const middle = (c.pavedLeftM + o.pavedInnerM) / 2;
    const ground = vertices('terrain', at - 60, at + 60).filter(v => Math.abs(v.lateral - middle) < 1.5);
    expect(ground.length).toBeGreaterThan(5);
    const verge = vertices('shoulder', at - 60, at + 60).filter(v => Math.abs(v.lateral - (c.vergeLeftM)) < .2);
    const vergeY = verge.reduce((sum, v) => sum + v.dy, 0) / verge.length;
    // The swale's lowest line is about 0.9 m below the verges.
    expect(Math.min(...ground.map(v => v.dy))).toBeLessThan(vergeY - .7);
    const rail = vertices('rail', at - 60, at + 60);
    expect(rail.length).toBeGreaterThan(50);
    // The two roads drift apart slowly here, so the middle is measured at each post.
    const middleAt = (s: number) => (c.pavedLeftM + oppositeAt(route, s, route.sample(s).width).pavedInnerM) / 2;
    for (const v of rail) expect(Math.abs(v.lateral - middleAt(v.chainage))).toBeLessThan(.2);
    expect(vertices('rail', 99000, 101000).length).toBe(0);
    // The other direction's lanes lie beyond the grass.
    const roads = vertices('road', at - 60, at + 60);
    for (const edge of [o.pavedInnerM, o.pavedOuterM]) expect(roads.some(v => Math.abs(v.lateral - edge) < .5)).toBe(true);
    expect(roads.some(v => v.lateral < c.pavedLeftM - 1 && v.lateral > o.pavedInnerM + 1)).toBe(false);
  });
});
