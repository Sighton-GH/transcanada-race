import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { WorldRoute, prepareHopeCorridor, type RoutePackage } from '../src/world/route';
import { HOPE_EASTBOUND_EXITS, chainageOfKm, exitListNumber, postedSpeedKmh, roadSignsFor, roadSignsIn, signSize } from '../src/world/road-signs';
import { interchangePlans, rampRow } from '../src/world/interchanges';
import { crossSection } from '../src/world/carriageway';

function hopeRoute(): WorldRoute {
  const data = JSON.parse(readFileSync('assets/geodata/hope-drive/world/route-b49a78331277f987.json', 'utf8')) as RoutePackage;
  const source = new WorldRoute(structuredClone(data));
  prepareHopeCorridor(data);
  return new WorldRoute(data, source);
}
const route = hopeRoute(), signs = roadSignsFor(route);

describe('Hope Highway 1 road signs', () => {
  it('maps exit-list kilometres onto route chainage at the shared structures', () => {
    // Ironworkers Memorial bridge and Port Mann bridge ends, as the route package draws them.
    expect(chainageOfKm(23.09)).toBeCloseTo(22865, 0);
    expect(chainageOfKm(46.91)).toBeCloseTo(46631, 0);
    // Surveyed interchanges sit within 250 m of where the list puts them.
    for (const plan of interchangePlans(route)) {
      const exit = HOPE_EASTBOUND_EXITS.find(e => e.exit === exitListNumber(plan.spec.exit));
      expect(exit, plan.spec.id).toBeDefined();
      expect(Math.abs(chainageOfKm(exit!.km) - plan.crossroad.s), plan.spec.id).toBeLessThan(250);
    }
  });

  it('signs every eastbound exit ahead of its gore, with an EXIT sign in each surveyed gore', () => {
    for (const exit of HOPE_EASTBOUND_EXITS) {
      const advance = signs.filter(s => s.art.kind === 'exit-advance' && s.art.exit === exit.exit);
      const direction = signs.find(s => s.art.kind === 'exit-direction' && s.art.exit === exit.exit);
      expect(advance.length, `exit ${exit.exit} advance`).toBeGreaterThan(0);
      expect(direction, `exit ${exit.exit} direction`).toBeDefined();
      for (const a of advance) expect(a.chainage).toBeLessThan(direction!.chainage);
    }
    for (const plan of interchangePlans(route)) {
      // Interchanges whose only exits are westbound (or that have no off-ramp) get no eastbound gore sign.
      if (!plan.ramps.some(r => r.spec.kind === 'off' && r.spec.carriageway === 'with')) continue;
      const gore = signs.find(s => s.art.kind === 'exit-gore' && s.art.exit === exitListNumber(plan.spec.exit));
      expect(gore, plan.spec.id).toBeDefined();
      // In the painted gore: clear of the through pavement and of the ramp pavement.
      const ramp = plan.ramps.find(r => r.spec.kind === 'off' && r.spec.carriageway === 'with')!;
      const row = rampRow(route, ramp, ramp.toward * (gore!.chainage - ramp.spec.goreM), false), w = gore!.lateral - row.edge.line;
      expect(w - gore!.widthM / 2, plan.spec.id).toBeGreaterThan(row.edge.paved - row.edge.line + .5);
      expect(w + gore!.widthM / 2, plan.spec.id).toBeLessThan(row.inside - .5);
    }
  });

  it('keeps ground signs off the pavement, overhead signs above it, and signs apart and off bridges', () => {
    let last = -Infinity;
    for (const s of signs) {
      const c = crossSection(route.sample(s.chainage).width);
      if (s.mount === 'ground' && s.art.kind !== 'exit-gore') expect(s.lateral - s.widthM / 2, s.id).toBeGreaterThan(c.pavedRightM + 2);
      if (s.mount === 'overhead') { expect(s.clearanceM).toBeGreaterThanOrEqual(5.4); expect(s.poleLateral!).toBeGreaterThan(c.pavedRightM); }
      if (s.art.kind !== 'exit-gore') {
        expect(route.sample(s.chainage).structure, s.id).toBe('road');
        expect(s.chainage - last, s.id).toBeGreaterThanOrEqual(25);
      }
      last = s.chainage;
    }
  });

  it('posts the sourced limits and starts each zone with a speed sign', () => {
    expect(postedSpeedKmh(18000)).toBe(80);
    expect(postedSpeedKmh(140000)).toBe(100);
    const speeds = signs.filter(s => s.art.kind === 'speed');
    for (const s of speeds) expect(s.art.kind === 'speed' && s.art.kmh).toBe(postedSpeedKmh(s.chainage));
    expect(speeds.length).toBeGreaterThan(20);
  });

  it('gives each streamed tile interval its own signs once', () => {
    const tiles = [[0, 50000], [50000, 120000], [120000, route.length + 1]] as const;
    expect(tiles.reduce((n, [a, b]) => n + roadSignsIn(route, a, b).length, 0)).toBe(signs.length);
  });

  it('sizes guide signs to their legends and keeps regulatory signs at freeway size', () => {
    expect(signSize({ kind: 'speed', kmh: 100 })).toEqual({ width: .9, height: 1.2 });
    const long = signSize({ kind: 'exit-advance', exit: '135', lines: ['Harrison Hot Springs'], distance: '1 km' });
    expect(long.width).toBeGreaterThan(5);
    expect(long.width).toBeLessThanOrEqual(7);
  });

  it('summary', () => {
    const byKind = new Map<string, number>();
    for (const s of signs) byKind.set(s.art.kind, (byKind.get(s.art.kind) ?? 0) + 1);
    console.log(signs.length, JSON.stringify([...byKind]));
  });
});

describe('road sign meshes', () => {
  it('turns faces toward approaching drivers, backs them with metal and stands posts on the ground', async () => {
    const { signTileMeshes } = await import('../src/world/road-sign-meshes');
    const { flatSurfaceNormals, visualIndices } = await import('../src/render/mesh-geometry');
    const tile = roadSignsIn(route, 100000, 104500);
    const anchor = route.sample(102000), groundY = (x: number, z: number) => route.project(x + anchor.x, z + anchor.z, 102000, 3000).sample.y - anchor.y - .5;
    const sampler = { sample: (x: number, z: number) => ({ height: groundY(x, z) }), sampleHeight: (x: number, z: number) => groundY(x, z) } as unknown as import('../src/world/surface-sampler').SurfaceSampler;
    const { faces, metal, placed, dropped } = signTileMeshes({ route, signs: tile, sampler, anchor: { x: anchor.x, y: anchor.y, z: anchor.z } });
    expect(placed).toBe(tile.length); expect(dropped).toBe(0);
    expect(faces.panels).toHaveLength(tile.length);
    const normals = flatSurfaceNormals(faces.positions, visualIndices(faces.indices));
    for (const panel of faces.panels) {
      const sign = tile.find(s => s.id === panel.id)!, f = route.sample(sign.chainage);
      const tx = Math.sin(f.heading), tz = Math.cos(f.heading), v = panel.firstVertex * 3;
      // Front points back down the road (rendered winding, as the solid streamed kinds draw it).
      expect(normals[v]! * -tx + normals[v + 2]! * -tz, panel.id).toBeGreaterThan(.95);
      // Bottom edge above the road by the sign's clearance.
      const bottom = Math.min(faces.positions[v + 1]!, faces.positions[v + 4]!) + anchor.y;
      expect(bottom - f.y, panel.id).toBeGreaterThan(sign.clearanceM - .5);
      // No metal comes nearer to the lettering than the panel's back, 3 cm behind it: a post in the face's own plane flickers through it.
      for (let i = 0; i < metal.positions.length; i += 3) {
        const dx = metal.positions[i]! - faces.positions[v]!, dy = metal.positions[i + 1]! - faces.positions[v + 1]!, dz = metal.positions[i + 2]! - faces.positions[v + 2]!;
        if (Math.hypot(dx, dz) < sign.widthM * 1.2 && dy > -8 && dy < sign.heightM + 1) expect(dx * tx + dz * tz, panel.id).toBeGreaterThan(.02);
      }
    }
    // uvs span the panel 0..1 so the renderer can map them onto a texture slot.
    expect(Math.max(...faces.uvs)).toBe(1); expect(Math.min(...faces.uvs)).toBe(0);
    // Metal reaches below the ground under every sign (posts or poles).
    expect(metal.indices.length).toBeGreaterThan(tile.length * 36);
    expect(Math.min(...Array.from(metal.positions).filter((_, i) => i % 3 === 1))).toBeLessThan(groundY(0, 0) + 1);
  });
});
