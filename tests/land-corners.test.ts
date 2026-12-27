import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { Scene } from '@babylonjs/core/scene';
import { afterAll, describe, expect, it } from 'vitest';
import { COVER_SHARE, keepSquare, LandCorners } from '../src/render/land-corners';
import { mapLevels } from '../src/world/land-map';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { waterOn } from '../src/render/look/water';

const engine = new NullEngine(), scene = new Scene(engine);
afterAll(() => { scene.dispose(); engine.dispose(); });
/** One square, green on the left, water on the right half, with a shore down its middle. */
const painted = () => {
  const px = 256, colour = new Uint8Array(px * px * 4), detail = new Uint8Array(px * px * 4);
  for (let r = 0; r < px; r++) for (let q = 0; q < px; q++) { const o = (r * px + q) * 4; colour.set([80, 120, 60, 255], o); detail[o + 1] = Math.max(0, Math.min(255, 127.5 + (q + .5 - px / 2) * 4 / 8 * 127.5)); }
  return { colour: mapLevels(colour, px), detail: mapLevels(detail, px) };
};
const ground = (places: readonly (readonly [number, number])[], section = 1) => {
  const mesh = new Mesh('ground', scene), data = new VertexData(), coords = new Float32Array(places.flatMap(([x, z]) => [x, z, section]));
  data.positions = places.flatMap(([x, z]) => [x * 1024, 0, z * 1024]); data.normals = places.flatMap(() => [0, 1, 0]); data.indices = [0, 1, 2]; data.applyToMesh(mesh); return { mesh, coords };
};
const tints = (corners: LandCorners) => [...(corners as unknown as { grounds: Set<{ tint: Uint8Array | null }> }).grounds].map(g => g.tint);

describe('the land on the Minimum level', () => {
  const at = (section: number, i: number, j: number, coarse: boolean) => !coarse && section === 1 && i === 0 && j === 0 ? 1 : 0;
  it('gives each corner the colour of the land under it and its distance to the shore', () => {
    const corners = new LandCorners({ coarse: 4, at }), { mesh, coords } = ground([[.2, .5], [.8, .5], [1.5, .5]]);
    corners.use(true); corners.add(mesh, coords); corners.square(0, 1, 0, 0, 1, keepSquare(painted(), 1, true, 1)); corners.step();
    const [tint] = tints(corners); expect(corners.pending).toBe(0);
    expect(tint![1]! / 255).toBeCloseTo(((80 * .3 + 120 * .59 + 60 * .11) * .14 + 120 * .86) / 255, 2);
    expect(tint![3]).toBe(Math.floor(255 * COVER_SHARE)); expect(tint![7]).toBe(255);
    // No square over the third corner: nothing of the map covers it, and no water.
    expect(tint![11]).toBe(0); expect(corners.tintAt(1, 1.5, .5)).toBeNull();
    expect(corners.tintAt(1, .2, .5)![1]).toBeCloseTo(tint![1]! / 255, 2);
  });
  it('gives a bank that is hardly painted the colour of plain ground, not that of the noise in the paint', () => {
    const px = 256, colour = new Uint8Array(px * px * 4), detail = new Uint8Array(px * px * 4);
    for (let r = 0; r < px; r++) for (let q = 0; q < px; q++) { const o = (r * px + q) * 4; colour.set([0, 3, 2, 3], o); detail[o + 1] = Math.max(0, Math.min(255, 127.5 + (q + .5 - px / 2) * 4 / 8 * 127.5)); }
    const faint = { colour: mapLevels(colour, px), detail: mapLevels(detail, px) }, corners = new LandCorners({ coarse: 4, at }), { mesh, coords } = ground([[.2, .5], [.496, .5], [.3, .5]]);
    corners.use(true); corners.add(mesh, coords); corners.square(0, 1, 0, 0, 1, keepSquare(faint, 1, true, 1)); corners.step();
    const [tint] = tints(corners); expect(tint![7]).toBeGreaterThan(255 * COVER_SHARE);
    for (const o of [0, 4]) { expect(tint![o]).toBeGreaterThan(90); expect(Math.abs(tint![o]! - tint![o + 1]!)).toBeLessThan(20); expect(tint![o + 2]).toBeLessThan(tint![o + 1]!); }
  });
  it('draws water only on the pieces of ground that hold some', () => {
    const corners = new LandCorners({ coarse: 4, at }), material = new StandardMaterial('least', scene); waterOn(scene, 'corner', material);
    const plugin = material.pluginManager!.getPlugin('Water-corner')!, wet = (mesh: Mesh) => { const defines = { WATER_HERE: true }; plugin.prepareDefines(defines as never, scene, mesh); return defines.WATER_HERE; };
    const dry = ground([[.1, .5], [.2, .5], [.3, .5]]), shore = ground([[.3, .5], [.4, .5], [.6, .5]]);
    corners.use(true); for (const g of [dry, shore]) corners.add(g.mesh, g.coords); corners.square(0, 1, 0, 0, 1, keepSquare(painted(), 1, true, 1)); corners.step(); corners.step();
    expect([wet(dry.mesh), wet(shore.mesh)]).toEqual([false, true]);
    corners.square(0, 1, 0, 0, 1, null); corners.step(); corners.step(); expect(wet(shore.mesh)).toBe(false); material.dispose();
  });
  it('works only at that level, a few corners a frame, and again when a square is painted anew', () => {
    const corners = new LandCorners({ coarse: 4, at }), many = ground(Array.from({ length: 5000 }, (_, k) => [k / 5000, .5] as const)); let now = 0;
    corners.add(many.mesh, many.coords); corners.step(); expect(tints(corners)[0]).toBeNull();
    corners.use(true); corners.step(() => now += .4); expect(corners.pending).toBe(1);
    for (let k = 0; k < 20; k++) corners.step(() => now += .4); expect(corners.pending).toBe(0);
    corners.square(0, 1, 0, 0, 1, null); expect(corners.pending).toBe(1); corners.square(0, 1, 5, 5, 1, null); expect(corners.pending).toBe(1);
    many.mesh.dispose(); expect(corners.pending).toBe(0); expect(tints(corners)).toHaveLength(0);
  });
  it('does not let repeated painting hold up a neighbouring mesh or lose track of work', () => {
    const corners = new LandCorners({ coarse: 4, at });
    const many = ground(Array.from({ length: 5000 }, () => [.25, .5] as const));
    const next = ground([[2, 2], [2, 3], [3, 2]]);
    const work = corners as unknown as { left: number };
    corners.use(true);
    corners.add(many.mesh, many.coords);
    corners.add(next.mesh, next.coords);
    let now = 0;
    corners.step(() => ++now);
    expect(work.left).toBeLessThan(5003);
    corners.square(0, 1, 0, 0, 1, null);
    expect(work.left).toBe(5003);
    corners.step(() => ++now);
    expect(corners.pending).toBe(1);
    expect(work.left).toBe(5000);
    many.mesh.dispose();
    expect(work.left).toBe(0);
    next.mesh.dispose();
  });
});

it('prepares wet and dry shore draws without changing or disposing the driving geometry',async()=>{
 const {rehearseGround}=await import('../src/render/prepare-passes');
 const material=new StandardMaterial('shore',scene);waterOn(scene,'corner',material);
 const {mesh}=ground([[.1,.2],[.3,.4],[.6,.7]]);mesh.material=material;
 const before=scene.meshes.length,release=rehearseGround(scene,material);
 const probes=scene.meshes.slice(before).filter(m=>m.name==='shore-rehearsal'&&m.material===material);
 const plugin=material.pluginManager!.getPlugin('Water-corner')!;
 expect(probes.map(probe=>{
  const defines={WATER_HERE:false};plugin.prepareDefines(defines as never,scene,probe);
  return defines.WATER_HERE;
 })).toEqual([false,true]);
 expect(scene.meshes.at(-1)?.metadata.farOccluder).toBe(true);
 release();expect(scene.meshes).toHaveLength(before);expect(mesh.getTotalVertices()).toBe(3);
 mesh.dispose();material.dispose();
});
