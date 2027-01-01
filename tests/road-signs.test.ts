import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { WorldRoute, prepareHopeCorridor, easeCorridor, type RoutePackage } from '../src/world/route';
import { HIGHWAY_1_SIGNS } from '../src/world/generated/highway-1-signs';
import { HOPE_EASTBOUND_EXITS, HOPE_SPEED_ZONES, chainageOfKm, exitListNumber, postedSpeedKmh, roadSignsFor, roadSignsIn, signSize, section, SIGN_EDGE_CLEARANCE_M } from '../src/world/road-signs';
import { interchangePlans, rampRow } from '../src/world/interchanges';
import { crossSection } from '../src/world/carriageway';

function hopeRoute(eased = false): WorldRoute {
  const data = JSON.parse(readFileSync('assets/geodata/hope-drive/world/route-b49a78331277f987.json', 'utf8')) as RoutePackage;
  const source = new WorldRoute(structuredClone(data));
  prepareHopeCorridor(data);
  if(eased)easeCorridor(data);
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
    // "25-26" and "23A" sign exits 25, 26 and 23.
    const names = (label: string) => label.split('-').map(exitListNumber);
    for (const exit of HOPE_EASTBOUND_EXITS) {
      const mine = (kind: string) => signs.filter(s => s.art.kind === kind && names((s.art as { exit: string }).exit).includes(exit.exit)), advance = mine('exit-advance'), direction = mine('exit-direction');
      expect(advance.length, `exit ${exit.exit} advance`).toBeGreaterThan(0);
      expect(direction.length, `exit ${exit.exit} direction`).toBeGreaterThan(0);
      for (const a of advance) expect(a.chainage, `exit ${exit.exit}`).toBeLessThan(Math.max(...direction.map(d => d.chainage)));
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
    const last = new Map<string, number>();
    for (const s of signs) {
      const c = crossSection(route.sample(s.chainage).width), gore = s.art.kind === 'exit-gore';
      const median = section(route, s.chainage).median;
      const naturalMedian = s.mount === 'ground' && !gore && !s.onPavement && !!median && median.gap > 36 && s.lateral < c.pavedLeftM;
      if (naturalMedian) {
        expect(c.pavedLeftM - (s.lateral + s.widthM / 2), s.id).toBeGreaterThan(2);
        expect(s.lateral - s.widthM / 2, s.id).toBeGreaterThan(median!.centre - median!.gap / 2 + 2);
      } else if (s.mount === 'ground' && !gore && !s.onPavement) expect(s.lateral - s.widthM / 2, s.id).toBeGreaterThan(c.pavedRightM + 2);
      if (s.mount === 'overhead') { expect(s.clearanceM).toBeGreaterThanOrEqual(5.4); if (!s.shared) expect(s.poles!.length, s.id).toBeGreaterThan(0); }
      // A pole never stands on the lanes or the outside shoulder.
      for (const pole of s.poles ?? []) expect(pole > c.pavedRightM || pole < c.pavedLeftM, s.id).toBe(true);
      if (gore || s.shared) continue;
      // Only a gantry across the lanes stands on a bridge, as the Ironworkers bridge has two.
      expect(['road', ...(s.poles?.length === 2 ? ['bridge'] : [])], s.id).toContain(route.sample(s.chainage).structure);
      const row = `${s.mount}${s.onPavement || naturalMedian ? '-median' : ''}${s.art.kind === 'km-post' ? '-km' : ''}`;
      expect(s.chainage - (last.get(row) ?? -Infinity), s.id).toBeGreaterThanOrEqual(18);
      last.set(row, s.chainage);
    }
  });

  it('keeps the inventory\'s signs where BC has them, on every section', () => {
    for (const [id, data] of Object.entries(HIGHWAY_1_SIGNS)) expect(data.signs.every((s, i) => s.faces.length > 0 && (!i || s.s >= data.signs[i - 1]!.s)), id).toBe(true);
    const wanted = HIGHWAY_1_SIGNS[route.id]!.signs.filter(s => s.faces[0]!.kind !== 'exit-gore'), sourced = signs.filter(s => s.id.startsWith('sign-') && !s.shared);
    // One may find no room between a bridge and a ramp; none moves further than 420 m.
    expect(new Set(sourced.map(s => s.id.replace(/-[mw]$/, ''))).size).toBeGreaterThanOrEqual(wanted.length - 1);
    for (const s of sourced) expect(Math.abs(s.chainage - Number(s.id.split('-')[1])), s.id).toBeLessThanOrEqual(421);
    const near = sourced.filter(s => Math.abs(s.chainage - Number(s.id.split('-')[1])) <= 60).length;
    expect(near / sourced.length).toBeGreaterThan(.9);
  });

  it('posts the sourced limits and starts each zone with a speed sign', () => {
    expect(postedSpeedKmh(3000)).toBe(80);
    expect(postedSpeedKmh(8000)).toBe(90);
    expect(postedSpeedKmh(18000)).toBe(80);
    expect(postedSpeedKmh(140000)).toBe(100);
    const speeds = signs.filter(s => s.art.kind === 'speed');
    // A sign stands within its own zone, or up to 300 m from where the zone starts.
    for (const s of speeds) expect([-300, 0, 300].map(d => postedSpeedKmh(s.chainage + d)), s.id).toContain((s.art as { kmh: number }).kmh);
    for (const [from, kmh] of HOPE_SPEED_ZONES) expect(speeds.some(s => Math.abs(s.chainage - from) <= 400 && (s.art as { kmh: number }).kmh === kmh), String(from)).toBe(true);
    expect(speeds.length).toBeGreaterThan(20);
  });

  it('marks the HOV lane from the median', () => {
    const hov = signs.filter(s => s.art.kind === 'hov' || s.art.kind === 'hov-exit');
    expect(hov.length).toBeGreaterThan(25);
    for (const s of hov) expect(s.lateral, s.id).toBeLessThan(crossSection(route.sample(s.chainage).width).laneCentresM.at(-1)! + 2);
    expect(hov.map(s => (s.art as { exit?: string }).exit).filter(Boolean)).toEqual(expect.arrayContaining(['49', '59']));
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

  it('stands every kind of sign along the section, the common ones often', () => {
    const byKind = new Map<string, number>();
    for (const s of signs) byKind.set(s.art.kind, (byKind.get(s.art.kind) ?? 0) + 1);
    for (const kind of ['speed', 'panel', 'exit-direction', 'warning', 'plate', 'exit-advance', 'exit-gore', 'km-post', 'vms', 'community', 'next-exits', 'hov', 'hov-exit', 'destinations', 'route-marker', 'variable-speed']) expect(byKind.get(kind), kind).toBeGreaterThan(5);
    expect(byKind.get('exit-gore')).toBeGreaterThan(80); expect(signs.length).toBeGreaterThan(400);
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
      // Front points back down the road, or up it for the other direction's signs (rendered winding, as the solid streamed kinds draw it).
      expect((normals[v]! * -tx + normals[v + 2]! * -tz) * (sign.against ? -1 : 1), panel.id).toBeGreaterThan(.95);
      // Bottom edge above the road by the sign's clearance.
      const bottom = Math.min(faces.positions[v + 1]!, faces.positions[v + 4]!) + anchor.y;
      expect(bottom - f.y, panel.id).toBeGreaterThan(sign.clearanceM - .5);
      // No metal comes nearer to the lettering than the panel's back, 3 cm behind it: a post in the face's own plane flickers through it.
      for (let i = 0; i < metal.positions.length; i += 3) {
        const dx = metal.positions[i]! - faces.positions[v]!, dy = metal.positions[i + 1]! - faces.positions[v + 1]!, dz = metal.positions[i + 2]! - faces.positions[v + 2]!;
        if (Math.hypot(dx, dz) < sign.widthM * 1.2 && dy > -8 && dy < sign.heightM + 1) expect((dx * tx + dz * tz) * (sign.against ? -1 : 1), panel.id).toBeGreaterThan(.02);
      }
    }
    // uvs span the panel 0..1 so the renderer can map them onto a texture slot.
    expect(Math.max(...faces.uvs)).toBe(1); expect(Math.min(...faces.uvs)).toBe(0);
    // Metal reaches below the ground under every sign (posts or poles).
    expect(metal.indices.length).toBeGreaterThan(tile.length * 36);
    expect(Math.min(...Array.from(metal.positions).filter((_, i) => i % 3 === 1))).toBeLessThan(groundY(0, 0) + 1);
  });
});

it('grounds the mapped Herrling Island direction sign in the natural land between the separated roads', async () => {
  const {landBetween}=await import('../src/world/medians');
  const {signTileMeshes}=await import('../src/world/road-sign-meshes');
  // Legacy cached centre placement: retain coverage of the ground-height
  // correction, independently of the newer roadside placement.
  const current=signs.find(s=>s.id==='sign-145153-206')!;
  expect(current).toBeDefined();
  const median=section(route,current.chainage).median!;
  const sign={...current,lateral:median.centre,onPavement:true};
  const anchor=route.sample(sign.chainage), gap=landBetween(route,sign.chainage,anchor.width);
  expect(gap).toBeDefined();
  expect(-sign.lateral).toBeGreaterThan(gap![0]);expect(-sign.lateral).toBeLessThan(gap![1]);
  const ground=-8;
  const sampler={sample:()=>({height:ground})} as unknown as import('../src/world/surface-sampler').SurfaceSampler;
  const {metal,faces,placed}=signTileMeshes({route,signs:[sign],anchor,sampler});
  expect(placed).toBe(1);expect(metal.frames).toHaveLength(1);
  const min=Math.min(...Array.from(metal.positions).filter((_,i)=>i%3===1));
  expect(min).toBeCloseTo(ground-.6,4);
  // A grade-mounted sign sits at its own ground clearance, not a floating highway deck.
  expect(Math.min(...Array.from(faces.positions).filter((_,i)=>i%3===1))).toBeCloseTo(ground+sign.clearanceM,4);
});


it('keeps the actual wide-median speed and Herrling direction signs beside the lanes they face',()=>{
  const route=hopeRoute(true),signs=roadSignsFor(route);
  for(const id of ['sign-96100-154-m','sign-145153-206']){
    const sign=signs.find(s=>s.id===id)!;
    expect(sign).toBeDefined();
    const c=crossSection(route.sample(sign.chainage).width);
    const median=section(route,sign.chainage).median!;
    expect(median.gap).toBeGreaterThan(36);
    expect(sign.chainage).toBe(Number(id.split('-')[1]));
    expect(sign.mount).toBe('ground');expect(sign.onPavement).toBeFalsy();
    expect(c.pavedLeftM-sign.lateral-sign.widthM/2).toBeCloseTo(SIGN_EDGE_CLEARANCE_M,2);
    expect(sign.lateral-sign.widthM/2).toBeGreaterThan(median.centre-median.gap/2+2);
  }
});
