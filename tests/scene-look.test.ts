/** The look of the drawn world: one light for all, tunnels, lamps, snow by height, grass and forest (src/render/look). */
import { describe, expect, it, vi } from 'vitest';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import { dialectProblems, toGlsl, toWgsl } from '../src/render/look/shader-dialect';
import * as forestShaders from '../src/render/look/forest-shaders';
import { HAZE, LAMP_CAPACITY, LIGHT_FUNCTIONS, SceneLight, TUNNEL_CAPACITY, TUNNEL_LAMPS } from '../src/render/look/scene-light';
import { BARRIER_LOOK, CONCRETE_LOOK, groundSeason, LAND_LOOK, landRegion, LITE_LOOKS, lookLike, ROAD_LOOK, STONE_LOOK } from '../src/render/look/surface-look';
import { EyeAdaptation, EXPOSURE_RANGE, eyeExposure, setExposure } from '../src/render/look/exposure';
import { tailShare } from '../src/render/vehicle-lights';
import { headlightNeed, LAMP_LEVELS, NightLights, streetNeed, type LitCar } from '../src/render/look/night-lights';
import { tunnelLightAt, tunnelPieces, Tunnels } from '../src/render/look/tunnels';
import { hillTowards, reachAt, reachFrom, sunReach, towardsReach } from '../src/render/look/valley-shade';
import { WINDSCREEN_PARTS } from '../src/render/look/windscreen-rain';
import { WEATHER_LEVELS, WEATHER_PARTS, WeatherVisual } from '../src/render/weather';
import { FOREST_LEVELS, treeDress } from '../src/render/look/forest';
import { shadeOpen } from '../src/render/look/sun-shadows';
import { VERGE_LEVELS, vergeBloom, vergeMix } from '../src/render/look/verge';
import { SnowCover } from '../src/render/snow-cover';
import { snowLineM } from '../src/world/snow-line';
import { QUALITY } from '../src/render/quality';
import type { WorldRoute } from '../src/world/route';
import { readdirSync, readFileSync } from 'node:fs';
import { TREE_SHEET, TREE_TABLE } from '../src/render/generated/trees';
import { WATER_FINISH, WATER_FUNCTIONS, withoutPictures } from '../src/render/look/water';
import { treePixels } from '../src/render/look/tree-pictures';
import { fightingFaces, type Face } from './support/fighting-faces';
import { oppositeAt } from '../src/world/medians';
import { raceWorld } from './support/ground-tiles';

const emptyScene = () => new Scene(new NullEngine());
const PARTS: Record<string, string> = { ...Object.fromEntries(Object.entries(forestShaders).filter((e): e is [string, string] => typeof e[1] === 'string')), LIGHT_FUNCTIONS, HAZE, ROAD_LOOK, LAND_LOOK, STONE_LOOK, CONCRETE_LOOK, BARRIER_LOOK, WATER_FUNCTIONS, WATER_FINISH, PLAIN_WATER: withoutPictures(WATER_FUNCTIONS + WATER_FINISH), ...WEATHER_PARTS, ...WINDSCREEN_PARTS, ...Object.fromEntries(Object.entries(LITE_LOOKS).map(([k, v]) => ['lite ' + k, v])) };

describe('one shader source for both graphics APIs', () => {
  it('keeps every part to the common language, with no name that either API reserves', () => {
    expect(Object.keys(PARTS).length).toBeGreaterThan(12);
    for (const [name, part] of Object.entries(PARTS)) expect(dialectProblems(part), name).toEqual([]);
  });
  it('finds what would compile in only one of them', () => {
    expect(dialectProblems('float from=1.;')).toEqual(['from is a reserved word']); expect(dialectProblems('vec2 cast=a;')).toHaveLength(1);
    expect(dialectProblems('float a=b>0.?1.:2.;')).toHaveLength(1); expect(dialectProblems('if(a>1.)b=2.;')).toHaveLength(1); expect(dialectProblems('float a=1.,b=2.;')).toHaveLength(1);
  });
  it('filters signed wheel and oil offsets without undefined powers or extra texture reads', () => {
    for (const convert of [toGlsl, toWgsl]) {
      const road = convert(ROAD_LOOK);
      expect(road).not.toContain('pow(');
      expect(road).toContain('trackOffset*trackOffset');
      expect(road).toContain('oilOffset*oilOffset');
      expect(convert(LITE_LOOKS.road)).toContain('pooled');
    }
    expect(LITE_LOOKS.road.match(/tex2\(/g)).toHaveLength(1);
  });
  it('writes the same sum in both', () => {
    const part = 'float a=tex2(noise,at/8.).x;vec3 b=mix(vec3(1.),vec3(a),.5);for(int i=0;i<3;i++){if(a>.5){break;}}';
    expect(toGlsl(part)).toContain('float a=texture(noise,at/8.).x;'); const wgsl = toWgsl(part);
    expect(wgsl).toContain('var a: f32=textureSample(noise,noiseSampler,at/8.).x;'); expect(wgsl).toContain('var b: vec3f=mix(vec3f(1.),vec3f(a),.5);'); expect(wgsl).toContain('for(var i: i32=0;');
  });
  it('attaches itself to every lit material made in the scene, and to none that is its own light', () => {
    const scene = emptyScene(); SceneLight.of(scene);
    for (const m of [new StandardMaterial('any', scene), new PBRMaterial('other', scene)]) expect(m.pluginManager?.getPlugin('SceneLight')).toBeTruthy();
    for (const name of ['sky-dome', 'lamp-glow', 'weather-falling']) expect(new StandardMaterial(name, scene).pluginManager?.getPlugin('SceneLight') ?? null).toBeNull();
    scene.dispose();
  });
});

describe('the eye', () => {
  it('opens up in the dark, though not all the way, and closes faster than it opens', () => {
    expect(eyeExposure(3.1)).toBeCloseTo(.92, 2); expect(eyeExposure(.6)).toBeGreaterThan(eyeExposure(3)); expect(eyeExposure(.6) * .6).toBeLessThan(eyeExposure(3) * 3); expect(eyeExposure(0)).toBe(EXPOSURE_RANGE[1]);
    const eye = new EyeAdaptation(); eye.step(1, .1); const up = eye.step(4, .1) / 1; eye.reset(); eye.step(4, .1); const down = 4 / eye.step(1, .1); expect(down).toBeGreaterThan(up);
  });
});

/** A straight road north with a tunnel from 1,000 to 1,200 m. */
const road = (lon: number, twin = false) => {
  const at = (s: number) => ({ chainage: s, x: 0, y: 10, z: s, heading: 0, width: 7.4, height: 10, lat: 49.6, lon, structure: s >= 1000 && s <= 1200 ? 'tunnel' as const : 'road' as const });
  return { id: 'fixture-tunnel', length: 3000, points: Array.from({ length: 301 }, (_, i) => at(i * 10)), sample: at, hasOppositeCarriageway: () => twin } as unknown as WorldRoute;
};
describe('tunnels', () => {
  it('stand where the route has them, faced after the place, in few straight pieces', () => {
    const canyon = tunnelPieces(road(-121.4)); expect(canyon.map(p => p.lining)).toEqual(canyon.map(() => 'canyon')); expect(canyon.length).toBeLessThan(6);
    expect(canyon[0]!.az).toBeCloseTo(1000); expect(canyon.at(-1)!.bz).toBeCloseTo(1200); expect(canyon.at(-1)!.to).toBeCloseTo(200);
    expect(tunnelPieces(road(-117.5))[0]!.lining).toBe('shed'); const city = tunnelPieces(road(-123, true)); expect(city.every(p => p.lining === 'tiled')).toBe(true); expect(new Set(city.map(p => Math.round(p.ax))).size).toBe(2);
  });
  it('are all there on the whole race road: the Cassiar Tunnel with its two bores too, and no wildlife overpass', async () => {
    const { route } = await raceWorld(), pieces = tunnelPieces(route), under = (km: number, aside = 0) => { const p = route.sample(km * 1000); return tunnelLightAt(pieces, p.x + Math.cos(p.heading) * aside, p.y + 1, p.z - Math.sin(p.heading) * aside); };
    expect([...new Set(pieces.map(p => p.lining))]).toEqual(['tiled', 'canyon', 'shed']);
    for (const km of [25.3, 25.6, 196, 218.2, 702.7]) { expect(under(km).open, `km ${km}`).toBeLessThan(.02); expect(under(km).lamps, `km ${km}`).toBeGreaterThan(.2); }
    // This gallery covers both roads of the divided highway: the far one, along the hill, is as dark as a tunnel, and ours stands beside the open bays.
    const far = oppositeAt(route, 730300, route.sample(730300).width).centreM, hill = under(730.3, far - 2), ours = under(730.3);
    expect(hill.open).toBeLessThan(.02); expect(hill.lamps).toBeGreaterThan(.2); expect(ours.open).toBeGreaterThan(.1); expect(ours.open).toBeLessThan(.3); expect(ours.lamps).toBeGreaterThan(.2);
    for (const km of [24.9, 26, 45, 891.96, 929.35]) expect(under(km), `km ${km}`).toEqual({ open: 1, lamps: 0 });
  });
  it('shut out the sky a little way in and light the road with their own lamps', () => {
    const pieces = tunnelPieces(road(-121.4)), at = (z: number) => tunnelLightAt(pieces, 0, 10.6, z);
    expect(at(900)).toEqual({ open: 1, lamps: 0 }); expect(at(1005).open).toBeGreaterThan(.4); expect(at(1100).open).toBeLessThan(.001); expect(at(1100).lamps).toBeGreaterThan(.2);
    expect(tunnelLightAt(pieces, 0, 40, 1100)).toEqual({ open: 1, lamps: 0 }); // on the hill above
  });
  it('move with the floating origin and never outgrow the table', () => {
    const near = new Tunnels(road(-121.4)).near({ x: 0, z: 1100 }, { x: 0, y: 0, z: 1024 }); expect(near[0]!.az).toBeLessThan(200); expect(near.length).toBeLessThanOrEqual(TUNNEL_CAPACITY); expect(new Tunnels(road(-121.4)).near({ x: 0, z: 2900 }, { x: 0, y: 0, z: 0 })).toEqual([]);
    for (const row of Object.values(TUNNEL_LAMPS)) expect(row.gapM).toBeGreaterThan(1);
  });
});

describe('lamps at night', () => {
  const car = (z: number, more: Partial<LitCar> = {}): LitCar => ({ x: 0, y: 0, z, forward: [0, 0, 1], right: [1, 0, 0], up: [0, 1, 0], halfLengthM: 2.3, halfWidthM: 1, braking: false, ...more });
  const night = (detail: number, cars: LitCar[], street = 1) => ({ eye: { x: 0, y: 3, z: -6 }, origin: { x: 0, y: 0, z: 0 }, headlights: 1, street, cars, beam: null, detail, fromInside: false });
  it('come on in the dark, in bad weather and in tunnels, and stay off on a clear day', () => {
    expect(headlightNeed(3, 0, 1)).toBe(0); expect(headlightNeed(.05, 0, 1)).toBe(1); expect(headlightNeed(2, .7, 1)).toBeGreaterThan(.5); expect(headlightNeed(3, 0, .01)).toBeGreaterThan(.9); expect(streetNeed(3)).toBe(0); expect(streetNeed(.05)).toBe(1);
  });
  it('light the road for every car that is near, the player first, within the level\'s number', () => {
    const scene = emptyScene(), lights = new NightLights(scene), cars = [car(60), car(0, { player: true }), ...Array.from({ length: 60 }, (_, i) => car(80 + i * 3))];
    for (let detail = 0; detail < LAMP_LEVELS.length; detail++) {
      const lamps = lights.update(night(detail, cars)); expect(lamps.length).toBeLessThanOrEqual(LAMP_LEVELS[detail]!.lamps); expect(lamps[0]!.kind).toBe('head'); expect(lamps[0]!.z).toBeCloseTo(2.35);
    }
    expect(LAMP_LEVELS.at(-1)!.lamps).toBeLessThanOrEqual(LAMP_CAPACITY); expect(lights.update({ ...night(5, cars), headlights: 0, street: 0 })).toEqual([]); lights.dispose(); scene.dispose();
  });
  it('submits only the actually visible lamp billboard triangles, not the whole reserved pool', () => {
    const scene=emptyScene(),lights=new NightLights(scene),mesh=(lights as unknown as {mesh:import('@babylonjs/core/Meshes/mesh').Mesh}).mesh;
    lights.update(night(5,[car(0,{player:true})],0));expect(lights.glows).toBe(2);
    expect(mesh.subMeshes[0]!.indexCount).toBe(12);
    lights.update(night(5,[car(0,{player:true}),car(50),car(70)],0));
    expect(lights.glows).toBe(6);expect(mesh.subMeshes[0]!.indexCount).toBe(36);
    lights.update({...night(5,[],0),headlights:0});
    expect(mesh.subMeshes[0]!.indexCount).toBe(0);expect(mesh.isEnabled()).toBe(false);
    lights.dispose();scene.dispose();
  });
  it('renders and bounds a changing active prefix of transparent lamp glows', () => {
    const scene=emptyScene(),lights=new NightLights(scene),mesh=scene.getMeshByName('lamp-glows')!;
    const camera=new FreeCamera('test-eye',new Vector3(0,3,-6),scene);camera.setTarget(new Vector3(0,0,50));scene.activeCamera=camera;
    try{
      for(const cars of [[car(30,{player:true})],[car(50,{player:true}),car(90)],[],[car(120,{player:true})]]){
        lights.update({...night(5,cars,0),headlights:cars.length?1:0});
        // RenderingGroup sorts transparent submeshes by their world-space bounding sphere.
        expect(()=>scene.render()).not.toThrow();
        if(!cars.length){expect(mesh.isEnabled()).toBe(false);continue;}
        const bounds=mesh.subMeshes[0]!.getBoundingInfo(),positions=mesh.getVerticesData('position')!;
        expect(bounds).toBeDefined();expect(bounds.boundingSphere.centerWorld.z).toBeGreaterThan(cars[0]!.z-4);
        for(let i=0;i<lights.glows*12;i+=3){
          const at=new Vector3(positions[i]!,positions[i+1]!,positions[i+2]!);
          expect(bounds.boundingBox.intersectsPoint(at)).toBe(true);
        }
      }
    }finally{lights.dispose();scene.dispose();}
  });
  it('does no car light distance work in clear daylight when no car has a lamp or brake signal on', () => {
    const scene=emptyScene(),lights=new NightLights(scene),cars=Array.from({length:61},(_,i)=>car(i*7,i===0?{player:true}:{}));
    const spy=vi.spyOn(Math,'hypot');
    try{
      expect(lights.update({...night(5,cars,0),headlights:0,daylight:3})).toEqual([]);
      expect(lights.glows).toBe(0);expect(spy.mock.calls.filter(a=>a.length===3)).toHaveLength(0);
    }finally{spy.mockRestore();lights.dispose();scene.dispose();}
  });
  it('ranks a dense set of cars using one distance measurement per car', () => {
    const scene = emptyScene(), lights = new NightLights(scene), cars = [car(0,{player:true}),...Array.from({length:60},(_,i)=>car(4000+((i*37)%60)*10))];
    const spy=vi.spyOn(Math,'hypot');
    try{
      const first=lights.update(night(5,cars,0));
      expect(first[0]!.kind).toBe('head');
      // The two player glows also measure their 3-D viewing distance.
      const distances=spy.mock.calls.filter(a=>a.length===3).length;
      expect(distances).toBeLessThanOrEqual(cars.length+2);
      expect((lights as unknown as {rankedCars:unknown[]}).rankedCars).toHaveLength(1);
      lights.update({...night(0,[car(500,{beaconS:.2})],0),headlights:0});
      expect(lights.glows).toBe(1); // Beacons have 700m reach independently of low-detail car glows.
    }finally{spy.mockRestore();lights.dispose();scene.dispose();}
  });
  it('dips high beams for cars ahead of the driver, not cars behind or the spectator camera', () => {
    const scene = emptyScene(), lights = new NightLights(scene), player = car(0, { player: true });
    const light = (other: LitCar, eyeZ = -6) => lights.update({ ...night(3, [player, other], 0), eye: { x: 0, y: 3, z: eyeZ } }).find(l => l.kind === 'head')!;
    expect(light(car(-50)).dy).toBeGreaterThan(0);
    expect(light(car(100)).dy).toBeLessThan(0);
    expect(light(car(100), -300).dy).toBeLessThan(0);
    lights.dispose(); scene.dispose();
  });
  it('shows brake lamp glows on a clear day without turning on dipped headlights', () => {
    const scene = emptyScene(), lights = new NightLights(scene);
    const daytime = (more: Partial<LitCar>) => ({ ...night(3, [car(0, more)], 0), headlights: 0, daylight: 3 });
    const lamps = lights.update(daytime({ braking: true }));
    expect(lamps).toEqual([]);
    expect(lights.glows).toBe(2);
    const rgb = (lights as unknown as { colours: Float32Array }).colours;
    expect(rgb[0]).toBeGreaterThan(.5); expect(rgb[1]).toBeLessThan(.1);
    lights.update(daytime({ braking: false })); expect(lights.glows).toBe(0);
    lights.update(daytime({ braking: true, wrecked: true })); expect(lights.glows).toBe(0);
    lights.dispose(); scene.dispose();
  });
  it('keeps tail lamps red where each surface gets its display colours by itself', () => {
    expect(tailShare(9.5, true)).toBe(1); expect(tailShare(.8, false)).toBe(1); expect(tailShare(9.5, false) * 9.5).toBeCloseTo(1);
    const scene = emptyScene(), lights = new NightLights(scene), glow = (tail?: number) => { lights.update({ ...night(1, [car(0, { player: true })], 0), ...(tail === undefined ? {} : { tail }) }); return [...(lights as unknown as { colours: Float32Array }).colours.slice(0, 3)]; };
    const full = glow(), held = glow(tailShare(9.5, false)); expect(full[0]).toBeGreaterThan(.3); for (let k = 0; k < 3; k++) expect(held[k]).toBeCloseTo(full[k]! / 9.5, 5);
    lights.dispose(); scene.dispose();
  });
  it('lights the street lamps of the tiles that are loaded, wherever the origin stands', () => {
    const scene = emptyScene(), lights = new NightLights(scene); lights.addStreetLamps('a', { heads: Float32Array.of(5, 9, 20, 1, 5, 9, 500, 1), anchor: { x: 0, y: 0, z: 2048 } });
    const lamps = lights.update({ ...night(3, []), origin: { x: 0, y: 0, z: 2048 } }); expect(lamps).toHaveLength(1); expect(lamps[0]).toMatchObject({ x: 5, y: 9, z: 20, kind: 'spot' }); expect(lights.glows).toBe(2);
    // Below Medium no lamp post is drawn, so none shines.
    expect(lights.update({ ...night(1, []), origin: { x: 0, y: 0, z: 2048 } })).toEqual([]); expect(lights.glows).toBe(0);
    lights.removeStreetLamps('a'); expect(lights.update(night(3, []))).toEqual([]); lights.dispose(); scene.dispose();
  });
  it('keeps street-lamp billboard area when the photo camera looks straight down', () => {
    const scene = emptyScene(), lights = new NightLights(scene);
    lights.addStreetLamps('a', { heads: Float32Array.of(5, 9, 20, 1), anchor: { x: 0, y: 0, z: 0 } });
    lights.update({ ...night(3, []), eye: { x: 5, y: 20, z: 20 } });
    expect(lights.glows).toBe(1);
    const p = (lights as unknown as { positions: Float32Array }).positions;
    const xExtent = Math.max(p[0]!,p[3]!,p[6]!,p[9]!) - Math.min(p[0]!,p[3]!,p[6]!,p[9]!);
    const zExtent = Math.max(p[2]!,p[5]!,p[8]!,p[11]!) - Math.min(p[2]!,p[5]!,p[8]!,p[11]!);
    expect(xExtent).toBeGreaterThan(1); expect(zExtent).toBeGreaterThan(1);
    lights.dispose(); scene.dispose();
  });
  it('lets the lamps of roadworks and crash scenes light what is round them, as bright as they are now', () => {
    const scene = emptyScene(), lights = new NightLights(scene), lamp = (z: number, level: number, poolM: number) => ({ x: 2, y: 3, z, color: [1, .5, 0] as const, level, poolM });
    const seen = (detail: number, ...works: ReturnType<typeof lamp>[]) => lights.update({ ...night(detail, []), works });
    expect(seen(3, lamp(20, 1, 6))).toMatchObject([{ kind: 'point', x: 2, y: 3, z: 20 }]); expect(seen(3, lamp(20, 1, 17))).toMatchObject([{ kind: 'spot', dy: -1 }]);
    expect(seen(3, lamp(20, .5, 6))[0]!.colour[0]).toBeCloseTo(seen(3, lamp(20, 1, 6))[0]!.colour[0] / 2);
    expect(seen(3, lamp(20, 0, 6), lamp(20, 1, 0), lamp(400, 1, 6))).toEqual([]); expect(seen(1, lamp(20, 1, 6))).toEqual([]); lights.dispose(); scene.dispose();
  });
});

describe('seasons and snow', () => {
  it('bares broadleaved trees in winter, turns them in autumn, and leaves the evergreens alone', () => {
    const maple = (look: Parameters<typeof treeDress>[1]) => treeDress('bigleaf-maple', look, .5, 100, -121.4), fir = (look: Parameters<typeof treeDress>[1]) => treeDress('douglas-fir', look, .5, 100, -121.4);
    expect(maple('winter').bare).toBe(true); expect(maple('summer').bare).toBe(false); expect(maple('autumn')).not.toEqual(maple('summer')); expect(fir('winter')).toEqual(fir('summer'));
    const larch = treeDress('western-larch', 'autumn', .5, 900, -118); expect(larch).not.toEqual(treeDress('western-larch', 'summer', .5, 900, -118));
    expect(groundSeason('autumn').leaves).toBeGreaterThan(groundSeason('summer').leaves);
  });
  it('lays snow down to the shared snow line, everywhere at Christmas, and as it falls', () => {
    const snow = new SnowCover(), plane = () => (Reflect.get(snow, 'state') as { plane: number[] }).plane, over = (y: number) => plane()[1]! * y + plane()[3]!;
    snow.setLook('winter'); expect(snow.amount).toBe(0); snow.setHeight(snowLineM('winter', -117.5), new Vector3(0, 50, 0), 1300, Vector3.Up()); expect(over(50)).toBeGreaterThan(1);
    snow.setHeight(snowLineM('winter', -123), new Vector3(0, 50, 0), 20, Vector3.Up()); expect(over(50)).toBeLessThan(-1); expect(over(1500)).toBeGreaterThan(.5);
    snow.setFallen(.6); expect(snow.amount).toBeCloseTo(.6); snow.setLook('christmas'); expect(snow.amount).toBe(1); snow.setHeight(-Infinity, Vector3.Zero(), 0, Vector3.Up()); expect(plane().every(Number.isFinite)).toBe(true);
  });
  it('leaves dry and mown stretches flowerless and delays alpine flowers (G23)', () => {
    expect(vergeBloom(-120.5, .95, 'summer', 0)).toBe(0);
    expect(vergeBloom(-116, .4, 'spring', .02)).toBe(0);
    expect(vergeBloom(-116, .4, 'summer', .02)).toBe(1);
    expect(vergeBloom(-122, .3, 'summer', .8)).toBe(0);
    expect(vergeMix(.3, 'spring', 0).filter(([tile]) => [4, 5, 6].includes(tile)).every(([, weight]) => !weight)).toBe(true);
  });
  it('grows green grass on the coast, straw inland, flowers in spring and none in winter', () => {
    const share = (straw: number, look: Parameters<typeof vergeMix>[1], tile: number) => { const mix = vergeMix(straw, look), all = mix.reduce((a, m) => a + m[1], 0); return mix.filter(m => m[0] === tile).reduce((a, m) => a + m[1], 0) / all; };
    expect(share(0, 'summer', 0)).toBeGreaterThan(.5); expect(share(.9, 'summer', 2)).toBeGreaterThan(.5); expect(share(.1, 'spring', 5)).toBeGreaterThan(share(.1, 'summer', 5)); expect(share(.1, 'winter', 5)).toBe(0);
    expect(landRegion({ lon: -121.3, lat: 50.4, heightM: 250, wet: .3 }).straw).toBeGreaterThan(landRegion({ lon: -123, lat: 49.3, heightM: 30, wet: .5 }).straw);
  });
});

describe('levels of detail', () => {
  it('lets some light into a shadow of the moon and none into one of the sun', () => {
    expect(shadeOpen(1)).toBe(0); expect(shadeOpen(0)).toBeGreaterThan(.4); expect(shadeOpen(0)).toBeLessThan(.7); expect(shadeOpen(.5)).toBeCloseTo(shadeOpen(0) / 2);
  });
  it('adds nothing at the lowest levels and more at every step', () => {
    expect(FOREST_LEVELS[0]!.fill).toBe(0); expect(VERGE_LEVELS[0]!.perM2 + VERGE_LEVELS[1]!.perM2).toBe(0);
    const up = (list: readonly number[]) => { for (let i = 1; i < list.length; i++) expect(list[i]!).toBeGreaterThanOrEqual(list[i - 1]!); expect(list.at(-1)!).toBeGreaterThan(list[2]!); };
    up(FOREST_LEVELS.map(l => l.fill)); up(FOREST_LEVELS.map(l => l.near)); up(VERGE_LEVELS.map(l => l.reachM)); up(LAMP_LEVELS.map(l => l.lamps)); up(WEATHER_LEVELS.map(l => l.near + l.far));
    expect(Object.values(QUALITY).map(p => p.detail)).toEqual([0, 1, 2, 3, 4, 5]);
  });
  it('drops more rain at a higher level, none when it is dry, and spray only behind cars on a wet road', () => {
    const scene = emptyScene(), visual = new WeatherVisual(scene), rain = { kind: 'rain', intensity: 1, windMps: 4, fog: 0, wetness: 1 } as Parameters<WeatherVisual['update']>[0], at = Vector3.Zero(), last: number[] = [];
    for (const profile of Object.values(QUALITY)) { visual.setQuality(profile); visual.update(rain, 5, at); last.push(visual.count); } for (let i = 1; i < 6; i++) expect(last[i]!).toBeGreaterThan(last[i - 1]!);
    const around = (wetness: number) => ({ origin: at, velocity: { x: 0, y: 0, z: 40 }, ground: at, groundUp: Vector3.Up(), light: [.5, .5, .5] as const, wetness, spray: [{ x: 0, y: 0, z: 0, fx: 0, fy: 0, fz: 1, speed: 40 }] });
    const clear = { ...rain, kind: 'clear' as const, intensity: 0 }; visual.update(clear, 5, at, around(0)); expect(visual.count).toBe(0); visual.update(clear, 5, at, around(1)); expect(visual.count).toBe(WEATHER_LEVELS[5]!.puffs);
    visual.dispose(); scene.dispose();
  });
  it('picks the sharpness of plain rock by the size of a pixel, on a small screen as on a large one', () => {
    // By distance alone a cliff was sparkling noise at Low on anything under a tall screen.
    const read = /tex2Lod\(lookRock,([^,]+),(.*?)\)\.xyz/.exec(LITE_LOOKS.land)!; expect(read[2]).toContain('grain'); expect(read[2]).not.toContain('away');
    expect(LITE_LOOKS.land).toMatch(/spread=fwidth\(slAt\);float grain=/); expect(LITE_LOOKS.land.indexOf('fwidth(')).toBeLessThan(LITE_LOOKS.land.indexOf('if(bare>.02)'));
  });
  it('gives the road its look in both material kinds', () => {
    const scene = emptyScene(); SceneLight.of(scene); const pbr = new PBRMaterial('road', scene), plain = new StandardMaterial('road-plain', scene); lookLike(scene, 'road', pbr, plain);
    for (const m of [pbr, plain]) expect(m.pluginManager?.getPlugin('Surface-road')).toBeTruthy(); scene.dispose();
  });
});

describe('grown trees', () => {
  it('have no two boughs lying in one plane, which would flicker', () => {
    const file = readdirSync('public/art/trees').find((name) => /^near-[0-9a-f]+\.bin$/.test(name))!, bytes = readFileSync(`public/art/trees/${file}`), view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let faces = 0;
    for (const row of TREE_TABLE) {
      const [from, count] = row.vertices, [first, indices] = row.indices, index = Array.from({ length: indices }, (_, i) => view.getUint16(first + i * 2, true));
      // One bough is one patch of joined triangles.
      const parent = Array.from({ length: count }, (_, i) => i), root = (i: number): number => parent[i] === i ? i : (parent[i] = root(parent[i]!));
      for (let i = 0; i < indices; i += 3) { parent[root(index[i + 1]!)] = root(index[i]!); parent[root(index[i + 2]!)] = root(index[i]!); }
      const corner = (i: number) => [0, 4, 8].map((k) => view.getFloat32(from + i * 24 + k, true)) as [number, number, number];
      const list: Face[] = [];
      for (let i = 0; i < indices; i += 3) list.push({ corners: [corner(index[i]!), corner(index[i + 1]!), corner(index[i + 2]!)], look: String(root(index[i]!)), name: `${row.key} ${root(index[i]!)}`, bothSides: true });
      faces += list.length;
      expect(fightingFaces(list, { nearM: .001, leastM2: .05, cellM: .5 }).map((f) => `${f.names.join(' and ')}: ${f.areaM2.toFixed(3)} m2`), row.key).toEqual([]);
    }
    expect(faces).toBeGreaterThan(10_000);
  });
});

describe('tree pictures for the woods beyond', () => {
  it('cut one tree out of the sheets, as dark as it is and with its cover', () => {
    const { farColumns, farRows } = TREE_SHEET, w = farColumns * 2, h = farRows * 4, sheet = () => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h }), colour = sheet(), shape = sheet();
    // Model 9, second side: tile 19, so column 3 of the second row.
    const at = ((1 * 4 + 1) * w + 3 * 2 + 1) * 4; colour.data.set([200, 100, 50, 255], at); shape.data.set([0, 0, 180, 255], at);
    const one = treePixels(colour, shape, 9, 1), o = (1 * 2 + 1) * 4;
    expect([one.width, one.height]).toEqual([2, 4]); expect(one.data[o + 3]).toBe(180); expect(one.data[o]).toBeLessThan(140); expect(one.data[o]).toBeGreaterThan(120);
    expect(one.data.filter((v) => v > 0)).toHaveLength(4);
  });
});

describe('a low sun in the mountains', () => {
  // A ridge 1,000 m higher runs north to south 4.6 km to the west.
  const ridge = (_lat: number, lon: number) => Math.abs((lon + 120) * 111_320 * Math.cos(50 * Math.PI / 180) + 4600) < 500 ? 1300 : 300, up = { x: 0, y: 1, z: 0 };
  const west = (deg: number) => ({ x: -Math.cos(deg * Math.PI / 180), y: Math.sin(deg * Math.PI / 180), z: 0 });
  it('leaves the valley in shade while the slopes above still have the sun', () => {
    const hill = hillTowards(west(6), 50, -120, 300, ridge)!, reach = sunReach(west(6), hill, up);
    expect(hill.distanceM).toBe(4600); expect(hill.riseM).toBeGreaterThan(990);
    expect(reachAt(reach, { x: 0, y: 0, z: 0 })).toBe(0); expect(reachAt(reach, { x: 0, y: 700, z: 0 })).toBe(1);
  });
  it('shades nothing at midday, on the plains, or towards the open side', () => {
    expect(sunReach(west(60), hillTowards(west(60), 50, -120, 300, ridge), up)).toEqual([0, 0, 0, 1]);
    expect(reachAt(sunReach(west(20), hillTowards(west(20), 50, -120, 300, ridge), up), { x: 0, y: 0, z: 0 })).toBe(1);
    expect(hillTowards({ x: 1, y: .1, z: 0 }, 50, -120, 300, ridge)).toBeNull();
    expect(hillTowards(west(6), 50, -120, 300, () => null)).toBeNull();
  });
  it('gives the same answer wherever the scene has its origin', () => {
    const reach = towardsReach([0, 0, 0, 1], sunReach(west(6), hillTowards(west(6), 50, -120, 300, ridge), up), .7);
    for (const y of [0, 200, 420]) expect(reachAt(reachFrom(reach, { x: 9000, y: -40, z: 77 }), { x: 9000, y: y - 40, z: 77 })).toBeCloseTo(reachAt(reach, { x: 0, y, z: 0 }), 9);
  });
});

describe('the eye getting used to the light', () => {
  it('marks no material for a new check when the exposure moves', () => {
    const scene = emptyScene(), config = scene.imageProcessingConfiguration; setExposure(config, 1.4);
    let told = 0; config.onUpdateParameters.add(() => { told++; });
    for (const value of [1.41, 1.2, 1, .93, 4, 1.0001]) { setExposure(config, value); expect(config.exposure).toBeCloseTo(value, 2); }
    expect(told).toBe(0); scene.dispose();
  });
});
