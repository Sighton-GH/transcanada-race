import { afterEach, describe, expect, it } from 'vitest';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { createCampaign, stepCampaign, ReplayRecorder, weatherGrip } from '../src/race';
import type { CampaignOptions, ReplayFrame, RouteMetadata } from '../src/race';
import { decodeSave, encodeSave, validateSnapshot } from '../src/storage/save';
import type { GameSnapshot } from '../src/storage/save';
import { VEHICLES, createVehicleState } from '../src/vehicles';
import { sceneryLook } from '../src/render/scenery-look';
import { SNOW_PATTERN_M, SnowCover, snowPatternOffset, type SnowKind } from '../src/render/snow-cover';
import { EAVE_STRING_M, LIT_TREES, LIT_TREE_REACH_M, garland, litTreeMatrices, litTrees, roofStrings } from '../src/render/christmas-lights';
import { CONIFER_CROWNS, FOLIAGE_SPECIES } from '../src/render/coastal-foliage';
import { treeInstances, type PlacedTree } from '../src/render/roadside-trees';
import { snowCover } from '../src/world/snow-line';
import { LandState, landLookUniforms } from '../src/render/land-shader';
import { drawnWeather } from '../src/race/drive-look';
import type { WeatherKind } from '../src/race/types';
import { WeatherVisual } from '../src/render/weather';
import { QUALITY } from '../src/render/quality';
import { nullScene, nullWorld } from './support/null-scene';
import { LocalFrame } from '../src/world/geodesy';
import { localVerticalAt } from '../src/world/race-vertical';
import { RACE_FRAME_ORIGIN } from '../src/race/legs';
import type { UniformBuffer } from '@babylonjs/core/Materials/uniformBuffer';
import { WorldRoute } from '../src/world/route';
import { TerrainGrid } from '../src/world/terrain';
import { FacadeWriter } from '../src/world/facade-mesh';
import { CLAD, type Clad } from '../src/world/facade-layers';

// D13/D37, G12/G13/G15/G29/G31: the Christmas scenery. Shaders are not run here (NullEngine).
const carId = VEHICLES[0]!.id;
const drive = (options: Partial<CampaignOptions> = {}) => createCampaign({ carId, vehicleIds: VEHICLES.map(v => v.id), seed: 25, startUtcMs: Date.UTC(2026, 11, 24, 20), ...options });
const route: RouteMetadata = { id: 'christmas-fixture', hash: 'fixture', lengthM: 200_000, availableLengthM: 200_000, complete: true };
const engines: NullEngine[] = [];
afterEach(() => { for (const engine of engines.splice(0)) engine.dispose(); });
function emptyScene() { const engine = new NullEngine(); engines.push(engine); return new Scene(engine); }

describe('a Christmas drive', () => {
  it('is always winter, and its rain falls as snow', () => {
    expect(drive({ scenery: 'christmas' })).toMatchObject({ scenery: 'christmas', season: 'winter', weather: { kind: 'clear' } });
    expect(drive({ scenery: 'christmas', season: 'summer', initialWeather: 'rain' })).toMatchObject({ season: 'winter', weather: { kind: 'snow', wetness: 0 } });
    expect('scenery' in drive({ season: 'winter' })).toBe(false);
    expect(sceneryLook(drive({ scenery: 'christmas' }))).toBe('christmas'); expect(sceneryLook(drive({ season: 'autumn' }))).toBe('autumn');
  });
  it('drives exactly like the same winter drive without it: scenery only', () => {
    const christmas = drive({ scenery: 'christmas' }), winter = drive({ season: 'winter' });
    // Past the first change of the seeded weather, at 300 s.
    for (const state of [christmas, winter]) for (let i = 0; i < 4000; i++) stepCampaign(state, .1, { progressM: state.progressM + 4, speedMps: 40, distanceDeltaM: 4 }, route);
    expect(winter.elapsedS).toBeGreaterThan(390); expect(winter.weather.rng).not.toBe(drive({ season: 'winter' }).weather.rng);
    expect(weatherGrip(christmas.weather)).toBe(weatherGrip(winter.weather));
    const { scenery, ...rest } = christmas;
    expect(scenery).toBe('christmas'); expect(rest).toEqual(winter);
  });
  it('is kept by saves; older saves still load, and a false one is refused', async () => {
    const snapshot = (campaign: ReturnType<typeof drive>): GameSnapshot => ({ schemaVersion: 1, releaseId: 'christmas-fixture', datasetId: 'synthetic', routeHash: 'synthetic', campaign, vehicle: createVehicleState(carId), globalPosition: { lat: 49.37, lon: -123.27, height: 5 }, settingsRef: 'settings-v1' });
    expect((await decodeSave(await encodeSave(snapshot(drive({ scenery: 'christmas' }))))).campaign.scenery).toBe('christmas');
    expect((await decodeSave(await encodeSave(snapshot(drive({ season: 'winter' }))))).campaign.scenery).toBeUndefined();
    expect(() => validateSnapshot(snapshot({ ...drive(), scenery: 'christmas' }))).toThrow(/scenery/);
    expect(() => validateSnapshot(snapshot({ ...drive({ season: 'winter' }), scenery: 'easter' as 'christmas' }))).toThrow(/scenery/);
  });
  it('is recorded in replays, and replays without it stay valid', () => {
    const campaign = drive({ scenery: 'christmas' }), recorder = new ReplayRecorder('world', 'hash');
    const frame = (timeS: number, extra: Partial<ReplayFrame>): ReplayFrame => ({ timeS, worldUtcMs: campaign.startUtcMs + timeS * 1000, progressM: 0, season: 'winter', vehicles: [], weather: campaign.weather, events: [], ...extra });
    expect(recorder.record(frame(0, { scenery: 'christmas' }))).toBe(true); expect(recorder.record(frame(1, {}))).toBe(true);
    expect(recorder.snapshot().frames.map(f => f.scenery)).toEqual(['christmas', undefined]);
    expect(() => recorder.record(frame(2, { scenery: 'easter' as 'christmas' }))).toThrow(/scenery/);
  });
});

describe('lying snow', () => {
  it('has its own compiled shader for each surface kind and material type, in both shading languages', () => {
    const scene = emptyScene(), snow = new SnowCover(), kinds: SnowKind[] = ['ground', 'road', 'object', 'conifer', 'broadleaf'], names = new Set<string>();
    for (const kind of kinds) {
      const materials = kind === 'conifer' || kind === 'broadleaf' ? [new StandardMaterial(kind, scene)] : [new PBRMaterial(kind, scene), new StandardMaterial(kind + '-minimum', scene)];
      snow.on(kind, ...materials);
      for (const material of materials) {
        const plugin = material.pluginManager!.getPlugin(`SnowCover-${kind}`)!;
        expect(plugin, kind).toBeTruthy(); names.add(plugin.getClassName());
        const glsl = Object.values(plugin.getCustomCode('fragment', 0)!).join('\n'), wgsl = Object.values(plugin.getCustomCode('fragment', 1)!).join('\n');
        expect(glsl).not.toMatch(/undefined|vec[234]f|uniforms\.|fragmentInputs/); expect(wgsl).not.toMatch(/undefined|\bvec[234]\(|\bfloat |\bmod\(/);
        expect(plugin.getCustomCode('vertex', 0)).toBeNull();
      }
    }
    // Babylon keys compiled shaders by class name: two kinds under one name would share one shader.
    expect(names.size).toBe(kinds.length);
  });
  it('measures snow-holding slopes against the local vertical, even in forced Christmas snow',()=>{
    const scene=emptyScene(),snow=new SnowCover(),frame=new LocalFrame(RACE_FRAME_ORIGIN),p=frame.toLocal({lat:51.18,lon:-115.57,height:1400}),up=localVerticalAt(frame,p).up;
    expect(Math.hypot(up.x,up.z)).toBeGreaterThan(.02);
    for(const [kind,material] of [['ground',new PBRMaterial('snow-ground',scene)],['conifer',new StandardMaterial('snow-conifer',scene)]] as const){
      snow.on(kind,material);const plugin=material.pluginManager!.getPlugin('SnowCover-'+kind)!;
      for(const line of [1000,-Infinity]){
        snow.setHeight(line,Vector3.Zero(),1400,up);
        const values=new Map<string,number[]>();plugin.bindForSubMesh({updateFloat4:(name:string,...v:number[])=>values.set(name,v)} as unknown as UniformBuffer,scene,scene.getEngine(),null as never);
        expect(values.get('snowUp')).toEqual([up.x,up.y,up.z,0]);
        for(const language of [0,1]){
          const code=Object.values(plugin.getCustomCode('fragment',language)!).join(' ');
          expect(code).toContain(language?'uniforms.snowUp.xyz':'snowUp.xyz');
          expect(code).toMatch(/dot\(normalize\(/);
        }
      }
    }
  });
  it('lies only at Christmas, and stays put when the floating origin moves', () => {
    const snow = new SnowCover(); expect(snow.amount).toBe(0);
    for (const look of ['spring', 'summer', 'autumn', 'winter'] as const) { snow.setLook(look); expect(snow.amount).toBe(0); }
    snow.setLook('christmas'); expect(snow.amount).toBe(1);
    for (const origin of [0, 12.5, -290_000.25, 733_184]) {
      const inside = snowPatternOffset(origin); expect(inside).toBeGreaterThanOrEqual(0); expect(inside).toBeLessThan(SNOW_PATTERN_M);
      expect(((origin - inside) / SNOW_PATTERN_M) % 1).toBeCloseTo(0, 9);
    }
  });
  it('covers the far land from the shore up, and leaves water and cliffs', () => {
    for (const lon of [-123, -120.3, -118.5, -116.2]) {
      expect(snowCover('christmas', 20, lon, .5, .01)).toBe(1); expect(snowCover('winter', 20, lon, .5, .01)).toBeLessThan(.6);
      expect(snowCover('christmas', 2800, lon, .5, .9)).toBe(0);
    }
    // The shader is given the same lines: at Christmas far under the sea, so that all land is above them.
    const state = new LandState(), told = (look: LandState['look']) => { state.look = look; let line: number[] = []; landLookUniforms(state, (name, ...v) => { if (name === 'landSnow') line = v; }); return line; };
    expect(Math.max(...told('christmas'))).toBeLessThan(-1000); expect(told('winter')).toEqual([850, 620, 330, 500]);
  });
  it('falls at Christmas only out of snowy weather: never from a clear or a foggy sky, on any level', () => {
    const visual = new WeatherVisual(emptyScene()), falling = (kind: WeatherKind) => { const state = drive({ scenery: 'christmas', initialWeather: kind }), before = structuredClone(state.weather); visual.update(drawnWeather(state), 3, Vector3.Zero()); expect(state.weather).toEqual(before); return visual.count; };
    for (const level of Object.values(QUALITY)) { visual.setQuality(level); expect(falling('clear')).toBe(0); expect(falling('fog')).toBe(0); expect(falling('snow')).toBeGreaterThan(20); expect(falling('rain')).toBe(falling('snow')); }
    expect(weatherGrip(drive({ scenery: 'christmas' }).weather)).toBe(1);
  });
});

describe('Christmas lights', () => {
  /** One roof face: eave corners first, as src/world/building-shapes.ts writes it. */
  const roof = (seed: number, options: { clad?: Clad; gable?: boolean; slope?: number; detail?: boolean } = {}) => {
    const { clad = CLAD.shingle, gable = true, slope = .4, detail = false } = options, w = new FacadeWriter('0,0', detail), len = Math.hypot(1, slope), ridge = gable ? 6 : 2;
    w.quad([-6, 3, 4, 6, 3, 4, ridge, 3 + 4 * slope, 0, -ridge, 3 + 4 * slope, 0], 0, 1 / len, slope / len, clad, [90, 90, 90], [0, 12, 12, 0], [0, 0, 4, 4], seed);
    return w.finish();
  };
  it('hang along eaves and up the edges of gables, a whole house at a time', () => {
    const gable = roofStrings([roof(1)]), hip = roofStrings([roof(1, { gable: false })]);
    expect(gable.indices).toHaveLength(3 * 6); expect(hip.indices).toHaveLength(6);
    // The eave's string runs its whole length, at its height.
    expect(Math.min(...hip.positions.filter((_, i) => i % 3 === 0))).toBeCloseTo(-6); expect(Math.max(...hip.positions.filter((_, i) => i % 3 === 0))).toBeCloseTo(6);
    for (const y of hip.positions.filter((_, i) => i % 3 === 1)) expect(Math.abs(y - 3)).toBeLessThan(EAVE_STRING_M);
    expect(roofStrings([roof(4)]).indices).toHaveLength(0); // a dark house
    // Flat roofs, walls, roof parts too small to matter, and other cladding carry none.
    expect(roofStrings([roof(1, { slope: 0 }), roof(1, { clad: CLAD.plain }), roof(1, { detail: true })]).indices).toHaveLength(0);
    const lit = Array.from({ length: 256 }, (_, seed) => roofStrings([roof(seed)]).indices.length > 0).filter(Boolean).length;
    expect(lit).toBe(192);
  });
  it('light a few conifers beside the road, always the same ones, nearest first', () => {
    const conifers = Object.keys(CONIFER_CROWNS).map(Number), maple = FOLIAGE_SPECIES.findIndex(s => s.key === 'bigleaf-maple');
    expect(conifers.map(i => FOLIAGE_SPECIES[i]!.key)).toEqual(['western-red-cedar', 'douglas-fir', 'veteran-red-cedar', 'western-hemlock', 'engelmann-spruce', 'subalpine-fir']);
    const plant = (i: number, speciesIndex: number, offsetM: number): PlacedTree => ({ station: i, side: 1, offsetM, species: FOLIAGE_SPECIES[speciesIndex]!.key, speciesIndex, heightM: 20, widthScale: 1, yaw: i, x: i * 7.3, y: 5, z: (i % 9) * 11 }) as PlacedTree;
    const trees = treeInstances(Array.from({ length: 900 }, (_, i) => plant(i, i % 5 ? conifers[i % conifers.length]! : maple, i % 2 ? 10 : LIT_TREE_REACH_M + 20)), 1), focus = { x: 3000, z: 0 };
    const lit = litTrees(trees, focus); expect(lit).toHaveLength(LIT_TREES); expect(litTrees([...trees].reverse(), focus)).toEqual(lit);
    const distance = lit.map(t => Math.hypot(t.x - focus.x, t.z - focus.z)); expect(distance).toEqual([...distance].sort((a, b) => a - b));
    for (const tree of lit) { expect(tree.variant).not.toBe(maple); expect(tree.roadsideM).toBeLessThanOrEqual(LIT_TREE_REACH_M); }
    const share = litTrees(trees, focus, 900).length / trees.filter(t => t.variant !== maple && t.roadsideM! <= LIT_TREE_REACH_M).length;
    expect(share).toBeGreaterThan(.15); expect(share).toBeLessThan(.35);
    // The original forest (no planting data) and an empty road have none.
    expect(litTrees(trees.map(({ roadsideM: _r, ...tree }) => tree), focus)).toEqual([]); expect(litTrees([], focus)).toEqual([]);
  });
  it('fit the garland and the star to the tree they hang on', () => {
    const fir = FOLIAGE_SPECIES.findIndex(s => s.key === 'douglas-fir'), heightM = 20;
    const [tree] = treeInstances([{ station: 0, side: 1, offsetM: 5, species: 'douglas-fir', speciesIndex: fir, heightM, widthScale: 1, yaw: .7, x: 40, y: 100, z: -30 } as PlacedTree], 1);
    const { garlands, stars } = litTreeMatrices([tree!]), foot = garlands[13]!, tall = garlands[5]!, wide = Math.hypot(garlands[0]!, garlands[2]!);
    expect([garlands[12], garlands[14], stars[12], stars[14]]).toEqual([40, -30, 40, -30]);
    expect(foot).toBeGreaterThan(100); expect(foot).toBeLessThan(100 + heightM * .25);
    expect(foot + tall).toBeGreaterThan(100 + heightM * .93); expect(foot + tall).toBeLessThan(100 + heightM * 1.03);
    expect(wide).toBeGreaterThan(1); expect(wide * 2).toBeLessThan(FOLIAGE_SPECIES[fir]!.cardWidthM * heightM / 20.3);
    expect(Math.abs(stars[13]! - (foot + tall))).toBeLessThan(1);
    const wound = garland(); expect(Math.max(...wound.indices)).toBe(wound.positions.length / 3 - 1); expect(wound.positions.every(Number.isFinite)).toBe(true);
  });
});

it('dresses a built world for Christmas and undresses it again, with nothing new to hit', () => {
  const { engine, scene, restore } = nullScene(), origin = { lat: 49.37, lon: -123.27, height: 20 }, frame = new LocalFrame(origin);
  const points = [0, 50, 100, 150, 200].map(x => ({ ...frame.toGlobal({ x, y: 0, z: 0 }), chainage: x, width: 8, sourceId: 'fixture' })), positions: number[] = [];
  for (let row = 0; row < 61; row++) for (let column = 0; column < 21; column++) positions.push(-100 + column * 20, 0, -600 + row * 20);
  try {
    const world = nullWorld(scene, new WorldRoute({ schemaVersion: 1, id: 'christmas-world-fixture', title: 'fixture', fullRouteComplete: false, elevationStatus: 'synthetic', sourceIds: ['fixture'], origin, points }),
      new TerrainGrid({ schemaVersion: 1, id: 'fixture', sourceId: 'fixture', origin, columns: 21, rows: 61, positions, waterLevelLocal: -4, heightDatum: 'synthetic', nativeResolutionMetres: 20, renderGridSpacingMetres: [20, 20] }), QUALITY.Medium, 'streamed');
    const house = new FacadeWriter('0,0', false); house.quad([-6, 3, 4, 6, 3, 4, 6, 5, 0, -6, 5, 0], 0, .9, .44, CLAD.shingle, [90, 90, 90], [0, 12, 12, 0], [0, 0, 4, 4], 1);
    const solids = world.solids.length, drawn = () => scene.meshes.filter(m => m.name.startsWith('christmas-') && m.isEnabled() && !m.name.includes('garlands') && !m.name.includes('stars')).map(m => m.name);
    const tile = (id: string) => world.installStreamedSurface(id, 'building', { positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 0, 1]), indices: new Uint32Array([0, 2, 1]), facades: [house.finish()] }, [0, 0, 1, 0, 0, 1], { x: 5, y: 0, z: 5 });
    const removeA = tile('a'); world.update(0, 0, 'winter', { x: 0, z: 0 }); expect(drawn()).toEqual([]);
    world.setAmbience(.2, 'christmas'); world.update(1, 0, 'christmas', { x: 0, z: 0 }); expect(drawn()).toEqual(['christmas-roof-lights-a']);
    // A tile that arrives during the drive is lit as it comes, and takes its lights along when it goes.
    const removeB = tile('b'); expect(drawn()).toEqual(['christmas-roof-lights-a', 'christmas-roof-lights-b']);
    removeA(); expect(drawn()).toEqual(['christmas-roof-lights-b']);
    world.update(2, 0, 'summer', { x: 0, z: 0 }); expect(drawn()).toEqual([]); removeB();
    expect(world.solids).toHaveLength(solids); world.dispose(); expect(scene.meshes.filter(m => m.name.startsWith('christmas-'))).toEqual([]);
  } finally { restore(); scene.dispose(); engine.dispose(); }
});
