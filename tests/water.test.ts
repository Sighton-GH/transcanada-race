import { afterEach, describe, expect, it } from 'vitest';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import type { Material } from '@babylonjs/core/Materials/material';
import type { BaseTexture } from '@babylonjs/core/Materials/Textures/baseTexture';
import type { UniformBuffer } from '@babylonjs/core/Materials/uniformBuffer';
import type { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Scene } from '@babylonjs/core/scene';
import { LandGround } from '../src/render/land-ground';
import { createLandMaterial, createLandNoise, LandState } from '../src/render/land-shader';
import { SceneLight } from '../src/render/look/scene-light';
import { lookLike } from '../src/render/look/surface-look';
import { SceneWater, WATER_FINISH, WAVE_PX, rimAt, waterAt, waterOn, wavePixels, withoutPictures, type PictureView } from '../src/render/look/water';
import { EDGE_RANGE_M } from '../src/world/land-map';
import { SnowCover } from '../src/render/snow-cover';
import { WaterLevels } from '../src/render/water-levels';
import { unevenSamples } from './support/uneven-samples';
import { writesToFixed } from './support/fixed-values';

let engine: NullEngine | null = null, scene: Scene | null = null;
afterEach(() => { scene?.dispose(); engine?.dispose(); scene = engine = null; });
const fresh = () => { engine = new NullEngine(); scene = new Scene(engine); SceneLight.of(scene); return scene; };
const pluginsOf = (material: Material) => (material.pluginManager as unknown as { _plugins: MaterialPluginBase[] })._plugins;
const codeOf = (material: Material, language: number, only?: RegExp) => pluginsOf(material).filter(p => !only || only.test(p.name)).flatMap(p => Object.values(p.getCustomCode('fragment', language) ?? {})).join('\n');
/** One material of each kind that draws water, dressed as the game dresses it. */
function waters(s: Scene) {
  const ground = new PBRMaterial('coastal-earth', s), least = new StandardMaterial('coastal-earth-minimum-lit-diffuse', s), hill = createLandMaterial(s, 'hillside', new LandState(), createLandNoise(s)), far = createLandMaterial(s, 'far-terrain-ground', new LandState(), createLandNoise(s));
  const sea = new PBRMaterial('moving-coastal-water', s), plain = new StandardMaterial('coastal-water-minimum', s), land = new LandGround(s, 'full');
  lookLike(s, 'land', ground, least); land.on(ground, least); land.onHill(hill); new SnowCover().on('ground', ground, least); waterOn(s, 'sheet', sea, plain);
  return { ground, least, hill, far, sea, plain };
}

describe('what the water is like along the highway', () => {
  it('is olive with silt on the Fraser, turquoise in the Rockies and nearly black at sea', () => {
    const fraser = waterAt(49.22, -122.81), wapta = waterAt(51.44, -116.35), sea = waterAt(49.37, -123.27);
    expect(fraser.body[0]).toBeGreaterThan(fraser.body[2]); expect(wapta.body[2]).toBeGreaterThan(wapta.body[0] * 2.5); expect(Math.max(...sea.body)).toBeLessThan(.04); expect(fraser.clear).toBeLessThan(sea.clear);
  });
  it('freezes on the small lakes of the mountains and never on the coast or the Fraser', () => {
    expect(waterAt(51.44, -116.35).ice).toBeGreaterThan(.9); for (const [lat, lon] of [[49.37, -123.27], [49.22, -122.81], [49.87, -121.44]] as const) expect(waterAt(lat, lon).ice).toBeLessThan(.02);
  });
  it('changes over kilometres, so that no seam runs through one lake', () => {
    for (let lon = -123.2; lon < -115.6; lon += .05) { const lat = 49.3 + (lon + 123.2) * .27, a = waterAt(lat, lon), b = waterAt(lat, lon + .0055); for (let k = 0; k < 3; k++) expect(Math.abs(a.body[k]! - b.body[k]!)).toBeLessThan(.006); expect(Math.abs(a.ice - b.ice)).toBeLessThan(.06); }
  });
  it('knows how much of the sky the hills hide where no picture shows them', () => {
    expect(rimAt(51, -118, 500, () => 500)).toBeLessThan(.03); expect(rimAt(51, -118, 500, () => null)).toBeLessThan(.06); expect(rimAt(51, -118, 500, () => 1400)).toBeGreaterThan(.3);
  });
});

describe('the picture of waves', () => {
  const px = wavePixels(), at = (x: number, y: number, c: number) => px[(((y + WAVE_PX) % WAVE_PX) * WAVE_PX + (x + WAVE_PX) % WAVE_PX) * 4 + c]!;
  it('repeats without a seam', () => {
    for (const c of [0, 1, 2]) { let inside = 0, seam = 0; for (let y = 0; y < WAVE_PX; y++) { inside += Math.abs(at(100, y, c) - at(101, y, c)); seam += Math.abs(at(WAVE_PX - 1, y, c) - at(0, y, c)); } expect(seam).toBeLessThan(inside * 1.7); }
  });
  it('leans no way on average, and keeps how steep it is for the pixels that hold many waves', () => {
    let x = 0, y = 0, square = 0, kept = 0; const n = WAVE_PX * WAVE_PX;
    for (let i = 0; i < n; i++) { const a = (px[i * 4]! / 255 - .5) * 5, b = (px[i * 4 + 1]! / 255 - .5) * 5; x += a / n; y += b / n; square += (a * a + b * b) / n; kept += px[i * 4 + 3]! / 255 * 8 / n; }
    expect(Math.abs(x)).toBeLessThan(.03); expect(Math.abs(y)).toBeLessThan(.03); expect(square).toBeGreaterThan(.9); expect(square).toBeLessThan(1.1); expect(Math.abs(kept - square)).toBeLessThan(.06);
  });
});

describe('one water in all its materials', () => {
  it('is finished by the same sum on the sea, the ground, the hillside and the far land', () => {
    const { ground, hill, far, sea } = waters(fresh());
    for (const language of [0, 1]) {
      const finish = [ground, hill, far, sea].map(m => codeOf(m, language, /^Water-/)).map(c => c.slice(c.indexOf(language ? 'var up: vec3f=' : 'vec3 up='), c.lastIndexOf('slColour=water;')));
      expect(finish[0]!.length).toBeGreaterThan(2000); for (const other of finish) expect(other).toBe(finish[0]);
    }
  });
  it('is deep wherever the map no longer tells how far the shore is, so that no edge of the ground shows on a lake', () => {
    // The map keeps 8 m of distance; taken as it is, every lake beside the road showed its bed and stopped in a jagged line where the plain ground began (km 655).
    // The shader now removes bed transmission directly at the map limit.
    const {ground,least,hill,far}=waters(fresh());
    for(const material of [ground,least,hill,far])for(const language of [0,1]){
      const code=codeOf(material,language,/^Water-/).replace(/\s/g,'');
      const source=material===ground||material===least?'landShore':'hillShore';
      expect(code).toContain(`wtShore=clamp(${source},0.,${EDGE_RANGE_M}.);`);
      expect(code).toContain(`through*(.65*(1.-smoothstep(0.,${EDGE_RANGE_M}.,wtShore)))`);
      expect(code).toContain(`.35*smoothstep(0.,${EDGE_RANGE_M}.,wtShore)`);
    }
    expect(WATER_FINISH).toContain('wtShore<4.');
  });
  it('leaves no water colour in the land\'s own shaders', () => {
    const { ground, hill, far } = waters(fresh());
    for (const m of [ground, hill, far]) expect(codeOf(m, 0, /^Land/).replace(/\/\/[^\n]*/g, '')).not.toMatch(/glance|landSky|lake|frozen/);
  });
  it('reads no picture on the plainest materials, and none that only some pixels of a triangle would read with their own sharpness', () => {
    const all = waters(fresh());
    for (const m of [all.least, all.plain]) for (const language of [0, 1]) expect(codeOf(m, language, /^Water-/)).not.toMatch(/texture|sampler|wtWaves|wtPicture/i);
    for (const [name, m] of Object.entries(all)) { expect(unevenSamples(codeOf(m, 1)), name).toEqual([]); expect(writesToFixed(codeOf(m, 1)), name).toEqual([]); }
    expect(withoutPictures(WATER_FINISH).split('{').length).toBe(withoutPictures(WATER_FINISH).split('}').length);
  });
  it('fits its two pictures among the sixteen that a surface may read', () => {
    const { ground } = waters(fresh()), names: string[] = []; for (const p of pluginsOf(ground)) p.getSamplers(names);
    // The ground's own: colour, relief, roughness, the sky's reflection, the table for it, and the sun's shadows.
    expect(new Set(names.filter(name => /^(land|look|sl|snow|wt)/.test(name))).size + 6).toBeLessThanOrEqual(16);
  });
  it('never reads the picture while it is being drawn', () => {
    const water = SceneWater.of(fresh()), picture = RawTexture.CreateRGBATexture(new Uint8Array(4), 1, 1, scene!), axis = { x: 0, y: 0, z: 1 }, view: PictureView = { right: axis, up: axis, ahead: axis, wide: 1, high: 1, pixels: 9 };
    const valid = () => { let on = -1; water.bind({ updateFloat4: (name: string, _x: number, _y: number, _z: number, w: number) => { if (name === 'wtRight') on = w; } } as unknown as UniformBuffer); return [on, water.mirrors === (picture as BaseTexture)]; };
    expect(valid()).toEqual([0, false]); water.showPicture(picture, view); expect(valid()).toEqual([1, true]);
    const before = water.stamp; water.hidePicture(true); expect(valid()).toEqual([0, false]); expect(water.stamp).toBeGreaterThan(before); water.hidePicture(false); expect(valid()).toEqual([1, true]);
  });
  it('mirrors the sky of the hour: bright at noon, dark at night, and not red all round at dusk', () => {
    const water = SceneWater.of(fresh()), at = (y: number) => { const r = Math.sqrt(1 - y * y); water.paintSky({ x: r, y, z: 0 }, 1, 0, 0, [.5, .5, .5], 1.35, { x: 1, z: 0 }); return (water as unknown as { sky: [number, number, number][] }).sky; };
    const noon = at(.8).map(c => [...c]), dusk = at(.01).map(c => [...c]), night = at(-.5).map(c => [...c]);
    expect(noon[4]![2]).toBeGreaterThan(noon[4]![0]!); expect(noon[1]![1]).toBeGreaterThan(.35); expect(Math.max(...night.flat())).toBeLessThan(.06);
    expect(dusk[0]![0]).toBeGreaterThan(dusk[0]![2]!); expect(dusk[4]![0]! / dusk[4]![1]!).toBeLessThan(1.1);
  });
});

describe('how high the water stands', () => {
  const ahead = { x: 0, y: 0, z: 1 }, up = { x: 0, y: 1, z: 0 };
  /** Flat ground 400 m square, `y` high, with its middle `z` metres ahead; the map calls it water where `wet` says so. */
  const tile = (y: number, z: number) => { const at: number[] = []; for (let a = 0; a <= 10; a++) for (let b = 0; b <= 10; b++) at.push(a * 40 - 200, y, z + b * 40 - 200); return at; };
  const place = (levels: WaterLevels, positions: number[]) => { const mesh = new Mesh('ground', scene!), coords = positions.map((v, i) => i % 3 === 1 ? positions[i + 1]! : i % 3 === 2 ? 1 : v); levels.add(mesh, coords, positions); return mesh; };
  const settle = (levels: WaterLevels, eye = { x: 0, y: 20, z: 0 }) => { let level: number | null = null; for (let i = 0; i < 12; i++) level = levels.look(eye, ahead, up, i); return level; };
  it('is that of the nearest lake in view, and nothing where there is none', () => {
    fresh(); const levels = new WaterLevels({ revision: 1, shoreAt: (_x, z) => z > 100 ? 8 : -8 });
    expect(settle(levels)).toBeNull(); place(levels, tile(2, 400)); expect(settle(levels)).toBeCloseTo(2, 3);
    place(levels, tile(-30, 1500)); expect(settle(levels)).toBeCloseTo(2, 3); expect(settle(levels, { x: 0, y: 20, z: 900 })).toBeCloseTo(-30, 3);
    // Behind the camera, or above it, nothing is mirrored.
    expect(settle(levels, { x: 0, y: 20, z: 2600 })).toBeNull(); expect(settle(levels, { x: 0, y: 1, z: 0 })).toBeCloseTo(-30, 3);
  });
  it('selects the new reflected water immediately after a sharp turn or map relocation', () => {
    fresh();const levels=new WaterLevels({revision:1,shoreAt:()=>8});
    place(levels,tile(2,400));place(levels,tile(-30,-400));
    const eye=new Vector3(0,20,0),forward=new Vector3(0,0,1),vertical=new Vector3(0,1,0);
    for(let i=0;i<12;i++)levels.look(eye,forward,vertical,i);
    expect(levels.look(eye,forward,vertical,11)).toBeCloseTo(2);
    forward.z=-1;expect(levels.look(eye,forward,vertical,11.1)).toBeCloseTo(-30);
    eye.x=4000;expect(levels.look(eye,forward,vertical,11.2)).toBeNull();
  });
  it('does not retain the reflection of an unloaded water source until the next timed lookup', () => {
    fresh();const levels=new WaterLevels({revision:1,shoreAt:()=>8}),mesh=place(levels,tile(2,400));
    expect(settle(levels)).toBeCloseTo(2);
    mesh.dispose();
    expect(levels.look({x:0,y:20,z:0},ahead,up,11.1)).toBeNull();
  });
  it('uses a newly streamed explicit water sheet without waiting on an old empty cache', () => {
    fresh();const levels=new WaterLevels({revision:1,shoreAt:()=>null}),eye={x:0,y:20,z:0};
    expect(levels.look(eye,ahead,up,10)).toBeNull();
    const mesh=new Mesh('water-sheet',scene!);mesh.setVerticesData('position',tile(4,400));
    levels.addSheet(mesh);
    expect(levels.look(eye,ahead,up,10.1)).toBeCloseTo(4);
  });
  it('bounds shore work, discards unloaded scans and rotates through changing map revisions', () => {
    fresh(); let calls=0;
    const map={revision:1,shoreAt:()=>{calls++;return 8;}}, levels=new WaterLevels(map);
    const large=place(levels,Array.from({length:40},()=>tile(2,400)).flat());
    const eye={x:0,y:20,z:0};
    expect(levels.look(eye,ahead,up,0)).toBeNull();
    expect(calls).toBeGreaterThan(0);expect(calls).toBeLessThanOrEqual(1024);
    large.dispose();place(levels,tile(4,300));
    expect(levels.look(eye,ahead,up,1)).toBeCloseTo(4);
    place(levels,Array.from({length:15},()=>tile(10,300)).flat());
    for(let i=2;i<10;i++){map.revision++;calls=0;levels.look(eye,ahead,up,i);expect(calls).toBeLessThanOrEqual(1024);}
    expect(levels.look(eye,ahead,up,10)).toBeCloseTo(10);
  });
  it('is the sea where the ground lies under it, though the map draws no sea', () => {
    fresh(); const levels = new WaterLevels({ revision: 1, shoreAt: () => null }); levels.sea = { at: { x: 0, y: 5, z: 0 }, up }; place(levels, tile(-3, 500)); expect(settle(levels)).toBeCloseTo(5, 3);
  });
});
