/** Roadworks and crash scenes as drawn (D42, G12, G13, G15, G29). Shaders are not run here (NullEngine). */
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { lampLevel, palettePixels, RoadScenesVisual, type SceneCar, type SceneView } from '../src/render/road-scenes';
import { PALETTE_COLUMNS, PALETTE_ROWS, Shapes, SWATCHES, SWATCH_NAMES, swatchUv, type LampPattern } from '../src/render/scene-shapes';
import { FACE_COLUMNS, FACE_NAMES, FACE_ROWS, faceRect } from '../src/render/scene-sign-faces';
import { PLAIN_UV, wearPixels } from '../src/render/scene-wear';
import { loadRaceWorld } from '../src/world/race-world';
import { sceneLayout, solidHalfM, type WreckHit } from '../src/world/road-scene-layout';
import { newScenePlan, roadScenes, roadSpot } from '../src/world/road-scenes';
import type { WorldRoute } from '../src/world/route';
import { raceWorldFetch } from './support/race-world-fetch';
import { buildModel as build, MODELS, modelName as name } from './support/road-scene-models';


describe('the models', () => {
  it.each(MODELS.map(m => [name(m), m] as const))('%s is whole at every level', (_, model) => {
    let before = 0;
    for (const detail of [0, 1, 2]) {
      const s = build(model, detail), n = s.positions.length / 3; expect(n).toBeGreaterThan(0); expect(s.normals.length).toBe(n * 3); expect(s.uvs.length).toBe(n * 2); expect(s.wear.length).toBe(n * 2); expect(s.colors.length).toBe(n * 4);
      for (const list of [s.positions, s.normals, s.uvs, s.wear, s.colors]) expect(list.every(Number.isFinite)).toBe(true);
      for (const i of [...s.indices, ...s.coarse]) if (i < 0 || i >= n) throw new Error('index out of range');
      expect(s.triangles).toBeGreaterThanOrEqual(before * .999); before = s.triangles; expect(s.triangles).toBeLessThan([5200, 20_000, 60_000][detail]!);
      let low = Infinity, high = -Infinity, wide = 0, long = 0; for (let i = 0; i < n; i++) { low = Math.min(low, s.positions[i * 3 + 1]!); high = Math.max(high, s.positions[i * 3 + 1]!); wide = Math.max(wide, Math.abs(s.positions[i * 3]!)); long = Math.max(long, Math.abs(s.positions[i * 3 + 2]!)); }
      // On the ground: neither floating nor sunk (a heap goes a little way under its edge).
      expect(low).toBeLessThan(.09); expect(low).toBeGreaterThan(model.kind === 'car' ? -.35 : -.12); expect(high).toBeLessThan(9);
      const half = solidHalfM(model); if (half && model.kind !== 'excavator' && model.kind !== 'crashed-truck' && model.kind !== 'car') { expect(wide).toBeLessThan(half[0] + .95); expect(long).toBeLessThan(half[2] + 1.3); expect(long).toBeGreaterThan(half[2] - 1); }
    }
    expect(build(model, 1)).toEqual(build(model, 1));
  });
  it('turns every face outward: a closed box has its middle behind all of them', () => {
    const s = new Shapes(1); s.use('steel').box(1, 2, 3, 0, 0, 0, .05); s.cylinder('x', 1, .4, 5, 0, 0);
    for (let i = 0; i < s.indices.length; i += 3) {
      const [a, b, c] = [0, 1, 2].map(k => s.positions.slice(s.indices[i + k]! * 3, s.indices[i + k]! * 3 + 3)) as [number[], number[], number[]], centre = a[0]! > 3 ? [5, 0, 0] : [0, 0, 0];
      const u = b.map((v, k) => v - a[k]!), w = c.map((v, k) => v - a[k]!), n = [u[1]! * w[2]! - u[2]! * w[1]!, u[2]! * w[0]! - u[0]! * w[2]!, u[0]! * w[1]! - u[1]! * w[0]!], mid = a.map((v, k) => (v + b[k]! + c[k]!) / 3 - centre[k]!);
      expect(n[0]! * mid[0]! + n[1]! * mid[1]! + n[2]! * mid[2]!).toBeLessThan(1e-9); // Babylon's order: seen from outside the corners run the other way.
    }
  });
  it('crushes what was hit and leaves the rest of the car alone', () => {
    const half = (hit: WreckHit) => { const s = build({ kind: 'car', body: 'sedan', hit, paint: 1, crush: hit === 'none' ? 0 : 1 }, 1, 8); let front = -Infinity, rear = Infinity; const steel = swatchUv('paint1'); for (let i = 0; i < s.positions.length / 3; i++) if (Math.abs(s.uvs[i * 2]! - steel[0]) < 1e-6 && Math.abs(s.uvs[i * 2 + 1]! - steel[1]) < 1e-6 && s.positions[i * 3 + 1]! > .7) { front = Math.max(front, s.positions[i * 3 + 2]!); rear = Math.min(rear, s.positions[i * 3 + 2]!); } return [front, rear] as const; };
    const whole = half('none'), front = half('front'), rear = half('rear'); expect(whole[0] - front[0]).toBeGreaterThan(.25); expect(Math.abs(whole[1] - front[1])).toBeLessThan(.05); expect(rear[1] - whole[1]).toBeGreaterThan(.2); expect(Math.abs(whole[0] - rear[0])).toBeLessThan(.05);
  });
  it('has a cell of its own for every sign, inside the picture', () => {
    expect(FACE_NAMES.length).toBeLessThanOrEqual(FACE_COLUMNS * FACE_ROWS); const seen = new Set<string>();
    for (const face of FACE_NAMES) { const r = faceRect(face); expect(Math.min(r.u0, r.v0)).toBeGreaterThanOrEqual(0); expect(Math.max(r.u1, r.v1)).toBeLessThanOrEqual(1); expect(r.u1).toBeGreaterThan(r.u0); expect(r.v1).toBeGreaterThan(r.v0); seen.add(`${r.u0} ${r.v0}`); } expect(seen.size).toBe(FACE_NAMES.length);
    for (const model of MODELS) for (const panel of build(model, 0).panels) expect(FACE_NAMES as readonly string[]).toContain(panel.face);
  });
});

describe('colours and wear', () => {
  it('reads every swatch from its own cell', () => {
    const p = palettePixels(4); expect(SWATCH_NAMES.length).toBeLessThanOrEqual(PALETTE_COLUMNS * PALETTE_ROWS);
    for (const swatch of SWATCH_NAMES) { const [u, v] = swatchUv(swatch), i = (Math.floor(v * p.height) * p.width + Math.floor(u * p.width)) * 4, s = SWATCHES[swatch]; expect([...p.albedo.slice(i, i + 3)]).toEqual([1, 3, 5].map(k => parseInt(s.albedo.slice(k, k + 2), 16))); expect(p.surface[i + 1]).toBe(Math.round(s.roughness * 255)); }
  });
  it('wears evenly, joins with itself and leaves glass alone', () => {
    for (const holes of [false, true]) {
      const size = 128, d = wearPixels(size, holes); expect(wearPixels(size, holes)).toEqual(d); let sum = 0, seam = 0, inner = 0; for (let i = 0; i < size * size; i++) sum += d[i * 4]!; expect(Math.abs(sum / (size * size) - 127.5)).toBeLessThan(10);
      for (let y = 0; y < size; y++) { seam += Math.abs(d[y * size * 4]! - d[(y * size + size - 1) * 4]!); inner += Math.abs(d[(y * size + 40) * 4]! - d[(y * size + 41) * 4]!); } expect(seam).toBeLessThan(inner * 2 + size);
      const plain = (Math.floor(PLAIN_UV[1] * size) * size + Math.floor(PLAIN_UV[0] * size)) * 4; for (const k of [0, 1, 2, 3]) expect(Math.abs(d[plain + k]! - 127.5)).toBeLessThan(2);
    }
  });
});

describe('the lamps', () => {
  const patterns: LampPattern[] = ['steady', 'beacon', 'police-a', 'police-b', 'hazard', 'arrow', 'flare', 'work', 'signal-ours-go', 'signal-ours-stop', 'signal-theirs-go', 'signal-theirs-stop'];
  it('stay between dark and full, and flash less than three times a second (G29)', () => {
    for (const pattern of patterns) { let rises = 0, was = false; for (let i = 0; i < 6000; i++) { const v = lampLevel(pattern, .3, i / 600, 1, false); expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThanOrEqual(1.01); const on = v > .5; if (on && !was) rises++; was = on; } if (pattern !== 'flare') expect(rises, pattern).toBeLessThanOrEqual(30); }
  });
  it('do not flash with reduced motion', () => { for (const pattern of patterns) expect(new Set(Array.from({ length: 200 }, (_, i) => lampLevel(pattern, .2, i * .037, 1, true))).size, pattern).toBe(1); });
  it('show one signal at a time', () => { for (const go of [{ ours: true, theirs: false }, { ours: false, theirs: true }, { ours: false, theirs: false }]) for (const side of ['ours', 'theirs'] as const) expect(lampLevel(`signal-${side}-go`, 0, 1, 0, false, go) + lampLevel(`signal-${side}-stop`, 0, 1, 0, false, go)).toBe(1); });
});

describe('in the drawn scene', () => {
  let route: WorldRoute; const engines: NullEngine[] = [];
  beforeAll(async () => { route = (await loadRaceWorld(raceWorldFetch())).route; }, 120_000);
  afterEach(() => { for (const e of engines.splice(0)) e.dispose(); });
  const world = () => {
    const engine = new NullEngine(); engines.push(engine); const context = new Proxy({}, { get: (_, key) => key === 'measureText' ? () => ({ width: 10 }) : () => undefined, set: () => true });
    engine.createCanvas = (width, height) => ({ width, height, getContext: () => context, remove() {} }) as unknown as ReturnType<NullEngine['createCanvas']>;
    const scene = new Scene(engine), visual = new RoadScenesVisual(scene, route), plan = newScenePlan(85860390), list = roadScenes(route, plan), casters = new Set<unknown>(), shadow = { addShadowCaster: (m: unknown) => casters.add(m), removeShadowCaster: (m: unknown) => casters.delete(m) };
    const view = (s: number, lateral = 1.8, more: Partial<SceneView> = {}): SceneView => { const p = roadSpot(route, s, lateral); return { plan, progressM: s, origin: { x: p.x, y: p.y, z: p.z }, camera: { x: 0, y: 2, z: 0 }, timeS: 1, dt: 1 / 60, sunHeight: .5, reducedMotion: false, cars: [], ...more }; };
    return { scene, visual, plan, list, casters, shadow, view };
  };
  it('models a scene before the player sees it, a little at a time, and removes it again', () => {
    const { scene, visual, list, shadow, view } = world(), s = list[4]!, meshes = scene.meshes.length; let frames = 0;
    visual.update(view(s.signsFromM - 1700), shadow); expect(visual.stats).toHaveLength(0);
    while (!visual.stats.find(x => x.id === s.id)?.ready) { visual.update(view(s.signsFromM - 1400 + frames), shadow); if (++frames > 900) throw new Error('never ready'); }
    const own = visual.stats.find(x => x.id === s.id)!; expect(own.meshes).toBeLessThan(45); expect(own.triangles).toBeGreaterThan(5000);
    visual.update(view(s.endM + 2600), shadow); expect(visual.stats.some(x => x.id === s.id)).toBe(false);
    visual.update({ ...view(s.closedFromM), plan: undefined }, shadow); expect(visual.stats).toHaveLength(0); expect(scene.meshes.length).toBe(meshes); visual.dispose(); expect(scene.materials).toHaveLength(0);
  });
  it('costs little on a weak computer and nothing where there is no scene', () => {
    const { visual, list, shadow, view } = world(); visual.setDetail(0);
    for (const s of list.filter((_, i) => i % 6 === 0)) { visual.update(view(s.closedFromM), shadow); const own = visual.stats.find(x => x.id === s.id)!; expect(own.ready).toBe(true); expect(own.triangles, `${s.id} ${s.look}`).toBeLessThan(60_000); }
    const last = list[7]!, next = list[8]!; visual.update(view((last.endM + next.signsFromM) / 2), shadow); expect(visual.stats).toHaveLength(0);
  });
  it('only casts shadows from what is near the camera', () => {
    const { visual, list, casters, shadow, view } = world(), s = list[4]!; visual.update(view(s.closedFromM), shadow); const near = casters.size; expect(near).toBeGreaterThan(0); expect(near).toBeLessThan(visual.stats.find(x => x.id === s.id)!.meshes);
    visual.update(view(s.signsFromM - 600), shadow); expect(casters.size).toBe(0);
  });
  it('puts everything where the layout has it, on the floating origin', () => {
    const { scene, visual, list, shadow, view } = world(), s = list[4]!, v = view(s.closedFromM); visual.update(v, shadow);
    const spot = roadSpot(route, s.closedFromM + 40, s.openLaneM); let nearest = Infinity;
    for (const mesh of scene.meshes) { if (!/solid|coarse/.test(mesh.name)) continue; const p = mesh.getVerticesData(VertexBuffer.PositionKind)!, root = (mesh.parent as unknown as { position: { x: number; y: number; z: number } }).position; for (let i = 0; i < p.length; i += 3) if (p[i + 1]! + root.y + v.origin.y > spot.y + .2) nearest = Math.min(nearest, Math.hypot(p[i]! + root.x + v.origin.x - spot.x, p[i + 2]! + root.z + v.origin.z - spot.z)); }
    expect(nearest).toBeGreaterThan(1.3); expect(nearest).toBeLessThan(12);
  });
  it('lists its lamps in the drawn scene, for the lights that follow them', () => {
    const { visual, list, shadow, view } = world(), s = list.find(x => x.kind === 'accident')!; visual.update(view(s.closedFromM, 1.8, { sunHeight: -.4 }), shadow); const lamps = visual.lamps(); expect(lamps.length).toBeGreaterThan(3);
    for (const lamp of lamps) { expect(Math.hypot(lamp.x, lamp.z)).toBeLessThan(700); expect(lamp.y).toBeGreaterThan(-30); expect(lamp.level).toBeGreaterThan(0); }
  });
  it('lights its own vehicles and cones at night: a few lights, none by day or on a weak computer', () => {
    const { scene, visual, list, shadow, view } = world(), s = list.find(x => x.kind === 'accident')!, lights = (sunHeight: number, at = s.closedFromM) => { for (let i = 0; i < 40; i++) visual.update(view(at, 1.8, { sunHeight, timeS: 1 + i / 40 }), shadow); return scene.lights.filter(l => l.isEnabled() && l.intensity > 0); };
    expect(lights(.5)).toHaveLength(0);
    for (const [detail, most] of [[0, 0], [1, 2], [2, 3]] as const) {
      visual.setDetail(detail); const night = lights(-.4); expect(night.length).toBeLessThanOrEqual(most); if (detail) expect(night.length).toBeGreaterThan(0);
      for (const light of night) { expect(light.includedOnlyMeshes.length).toBeGreaterThan(0); expect(Number.isFinite(light.intensity)).toBe(true); }
      expect(lights(.5)).toHaveLength(0);
    }
    lights(-.4); expect(lights(-.4, s.endM + 2600)).toHaveLength(0); visual.dispose(); expect(scene.lights).toHaveLength(0);
  });
  it('fades skid marks out at both ends', () => {
    for (const detail of [0, 1, 2]) for (const model of MODELS.filter(m => m.kind === 'skid')) { const s = build(model, detail), alpha = s.colors.filter((_, i) => i % 4 === 3); expect(Math.min(...alpha)).toBe(0); expect(Math.max(...alpha)).toBeLessThan(.95); expect(new Set(alpha.map(v => v.toFixed(2))).size).toBeGreaterThan(3); }
  });
  it('lets a car knock cones over, and stands them up again for a replay', () => {
    const { scene, visual, list, shadow, view } = world(), s = list.find(x => x.look === 'resurfacing' || x.kind === 'accident')!, cone = sceneLayout(route, s).items.find(i => i.model.kind === 'cone' || i.model.kind === 'drum')!, at = roadSpot(route, cone.s, cone.lateralM), v = view(cone.s);
    const matrices = () => scene.meshes.filter(m => /cones|drums/.test(m.name)).map(m => [...(m as unknown as { _thinInstanceDataStorage: { matrixData: Float32Array } })._thinInstanceDataStorage.matrixData]); visual.update(v, shadow); const before = matrices();
    const car: SceneCar = { x: at.x, y: at.y, z: at.z, heading: at.heading, speedMps: 25, halfLengthM: 2.2, halfWidthM: 1 }; visual.update({ ...v, cars: [car] }, shadow); for (let i = 0; i < 300; i++) visual.update({ ...v, cars: [], timeS: 1 + i / 60 }, shadow);
    const after = matrices(), moved = before.flatMap((list2, m) => Array.from({ length: list2.length / 16 }, (_, i) => Math.hypot(list2[i * 16 + 12]! - after[m]![i * 16 + 12]!, list2[i * 16 + 14]! - after[m]![i * 16 + 14]!))).filter(d => d > .05); expect(moved.length).toBeGreaterThan(0); expect(Math.max(...moved)).toBeGreaterThan(3); expect(Math.max(...moved)).toBeLessThan(80);
    expect(after.flat().every(Number.isFinite)).toBe(true); visual.standUp(); matrices().forEach((list2, m) => list2.forEach((value, i) => expect(value).toBeCloseTo(before[m]![i]!, 3)));
  });
});
