import { describe, expect, it } from 'vitest';
import { barriers, roadFences, type RoadFencePoint } from '../src/world/land-barriers';
import { RAIL_LINES } from '../src/world/generated/land-cells';
import { BARRIERS, LAND, STREETS, THINGS } from '../src/world/land-classes';
import { LAND_STEP_M, OpenCell, landHash, useOfSquare, type LandCell } from '../src/world/land-map';
import { CARD, CARD_MODE, TREES_BY_LOOK_M, scatterLand, type LandCardPart } from '../src/world/land-scatter';
import { buildThings, FACE, ThingBuilder, type LandThingPart, type ThingsInput } from '../src/world/land-things';
import { frontage as buildFrontage, rearYards } from '../src/world/land-homes';
import { footprintShape } from '../src/world/building-kinds';
import { roadsideMemorials } from '../src/world/land-notices';
import { raceWorld } from './support/ground-tiles';
import { LandUse } from '../src/world/land-use';
import { parkedCars, STOCK, STOCK_LENGTH_M, TRAIN_SPACING_M, buildStock, trainOf, trainsBetween } from '../src/world/rolling-stock';
import { fightingFaces, type Face } from './support/fighting-faces';
import { SurfaceSampler } from '../src/world/surface-sampler';
import {localVerticalAt} from '../src/world/race-vertical';
import {RACE_FRAME_ORIGIN} from '../src/race/legs';
import { CAR_REACH_M } from '../src/world/solid-land';
import { ANIMALS, ANIMAL_STRIDE, buildAnimal, POSES } from '../src/world/wildlife';

/** Points as a land cell stores them: steps from the one before. */
const steps = (...points: readonly (readonly [number, number])[]) => { let u = 0, v = 0; return points.flatMap(([x, z]) => { const a = Math.round(x / LAND_STEP_M), b = Math.round(z / LAND_STEP_M), out = [a - u, b - v]; u = a; v = b; return out; }); };
const box = (x0: number, z0: number, x1: number, z1: number) => [steps([x0, z0], [x1, z0], [x1, z1], [x0, z1], [x0, z0])];
/** A road runs north along x = 500: corn and a wood on its east side, a river, a street and a railway on its west side. */
const data: LandCell = {
  schema: 'tcr-land-cell/1', i: 0, j: 0, region: 'valley',
  land: [[LAND.field, box(520, 0, 800, 500), 'corn', 0, 7, 8], [LAND.wood, box(520, 500, 1000, 1000)], [LAND.pasture, box(0, 0, 300, 1000), '', 0, 9, 30], [LAND.water, box(380, 0, 420, 1000)]],
  streets: [[STREETS.minor, 40, 0, steps([340, 0], [340, 1000]), 1]], rails: [[0, 0, steps([450, 0], [450, 1000]), 0, 5000, 6000]], rivers: [], power: [[25, steps(...Array.from({ length: 16 }, (_, k) => [360, 10 + k * 60] as const))]],
  barriers: [[BARRIERS.chainLink, 0, steps([482, 100], [482, 160])]], buildings: [], things: [],
};
const cell = new OpenCell(data), use = new LandUse(new Map([['0,0', useOfSquare([cell], 0, 0)]]), [cell]);
const flat = { positions: [0, 5, 0, 1000, 5, 0, 1000, 5, 1000, 0, 5, 1000], indices: [0, 2, 1, 0, 3, 2] }, sampler = new SurfaceSampler([flat], 48), anchor = { x: 0, y: 0, z: 0 }, bounds = { x0: 0, z0: 0, x1: 1000, z1: 1000 };
const beyondVerge = (x: number) => Math.abs(x - 500) - 16, toRoad = (x: number) => ({ x: x < 500 ? 1 : -1, z: 0 });
const input = (more: Partial<ThingsInput> = {}): ThingsInput => ({ cells: [cell], use, region: 'valley', sampler, anchor, bounds, beyondVerge, toRoad, taken: () => false, built: () => false, lowWire: () => false, railDeck: () => undefined, clearing: (x, z) => ({ x, z }), highwayLamps: [], highwayPoles: [], roadFence: [], ...more });
const cards = () => scatterLand({ use, region: 'valley', sampler, anchor, bounds, beyondVerge, taken: () => false, room: () => Infinity, bushTaken: () => false, trees: [], cardWidthM: () => 8, broadleaf: () => false });
/** Feet of the cards with a layer and a mode. */
const feet = (parts: readonly LandCardPart[], want: (layer: number, mode: number) => boolean) => parts.flatMap(p => { const out: [number, number, number][] = []; for (let v = 0; v * 3 < p.positions.length; v += 4) if (want(p.kind[v * 4]!, p.kind[v * 4 + 1]!)) out.push([p.positions[v * 3]!, p.positions[v * 3 + 1]!, p.positions[v * 3 + 2]!]); return out; });

it('gives identical mapped building footprints different appearances in different map cells, without changing their solids', () => {
  const houseAt = (i: number) => {
    const home = new OpenCell({ ...data, i, region: 'metro', land: [], streets: [], rails: [], rivers: [], power: [], barriers: [], buildings: [[400, 400, 24, 16, 0, 38, 0]], things: [] });
    const result = buildThings(input({ cells: [home], use: new LandUse(new Map(), [home]), region: 'metro', anchor: { x: home.x, y: 0, z: home.z },
      bounds: { x0: home.x, x1: home.x + 1000, z0: home.z, z1: home.z + 1000 }, beyondVerge: () => 100 }));
    const part = result.parts.find(p => p.colours.some((v, n) => n % 4 === 3 && v === FACE.house))!;
    expect(part).toBeDefined();
    return { geometry: [...part.positions], indices: [...part.indices], solids: [...result.solids], walls: part.walls, look: [...part.colours, ...part.coords] };
  };
  const copies = Array.from({ length: 5 }, (_, i) => houseAt(i - 2));
  expect(copies[2]!.solids.length).toBeGreaterThan(0);
  for (const copy of copies) {
    expect(copy.geometry).toEqual(copies[2]!.geometry);
    expect(copy.indices).toEqual(copies[2]!.indices);
    expect(copy.solids).toEqual(copies[2]!.solids);
    expect(copy.walls).toEqual(copies[2]!.walls);
  }
  expect(new Set(copies.map(copy => JSON.stringify(copy.look))).size).toBeGreaterThan(2);
  expect(houseAt(-2)).toEqual(copies[0]);
});

describe('what grows on the land (D37, G29)', () => {
  it('grows the same every time, on its own ground', () => { const a = cards(); expect(a).toEqual(cards()); expect(feet(a, () => true).every(([, y]) => y > 2 && y < 6)).toBe(true); });
  it('stands corn in rows on the corn field alone, and woods in the wood', () => {
    const parts = cards(), corn = feet(parts, layer => layer === CARD.corn); expect(corn.length).toBeGreaterThan(50); expect(corn.every(([x, , z]) => x >= 520 && x <= 800 && z >= 0 && z <= 500)).toBe(true);
    const woods = feet(parts, (layer, mode) => layer <= CARD.aspen && mode !== CARD_MODE.low && layer !== CARD.pine); expect(woods.filter(([x, , z]) => x > 520 && z > 500).length).toBeGreaterThan(20);
  });
  it('keeps individually scattered outer forest trees beyond the near forest boundary', () => {
    // Dry mapped woodland takes the individual-tree path, where the parent
    // grid point can be beyond the boundary but a jittered child is not.
    const dry = new OpenCell({ ...data, region: 'dry-thompson', land: [[LAND.wood, box(0, 0, 1000, 1000)]], streets: [], rails: [], rivers: [], power: [], barriers: [] });
    const close: number[] = [], mapped = new LandUse(new Map([['0,0', useOfSquare([dry], 0, 0)]]), [dry]);
    const result = scatterLand({ use: mapped, region: 'dry-thompson', sampler, anchor, bounds, beyondVerge: x => x, taken: () => false, room: () => Infinity, bushTaken: () => false, trees: [], close, cardWidthM: () => 8, broadleaf: () => false });
    const trees = feet(result, (layer,mode)=>layer >= CARD.species && mode!==CARD_MODE.low);
    expect(trees.length).toBeGreaterThan(100);
    expect(trees.filter(([x])=>x < TREES_BY_LOOK_M)).toEqual([]);
    const solid = [];
    for(let i=0;i<close.length;i+=5)solid.push(close[i]!);
    expect(solid.length).toBeGreaterThan(20);
    expect(solid.filter(x=>x < TREES_BY_LOOK_M || x >= CAR_REACH_M)).toEqual([]);
    expect(feet(result,(layer,mode)=>layer >= CARD.species && mode===CARD_MODE.beyondClose).every(([x])=>x>=TREES_BY_LOOK_M&&x<CAR_REACH_M)).toBe(true);
  });
  it('mirrors repeated individual tree portraits deterministically without changing their species or placement',()=>{
    const trees=Array.from({length:32},(_,i)=>({x:100+i*12,y:5,z:400,speciesIndex:5,heightM:20,species:'tree'}));
    const own=(origin:{x:number;y:number;z:number})=>{
      const parts=scatterLand({use,region:'valley',sampler,anchor:origin,bounds,beyondVerge:()=>null,taken:()=>false,room:()=>Infinity,bushTaken:()=>false,trees,cardWidthM:()=>8,broadleaf:()=>false});
      return parts.flatMap(p=>Array.from({length:p.positions.length/12},(_,i)=>{
        const k=i*16,j=i*12;
        return {x:p.positions[j]!+origin.x,y:p.positions[j+1]!+origin.y,z:p.positions[j+2]!+origin.z,layer:p.kind[k]!,mode:p.kind[k+1]!,u:[p.shape[k+2]!,p.shape[k+6]!]};
      })).filter(p=>p.layer===CARD.species+(5>>2)).sort((a,b)=>a.x-b.x);
    };
    const result=own(anchor);expect(result).toHaveLength(trees.length);
    expect(result.map(p=>p.x)).toEqual(trees.map(p=>p.x));
    expect(result.every(p=>Math.abs(p.y-4.9)<1e-5&&p.z===400&&p.mode===CARD_MODE.beyondTrees)).toBe(true);
    expect(result.filter(p=>p.u[0]!<p.u[1]!).length).toBeGreaterThan(5);
    expect(result.filter(p=>p.u[0]!>p.u[1]!).length).toBeGreaterThan(5);
    expect(result.every(p=>Math.abs(Math.min(...p.u)-.254)<1e-6&&Math.abs(Math.max(...p.u)-.496)<1e-6)).toBe(true);
    expect(own({x:64,y:0,z:32})).toEqual(result);
  });
  it('classifies woodland slopes by geographic vertical near Banff rather than frame Y',()=>{
    const frame=new LocalFrame(RACE_FRAME_ORIGIN),at=frame.toLocal({lat:51.18,lon:-115.57,height:1400}),up=localVerticalAt(frame,at).up;
    const mapped=new LandUse(new Map());mapped.at=()=>LAND.wood;
    const bounds={x0:at.x-230,x1:at.x+230,z0:at.z-230,z1:at.z+230};
    const normal=(y:number,sign:number)=>({x:sign*Math.sqrt(1-y*y),y,z:0});
    const gentler=normal(.61,1),steeper=normal(.63,-1);
    expect(gentler.x*up.x+gentler.y*up.y).toBeGreaterThan(.62);
    expect(steeper.x*up.x+steeper.y*up.y).toBeLessThan(.62);
    const grow=(normal:typeof gentler)=>{
      const sampler={sample:()=>({height:0,normal,surfaceIndex:0,triangleIndex:0,barycentric:[1,0,0] as const}),sampleHeight:()=>0};
      const parts=scatterLand({route:{frame} as WorldRoute,use:mapped,region:'rockies',sampler,anchor:at,bounds,beyondVerge:()=>300,taken:()=>false,room:()=>60,bushTaken:()=>false,trees:[],cardWidthM:()=>8,broadleaf:()=>false});
      return feet(parts,(layer,mode)=>layer>=CARD.species&&mode!==CARD_MODE.low).length;
    };
    expect(grow(gentler)).toBeGreaterThan(20);
    expect(grow(steeper)).toBe(0);
  });
  it('plants nothing in water, on streets or on the tracks', () => {
    for (const [x, , z] of feet(cards(), () => true)) expect([LAND.water, LAND.street, LAND.rail]).not.toContain(use.at(x, z));
  });
});

describe('what stands on the land (D37, G29)', () => {
  it('builds the same every time, with lamps, poles, wires, a fence and a track', () => {
    const a = buildThings(input()), b = buildThings(input()); expect(a.parts).toEqual(b.parts); expect(a.lamps.length).toBeGreaterThan(3); expect(a.parts.some(p => p.fine)).toBe(true);
    expect(a.rails).toHaveLength(1); expect(a.rails[0]!.main).toBe(true); expect(a.rails[0]!.along[0]).toBeCloseTo(5000); expect(a.rails[0]!.along.at(-1)).toBeCloseTo(6000, 0);
    for (const part of a.parts) { expect(part.positions.every(Number.isFinite)).toBe(true); expect(Math.max(...part.indices)).toBeLessThan(part.positions.length / 3); }
  });
  it('hangs wires between the mapped poles and above the ground', () => {
    const wires = buildThings(input({ cells: [new OpenCell({ ...data, barriers: [], rails: [], streets: [] })] })).parts.filter(p => p.fine); let high = 0, low = Infinity;
    for (const p of wires) for (let k = 1; k < p.positions.length; k += 3) { high = Math.max(high, p.positions[k]!); low = Math.min(low, p.positions[k]!); }
    expect(high).toBeGreaterThan(13); expect(high).toBeLessThan(20); expect(low).toBeGreaterThan(4);
  });
  const run = (game: boolean, x: number): RoadFencePoint[] => Array.from({ length: 41 }, (_, k) => ({ x, z: 100 + k * 5, outX: x > 500 ? 1 : -1, outZ: 0, game, first: k === 0 }));
  const fence = (points: RoadFencePoint[], taken: ThingsInput['taken'] = () => false) => { const out = new ThingBuilder(); roadFences(input({ roadFence: points, taken }), out, (x, z) => sampler.sampleHeight(x, z)); return out.finish(); };
  it('fences farms with low wire and Banff with a tall one, and leaves the rest open', () => {
    const top = (parts: ReturnType<typeof fence>) => Math.max(...parts.flatMap(p => [...p.positions].filter((_, k) => k % 3 === 1))) - 5;
    for(const part of fence(run(true,517)))expect(part.firm).toBe(part.indices.length);
    expect(top(fence(run(false, 517)))).toBeCloseTo(1.25, 1); expect(top(fence(run(true, 517)))).toBeCloseTo(2.75, 1);
    expect(fence(run(false, 460))).toHaveLength(0); expect(fence(run(true, 400))).toHaveLength(0); expect(fence(run(true, 517), () => true)).toHaveLength(0);
  });
});

describe('trains (D37, G29)', () => {
  it('has a model for every car, on its wheels and no longer than its place in the train', () => {
    for (const kind of STOCK) { const { positions } = buildStock(kind); let long = 0, low = Infinity; for (let k = 0; k < positions.length; k += 3) { long = Math.max(long, Math.abs(positions[k]!)); low = Math.min(low, positions[k + 1]!); } expect(long * 2).toBeLessThanOrEqual(STOCK_LENGTH_M[kind] + .3); expect(low).toBeGreaterThan(-1.6); }
  });
  it('follows from the time alone, keeps its distance and never jumps', () => {
    const line = 0, length = RAIL_LINES[line]!; expect(length).toBeGreaterThan(300_000);
    for (const t of [0, 500, 90_000, 1e6]) { const trains = trainsBetween(line, length, t, 0, length); expect(trains).toEqual(trainsBetween(line, length, t, 0, length)); expect(trains.length).toBeGreaterThan(8);
      const fronts = trains.map(x => x.frontM).sort((a, b) => a - b); fronts.slice(1).forEach((m, k) => { expect(m - fronts[k]!).toBeGreaterThan(TRAIN_SPACING_M - 1); }); expect(new Set(trains.map(x => x.way)).size).toBe(1); }
    const at = (t: number) => new Map(trainsBetween(line, length, t, 5000, length - 5000).map(x => [x.n, x.frontM])), now = at(1000), next = at(1001);
    for (const [n, m] of now) if (next.has(n)) expect(Math.abs(next.get(n)! - m)).toBeLessThan(26);
  });
  it('couples its cars without a gap or an overlap', () => {
    for (let n = 0; n < 12; n++) { const { cars, behind, lengthM } = trainOf(3, n); expect(lengthM).toBeLessThan(2200); for (let k = 1; k < cars.length; k++) expect(behind[k]! - behind[k - 1]!).toBeCloseTo((STOCK_LENGTH_M[cars[k]!] + STOCK_LENGTH_M[cars[k - 1]!]) / 2, 2); }
  });
  it('parks cars inside their siding', () => { let some = 0; for (let seed = 0; seed < 40; seed++) for (const { car, atM } of parkedCars(seed, 600)) { some++; expect(atM - STOCK_LENGTH_M[car] / 2).toBeGreaterThan(0); expect(atM + STOCK_LENGTH_M[car] / 2).toBeLessThan(600); } expect(some).toBeGreaterThan(20); });
});

describe('animals (D37, G29)', () => {
  it('has every animal in every pose, standing on the ground', () => { for (const kind of ANIMALS) for (const pose of POSES) { const { positions } = buildAnimal(kind, pose); let low = Infinity, high = 0; for (let k = 1; k < positions.length; k += 3) { low = Math.min(low, positions[k]!); high = Math.max(high, positions[k]!); } expect(Math.abs(low)).toBeLessThan(.25); expect(high).toBeGreaterThan(.4); expect(high).toBeLessThan(3.2); } });
  it('puts cattle on the pasture, clear of the road, and lets them run away from it', () => {
    // A wide pasture, so that some herd is certain to be on it.
    const wide = new OpenCell({ ...data, land: [[LAND.pasture, box(0, 0, 1000, 1000), '', 0, 9, 100]], streets: [], rails: [], power: [], barriers: [] }), { animals } = buildThings(input({ cells: [wide], use: new LandUse(new Map([['0,0', useOfSquare([wide], 0, 0)]]), [wide]) }));
    expect(animals.length % ANIMAL_STRIDE).toBe(0); expect(animals.length).toBeGreaterThan(0);
    for (let k = 0; k < animals.length; k += ANIMAL_STRIDE) { const x0 = animals[k + 2]!, x4 = animals[k + ANIMAL_STRIDE - 3]!; expect(beyondVerge(x0)).toBeGreaterThanOrEqual(9); expect(Math.abs(x4 - 500)).toBeGreaterThanOrEqual(Math.abs(x0 - 500) - .01); }
  });
});

/** The triangles of parts, each with its colour and kind. Lines turn to the camera, so they lie in no plane of their own. */
function* facesOf(parts: readonly LandThingPart[], name: string): Generator<Face> {
  for (const p of parts) for (let k = 0; k < p.indices.length; k += 3) {
    const v = [p.indices[k]!, p.indices[k + 1]!, p.indices[k + 2]!]; if (p.colours[v[0]! * 4 + 3] === FACE.line) continue;
    yield { corners: v.map(i => [p.positions[i * 3]!, p.positions[i * 3 + 1]!, p.positions[i * 3 + 2]!] as const), look: [...p.colours.slice(v[0]! * 4, v[0]! * 4 + 4)].join(), name: `${name}:${k / 3}`, bothSides: true };
  }
}
describe('no two faces lie in one plane, so nothing flickers (G15)', () => {
  it.each(STOCK.map(kind => [kind]))('on a %s', kind => { expect(fightingFaces(facesOf([buildStock(kind)], kind), { nearM: .02, leastM2: .01, cellM: 2 })).toEqual([]); });
  it('on any animal', () => { for (const kind of ANIMALS) expect(fightingFaces(facesOf([buildAnimal(kind, 'stand')], kind), { nearM: .001, leastM2: .002, cellM: .5 })).toEqual([]); });
  it('among buildings, pylons, lamps, fences, parked cars and tracks', () => {
    const kinds = [0, 1, 2, 3, 4, 5, 6], town = new OpenCell({ ...data, buildings: kinds.flatMap(kind => [0, 1, 2].map(n => [Math.round((60 + kind * 38) / LAND_STEP_M), Math.round((80 + n * 60) / LAND_STEP_M), 40 + n * 12, 24, kind * 23 + n * 40, n ? 0 : 75, kind] as const)), things: [[0, 1300, 300, 0, 60], [1, 1340, 380, 0, 90], [2, 1380, 460, 0, 0], [3, 1420, 540, 0, 0], [4, 1460, 620, 0, 0], [8, 1500, 700, 0, 0]], power: [[230, steps([30, 10], [30, 300], [30, 600])]] });
    const { parts } = buildThings(input({ cells: [town] })); expect(fightingFaces(facesOf(parts, 'land'), { nearM: .02, leastM2: .02, cellM: 16 }).slice(0, 5)).toEqual([]);
  });
});

import { postBends, roadsidePosts } from '../src/world/roadside-damage';

it.each([BARRIERS.chainLink,BARRIERS.railFence,BARRIERS.boardFence])('bends mapped fence %i without a second fixed wall', kind=>{
  const build=(barriers:LandCell['barriers'])=>buildThings(input({cells:[new OpenCell({...data,barriers})]}));
  const bare=build([]), things=build([[kind,0,steps([482,100],[482,160])]]);
  expect(things.solids).toEqual(bare.solids);
  for(const part of things.parts)for(const {start,end} of part.posts??[]){
    const inPanel=(i:number)=>i*3>=start&&i*3<end;
    expect(part.indices.slice(0,part.firm).some(inPanel)).toBe(true);
    expect(part.indices.slice(part.firm).some(inPanel)).toBe(false);
  }
  const panels=roadsidePosts(things,anchor).filter(p=>Math.abs(p.x-482)<.2);
  expect(panels.length).toBeGreaterThan(30);
  const before=things.parts.map(part=>part.positions.slice());
  const bend=postBends.get(panels[1]!)!;
  bend({dx:1,dz:0,seconds:1,angle:Math.PI/2});
  expect(things.parts.some((p,i)=>p.positions.some((v,k)=>Math.abs(v-before[i]![k]!)>.5))).toBe(true);
  bend();
  expect(things.parts.map(p=>p.positions)).toEqual(before);
});

import { bareGround, standsOnLand } from '../src/app/tile-land';
it('does not cover explicitly mapped bare ground and rock with new grass or trees',()=>{
 const mapped=new OpenCell({...data,land:[[LAND.bare,box(100,100,300,300)],[LAND.rock,box(500,100,700,300)],[LAND.wood,box(700,500,900,700)]],streets:[],rails:[],rivers:[],power:[],barriers:[]});
 const actual=new LandUse(new Map([['0,0',useOfSquare([mapped],0,0)]]),[mapped]);
 expect([[200,200],[600,200]].map(([x,z])=>[bareGround(actual)!(x,z),...[5,30,100].map(offsetM=>standsOnLand(actual,{x,z,offsetM}))])).toEqual([[true,false,false,false],[true,false,false,false]]);
 expect(bareGround(actual)!(800,600)).toBe(false);
 expect(standsOnLand(actual,{x:800,z:600,offsetM:30})).toBe(true);
});
it('leaves room for the interpolated shore beyond the last mapped water cell',()=>{
  expect(standsOnLand(use,{x:424,z:280,offsetM:5})).toBe(false);
  expect(standsOnLand(use,{x:432,z:280,offsetM:5})).toBe(true);
});

it('keeps both Hell’s Gate carriers clear and suppresses the entire span if a road is in the way', async () => {
  const { route } = await raceWorld();
  const upper = route.frame.toLocal({ lat: 49.7819646, lon: -121.4467922, height: 242 });
  const lower = route.frame.toLocal({ lat: 49.7803618, lon: -121.4505281, height: 125 });
  const span = Math.hypot(lower.x - upper.x, lower.z - upper.z);
  const run = (blocked: boolean) => {
    const out = new ThingBuilder();
    roadsideMemorials(input({
      route, anchor: upper, built: () => true,
      sampler: {
        sample: () => undefined,
        sampleHeight: (x, z) => {
          const t = Math.hypot(x, z) / span;
          return t < .08 ? 0 : -160 * (t - .08) / .92;
        },
      },
      lowWire: (x, _, z) => blocked && Math.abs(Math.hypot(x - upper.x, z - upper.z) - span / 2) < 3,
    }), out);
    return out.finish();
  };
  expect(run(false).some(part => part.fine)).toBe(true);
  expect(run(true)).toEqual([]);
}, 90000);

it('gives a drawn house canopy and its structural supports matching colliders and visible firm faces', () => {
  const ring = [{ x: 194, z: 196 }, { x: 206, z: 196 }, { x: 206, z: 204 }, { x: 194, z: 204 }];
  const home = { id: 'fixture-home', ring, baseY: 5, topY: 10, bbox: [194, 196, 206, 204] as const, shape: footprintShape(ring), kind: 'house' as const, facing: { x: 0, z: 1 } };
  const out = new ThingBuilder();
  buildFrontage(input({ buildings: [home], beyondVerge: () => 20 }), out);
  const solids = Array.from({ length: out.solidCount }, (_, i) => [...out.standing.slice(i * 8, i * 8 + 8)]);
  expect(solids).toHaveLength(3);
  const roof = solids.find(s => s[3]! > 2);
  expect(roof).toBeDefined();
  expect(roof![0]).toBeCloseTo(200);
  expect(roof![1]).toBeCloseTo(7.48, 4);
  expect(roof![2]).toBeCloseTo(205.35, 3);
  expect(roof![3]).toBeCloseTo(2.8, 4);
  expect(roof![4]).toBeCloseTo(1);
  expect(roof![5]).toBeCloseTo(.16, 4);
  const posts = solids.filter(s => s !== roof).sort((a,b)=>a[0]!-b[0]!);
  expect(posts[0]![0]).toBeCloseTo(197.55, 3);
  expect(posts[1]![0]).toBeCloseTo(202.45, 3);
  for (const post of posts) {
    expect(post[1]).toBeCloseTo(5);
    expect(post[2]).toBeCloseTo(206.15, 3);
    expect(post[3]).toBeCloseTo(.08, 4);
    expect(post[4]).toBeCloseTo(.08, 4);
    expect(post[5]).toBeCloseTo(2.48, 4);
  }
  const firm = out.finish().filter(part=>part.firm).map(part=>({...part,indices:part.indices.slice(0,part.firm)}));
  expect(firm.reduce((sum, part) => sum + part.firm, 0)).toBeGreaterThan(36);
  expect(fightingFaces(facesOf(firm, 'canopy'), {nearM:.002,leastM2:.002,cellM:2})).toEqual([]);
});


it('does not build an invisible solid cylinder from duplicate mapped wall vertices', () => {
  const run = (...points: readonly (readonly [number, number])[]) => {
    const out = new ThingBuilder(), source = new OpenCell({ ...data, barriers: [[BARRIERS.wall, 0, steps(...points)]] });
    barriers(input({ cells: [source] }), out, (x, z) => sampler.sampleHeight(x, z));
    return { solids: Array.from(out.standing), indices: out.finish().reduce((n, part) => n + part.indices.length, 0) };
  };
  expect(run([482, 100], [482, 100])).toEqual({ solids: [], indices: 0 });
  const valid = run([482, 100], [482, 160]);
  expect(valid.indices).toBeGreaterThan(0);
  expect(run([482, 100], [482, 100], [482, 160], [482, 160])).toEqual(valid);
});

it('assigns each disturbance stump to exactly one adjacent forest tile', async () => {
  const { forestWork } = await import('../src/world/forest-work');
  const build = (x0: number, x1: number) => {
    const out = new ThingBuilder();
    const woodland = { at: () => LAND.wood, region: () => null, disturbance: () => 2 } as unknown as LandUse;
    forestWork(input({ region: 'rockies', cells: [], use: woodland, bounds: { x0, x1, z0: 100, z1: 200 }, beyondVerge: () => 30 }), out);
    return Array.from({ length: out.standing.length / 8 }, (_, i) => ({ x: out.standing[i * 8]!, z: out.standing[i * 8 + 2]! }));
  };
  const left = build(400, 500), right = build(500, 600);
  expect(left.length).toBeGreaterThan(0);
  expect(right.length).toBeGreaterThan(0);
  expect(left.every(p => p.x >= 400 && p.x < 500 && p.z >= 100 && p.z < 200)).toBe(true);
  expect(right.every(p => p.x >= 500 && p.x < 600 && p.z >= 100 && p.z < 200)).toBe(true);
  expect(new Set([...left, ...right].map(p => p.x + ',' + p.z)).size).toBe(left.length + right.length);
});

it('creates high-elevation forest disturbance even when the package origin is itself above sea level', async () => {
  const { forestWork } = await import('../src/world/forest-work');
  const { LocalFrame } = await import('../src/world/geodesy');
  const { forestGap } = await import('../src/world/field-layout');
  const origin = new LocalFrame({ lat: 51.4536593375, lon: -116.2825193125, height: 1627.4122966457783 });
  const route = { frame: origin } as ThingsInput['route'];
  const woodland = { at: () => LAND.wood, region: () => null, disturbance: () => 0 } as unknown as LandUse;
  const area = { x0: 160, x1: 250, z0: 0, z1: 80 };
  const high = origin.toGlobal({ x: 200, y: 5, z: 40 }).height;
  expect(high).toBeGreaterThan(1600);
  expect(forestGap('rockies', 200, 40, high, 0, 0)).toBe(2);
  const out = new ThingBuilder();
  forestWork(input({ route, region: 'rockies', cells: [], use: woodland, bounds: area, beyondVerge: () => 30 }), out);
  expect(out.solidCount).toBeGreaterThan(0);
});

it('does not emit the same forest clump or close tree in both neighbouring tiles', () => {
  const wood = new OpenCell({ ...data, region: 'valley-east', land: [[LAND.wood, box(0, 0, 1000, 1000)]], streets: [], rails: [], power: [], barriers: [] });
  const woodland = new LandUse(new Map([['0,0', useOfSquare([wood], 0, 0)]]), [wood]);
  const build = (x0: number, x1: number) => {
    const close: number[] = [], parts = scatterLand({
      use: woodland, region: 'valley-east', sampler, anchor, bounds: { x0, x1, z0: 500, z1: 800 },
      beyondVerge: () => 250, taken: () => false, room: () => Infinity, bushTaken: () => false, trees: [],
      cardWidthM: () => 8, broadleaf: () => false, close,
    });
    const cards = parts.flatMap(p => Array.from({ length: p.positions.length / 12 }, (_, i) => p.positions[i * 12] + ',' + p.positions[i * 12 + 2]));
    const stems = Array.from({ length: close.length / 5 }, (_, i) => close[i * 5] + ',' + close[i * 5 + 2]);
    return { cards, stems };
  };
  const left = build(550, 700), right = build(700, 850);
  expect(left.cards.length).toBeGreaterThan(0);expect(right.cards.length).toBeGreaterThan(0);
  expect(left.stems.length).toBeGreaterThan(0);expect(right.stems.length).toBeGreaterThan(0);
  expect(left.cards.filter(x => right.cards.includes(x))).toEqual([]);
  expect(left.stems.filter(x => right.stems.includes(x))).toEqual([]);
});

it('owns each undergrowth card on only one side of a tile boundary', () => {
  const wood = new OpenCell({ ...data, region: 'valley-east', land: [[LAND.wood, box(0, 0, 1000, 1000)]], streets: [], rails: [], power: [], barriers: [] });
  const woodland = new LandUse(new Map([['0,0', useOfSquare([wood], 0, 0)]]), [wood]);
  const build = (x0: number, x1: number) => {
    const parts = scatterLand({
      use: woodland, region: 'valley-east', sampler, anchor, bounds: { x0, x1, z0: 500, z1: 800 },
      beyondVerge: () => 30, taken: () => false, room: () => Infinity, bushTaken: () => false, trees: [],
      cardWidthM: () => 8, broadleaf: () => false,
    });
    return feet(parts, (_, mode) => mode === CARD_MODE.low).map(([x, , z]) => x + ',' + z);
  };
  const left = build(550, 700), right = build(700, 850);
  expect(left.length).toBeGreaterThan(0);expect(right.length).toBeGreaterThan(0);
  expect(left.filter(x => right.includes(x))).toEqual([]);
});

it('does not render duplicate agricultural rows across neighbouring tiles', () => {
  const build = (x0: number, x1: number) => {
    const parts = scatterLand({
      use, region: 'valley', sampler, anchor, bounds: { x0, x1, z0: 100, z1: 400 },
      beyondVerge: () => 30, taken: () => false, room: () => Infinity, bushTaken: () => false, trees: [],
      cardWidthM: () => 8, broadleaf: () => false,
    });
    return parts.flatMap(p => Array.from({ length: p.positions.length / 12 }, (_, i) => {
      if (p.kind[i * 16 + 1] !== CARD_MODE.row) return '';
      return Array.from(p.positions.subarray(i * 12, i * 12 + 12)).join(',');
    }).filter(Boolean));
  };
  const left = build(550, 680), right = build(680, 790);
  expect(left.length).toBeGreaterThan(0);expect(right.length).toBeGreaterThan(0);
  expect(left.filter(x => right.includes(x))).toEqual([]);
  expect([...left, ...right].sort()).toEqual(build(550, 790).sort());
});

it('draws each forest-track rut segment on one tile without a seam gap', async () => {
  const { forestWork } = await import('../src/world/forest-work');
  const track = new OpenCell({ ...data, land: [], streets: [[STREETS.track, 40, 0, steps([400, 150], [600, 150]), 1]], rails: [], barriers: [], power: [] });
  const woodland = { at: () => LAND.wood, region: () => null, disturbance: () => 0, waterWithin: () => false } as unknown as LandUse;
  const build = (x0: number, x1: number) => {
    const out = new ThingBuilder();
    forestWork(input({ region: 'rockies', cells: [track], use: woodland, bounds: { x0, x1, z0: 100, z1: 200 }, beyondVerge: () => 30 }), out);
    return out.finish().reduce((n, p) => n + p.indices.length, 0);
  };
  const left = build(400, 500), right = build(500, 600), all = build(400, 600);
  expect(left).toBeGreaterThan(0);
  expect(right).toBeGreaterThan(0);
  expect(left + right).toBe(all);
});

it('uses the mapped woodland region for disturbances even across a tile region boundary', async () => {
  const { forestWork } = await import('../src/world/forest-work');
  const { LocalFrame } = await import('../src/world/geodesy');
  const route = { frame: new LocalFrame({ lat: 51.4536593375, lon: -116.2825193125, height: 1627.4122966457783 }) } as ThingsInput['route'];
  const wood = new OpenCell({ ...data, region: 'rockies', land: [[LAND.wood, box(0, 0, 1000, 1000)]], streets: [], rails: [], rivers: [], power: [], barriers: [] });
  const woodland = new LandUse(new Map([['0,0', useOfSquare([wood], 0, 0)]]), [wood]);
  const area = { x0: 160, x1: 250, z0: 0, z1: 80 };
  expect(woodland.region(200, 40)).toBe('rockies');
  const build = (region: ThingsInput['region'], mapped = woodland) => {
    const out = new ThingBuilder();
    forestWork(input({ route, region, cells: mapped.cells, use: mapped, bounds: area, beyondVerge: () => 30 }), out);
    return Array.from(out.standing);
  };
  const mountain = build('rockies');
  expect(mountain.length).toBeGreaterThan(0);
  expect(build('valley')).toEqual(mountain);
  const valley = new OpenCell({ ...wood.data, region: 'valley' });
  expect(build('rockies', new LandUse(new Map([['0,0', useOfSquare([valley], 0, 0)]]), [valley]))).toEqual([]);
});


it('keeps exactly one far building for overlapping map sources, including across index cells',()=>{
 const base:LandCell={...data,region:'metro',land:[],streets:[],rails:[],rivers:[],power:[],barriers:[],buildings:[],things:[]};
 const building:[number,number,number,number,number,number,number]=[384,384,24,16,0,38,0];
 const draw=(rows:LandCell['buildings'])=>{
   const c=new OpenCell({...base,buildings:rows});
   return buildThings(input({cells:[c],use:new LandUse(new Map(),[c]),region:'metro',beyondVerge:()=>100}));
 };
 // Neighbouring entries lie on either side of a 64m cell boundary but
 // describe mostly the same footprint. The first owner's geometry wins.
 const shifted:[number,number,number,number,number,number,number]=[385,384,24,16,0,38,0];
 const single=draw([building]),both=draw([building,shifted]);
 expect(single.solids.length).toBeGreaterThan(0);
 expect(both.parts).toEqual(single.parts);
 expect(both.solids).toEqual(single.solids);
});

it('checks the expanded minimum width of a mapped building against road clearance',()=>{
  const narrow=new OpenCell({...data,region:'metro',land:[],streets:[],rails:[],rivers:[],power:[],barriers:[],buildings:[[400,400,24,1,0,30,0]],things:[]});
  const fixture=input({cells:[narrow],use:new LandUse(new Map(),[narrow]),region:'metro',beyondVerge:()=>100});
  const free=buildThings(fixture);
  expect(free.solids.length).toBeGreaterThan(0);
  const blocked=buildThings({...fixture,clearing:(x,z)=>z>201?null:{x,z}});
  // Map width=.5m, actual drawn/solid width=2.5m, crossing the clearance line.
  expect(blocked.solids).toHaveLength(0);
});

it('checks a modeled round tank against roads using its actual minimum diameter',()=>{
  const tank=new OpenCell({...data,region:'metro',land:[],streets:[],rails:[],rivers:[],power:[],barriers:[],buildings:[[400,400,1,1,0,30,4]],things:[]});
  const fixture=input({cells:[tank],use:new LandUse(new Map(),[tank]),region:'metro',beyondVerge:()=>100});
  const free=buildThings(fixture);
  expect(free.solids.length).toBeGreaterThan(0);
  const blocked=buildThings({...fixture,clearing:(x,z)=>x>201.3?null:{x,z}});
  // Its drawn tank has a 1.5m radius even though the map rectangle is .5m wide.
  expect(blocked.solids).toHaveLength(0);
});

it('does not fill a residential street with a house whose walls cross mapped pavement',()=>{
  const residential=new OpenCell({...data,region:'metro',land:[[LAND.residential,box(0,0,1000,1000)]],rails:[],rivers:[],power:[],barriers:[],buildings:[],things:[]});
  const fixture=input({cells:[residential],use:new LandUse(new Map([['0,0',useOfSquare([residential],0,0)]]),[residential]),region:'metro',beyondVerge:()=>100});
  const solids=(s:ReturnType<typeof buildThings>)=>Array.from({length:s.solids.length/8},(_,i)=>[...s.solids.slice(i*8,(i+1)*8)]);
  const house=solids(buildThings(fixture)).find(s=>s[3]!>4&&s[4]!>4)!;
  expect(house).toBeDefined();
  const [cx,,cz]=house;
  const blocked=buildThings({...fixture,clearing:(x,z)=>x>cx!+1&&x<cx!+10&&Math.abs(z-cz!)<10?null:{x,z}});
  expect(solids(blocked).some(s=>s[0]===cx&&s[2]===cz&&s[3]!>4&&s[4]!>4)).toBe(false);
});

import {LocalFrame} from '../src/world/geodesy';
import {WorldRoute} from '../src/world/route';
it('gives fallback residential houses one owner across overlapping terrain tiles',()=>{
  const residential=new OpenCell({...data,region:'metro',land:[[LAND.residential,box(0,0,1000,1000)]],rails:[],rivers:[],power:[],barriers:[],buildings:[],things:[]});
  const origin={lat:49.3,lon:-123.1,height:0},frame=new LocalFrame(origin);
  const route=new WorldRoute({schemaVersion:1,id:'fill-house-ownership-fixture',title:'Fixture road',fullRouteComplete:false,elevationStatus:'flat fixture',sourceIds:['fixture'],origin,points:Array.from({length:101},(_,i)=>({...frame.toGlobal({x:500,y:0,z:i*10}),chainage:i*10,width:8,sourceId:'fixture'}))});
  const fixture=input({route,cells:[residential],use:new LandUse(new Map([['0,0',useOfSquare([residential],0,0)]]),[residential]),region:'metro',beyondVerge:()=>100});
  const houses=(interval:readonly [number,number])=>{
    const s=buildThings({...fixture,interval});return Array.from({length:s.solids.length/8},(_,i)=>[...s.solids.slice(i*8,(i+1)*8)]).filter(p=>p[3]!>4&&p[4]!>4).map(p=>p[0]+','+p[2]);
  };
  const whole=houses([0,1000]),parts=[...houses([0,500]),...houses([500,1000])];
  expect(whole.length).toBeGreaterThan(10);
  expect(new Set(parts).size).toBe(parts.length);
  expect(parts.sort()).toEqual(whole.sort());
});

it('gives mapped far buildings one owner when adjacent terrain bounds overlap',()=>{
  const cell=new OpenCell({...data,region:'metro',land:[],streets:[],rails:[],rivers:[],power:[],barriers:[],things:[],buildings:[[600,200,24,16,0,38,0],[600,990,24,16,0,38,0],[650,1010,24,16,0,38,0],[600,1600,24,16,0,38,0]]});
  const origin={lat:49.3,lon:-123.1,height:0},frame=new LocalFrame(origin);
  const route=new WorldRoute({schemaVersion:1,id:'mapped-house-ownership-fixture',title:'Fixture road',fullRouteComplete:false,elevationStatus:'flat fixture',sourceIds:['fixture'],origin,points:Array.from({length:101},(_,i)=>({...frame.toGlobal({x:500,y:0,z:i*10}),chainage:i*10,width:8,sourceId:'fixture'}))});
  const fixture=input({route,cells:[cell],use:new LandUse(new Map(),[cell]),region:'metro',beyondVerge:()=>100});
  const houses=(interval:readonly [number,number])=>{
    const s=buildThings({...fixture,interval});return Array.from({length:s.solids.length/8},(_,i)=>[...s.solids.slice(i*8,(i+1)*8)]).map(p=>p[0]+','+p[2]);
  };
  const whole=houses([0,1000]),parts=[...houses([0,500]),...houses([500,1000])];
  expect(whole.length).toBe(4);
  expect(new Set(parts).size).toBe(parts.length);expect(parts.sort()).toEqual(whole.sort());
});

it('does not overlap an existing mapped footprint with a procedural residential house',()=>{
  const residential=new OpenCell({...data,region:'metro',land:[[LAND.residential,box(0,0,1000,1000)]],rails:[],rivers:[],power:[],barriers:[],buildings:[],things:[]});
  const fixture=input({cells:[residential],use:new LandUse(new Map([['0,0',useOfSquare([residential],0,0)]]),[residential]),region:'metro',beyondVerge:()=>100});
  const solids=(s:ReturnType<typeof buildThings>)=>Array.from({length:s.solids.length/8},(_,i)=>[...s.solids.slice(i*8,(i+1)*8)]);
  const house=solids(buildThings(fixture)).find(s=>s[3]!>4&&s[4]!>4)!;
  expect(house).toBeDefined();
  const [cx,,cz]=house;
  const ring=[{x:cx!+3,z:cz!-3},{x:cx!+10,z:cz!-3},{x:cx!+10,z:cz!+3},{x:cx!+3,z:cz!+3}];
  const source:import('../src/world/roadside-buildings').PlacedBuilding={id:'mapped-owner',ring,bbox:[cx!+3,cz!-3,cx!+10,cz!+3],baseY:4.5,topY:9};
  // The source lies outside the generated house centre; its edge intersects the walls.
  const blocked=buildThings({...fixture,buildings:[source]});
  expect(solids(blocked).some(s=>s[0]===cx&&s[2]===cz&&s[3]!>4&&s[4]!>4)).toBe(false);
});


it('does not extend the solid wall of a mapped tank or silo above its drawn cylindrical wall',()=>{
  const mapped=new OpenCell({...data,region:'metro',land:[],streets:[],rails:[],rivers:[],power:[],barriers:[],buildings:[],things:[[THINGS.tank,400,400,40,100],[THINGS.silo,500,500,180,60],[THINGS.chimney,600,600,380,32]]});
  const result=buildThings(input({cells:[mapped],use:new LandUse(new Map(),[mapped]),region:'metro',beyondVerge:()=>100}));
  expect(result.solids.length).toBe(24);
  expect([result.solids[5],result.solids[13],result.solids[21]]).toEqual([4,18,38]);
});

it('gives mapped standalone industrial structures one owner across overlapping terrain tiles',()=>{
  const mapped=new OpenCell({...data,region:'metro',land:[],streets:[],rails:[],rivers:[],power:[],barriers:[],buildings:[],things:[[THINGS.tank,600,990,40,100],[THINGS.silo,600,1010,180,60],[THINGS.chimney,650,1600,380,32]]});
  const origin={lat:49.3,lon:-123.1,height:0},frame=new LocalFrame(origin);
  const route=new WorldRoute({schemaVersion:1,id:'mapped-industrial-ownership-fixture',title:'Fixture road',fullRouteComplete:false,elevationStatus:'flat fixture',sourceIds:['fixture'],origin,points:Array.from({length:101},(_,i)=>({...frame.toGlobal({x:500,y:0,z:i*10}),chainage:i*10,width:8,sourceId:'fixture'}))});
  const fixture=input({route,cells:[mapped],use:new LandUse(new Map(),[mapped]),region:'metro',beyondVerge:()=>100});
  const structures=(interval:readonly [number,number])=>{
    const s=buildThings({...fixture,interval});return Array.from({length:s.solids.length/8},(_,i)=>[...s.solids.slice(i*8,(i+1)*8)]).map(p=>p[0]+','+p[2]);
  };
  const whole=structures([0,1000]),parts=[...structures([0,500]),...structures([500,1000])];
  expect(whole.length).toBe(3);
  expect(new Set(parts).size).toBe(parts.length);
  expect(parts.sort()).toEqual(whole.sort());
});

it('keeps a mapped standalone tank clear of pavement using its full radius',()=>{
  const mapped=new OpenCell({...data,region:'metro',land:[],streets:[],rails:[],rivers:[],power:[],barriers:[],buildings:[],things:[[THINGS.tank,400,400,60,240]]});
  const fixture=input({cells:[mapped],use:new LandUse(new Map(),[mapped]),region:'metro',beyondVerge:()=>8});
  expect(buildThings(fixture).solids.length).toBe(8);
  // Its centre is 8m from the pavement but the tank radius is 12m.
  expect(buildThings({...fixture,clearing:(x,z,_reach,room=0)=>x+room>208?null:{x,z}}).solids.length).toBe(0);
});

it('emits mapped lamps once across terrain tile seams while suppressing nearby fallback lamps',()=>{
  const mapped=new OpenCell({...data,region:'metro',land:[],streets:[],rails:[],rivers:[],power:[],barriers:[],buildings:[],things:[[THINGS.lamp,1000,990,120,0],[THINGS.lamp,1000,1010,120,0]]});
  const origin={lat:49.3,lon:-123.1,height:0},frame=new LocalFrame(origin);
  const route=new WorldRoute({schemaVersion:1,id:'mapped-lamp-ownership-fixture',title:'Fixture road',fullRouteComplete:false,elevationStatus:'flat fixture',sourceIds:['fixture'],origin,points:Array.from({length:101},(_,i)=>({...frame.toGlobal({x:500,y:0,z:i*10}),chainage:i*10,width:8,sourceId:'fixture'}))});
  const fixture=input({route,cells:[mapped],use:new LandUse(new Map(),[mapped]),region:'metro',beyondVerge:()=>2,highwayLamps:[{x:500,z:500,toRoadX:1,toRoadZ:0}]});
  const lights=(interval:readonly [number,number])=>{
    const s=buildThings({...fixture,interval});return Array.from({length:s.lamps.length/4},(_,i)=>[...s.lamps.slice(i*4,(i+1)*4)].join(','));
  };
  const whole=lights([0,1000]),parts=[...lights([0,500]),...lights([500,1000])];
  expect(whole.length).toBe(2);
  expect(parts.sort()).toEqual(whole.sort());
});

it('draws solid culvert mouths even on minimum graphics',()=>{
  const brook=new OpenCell({...data,region:'metro',land:[],streets:[],rails:[],rivers:[[20,steps([300,400],[700,400])]],power:[],barriers:[],buildings:[],things:[]});
  const result=buildThings(input({cells:[brook],use:new LandUse(new Map(),[brook]),region:'metro'}));
  expect(result.solids.length).toBe(16);
  expect(result.parts.length).toBeGreaterThan(0);
  expect(result.parts.reduce((count,p)=>count+p.firm,0)).toBeGreaterThan(0);
});

it('does not duplicate modelled residential street lamps across overlapping terrain tiles',()=>{
  const mapped=new OpenCell({...data,region:'metro',land:[],rails:[],rivers:[],power:[],barriers:[],buildings:[],things:[]});
  const origin={lat:49.3,lon:-123.1,height:0},frame=new LocalFrame(origin);
  const route=new WorldRoute({schemaVersion:1,id:'street-lamp-ownership-fixture',title:'Fixture road',fullRouteComplete:false,elevationStatus:'flat fixture',sourceIds:['fixture'],origin,points:Array.from({length:101},(_,i)=>({...frame.toGlobal({x:500,y:0,z:i*10}),chainage:i*10,width:8,sourceId:'fixture'}))});
  const fixture=input({route,cells:[mapped],use:new LandUse(new Map(),[mapped]),region:'metro',beyondVerge:()=>100});
  const lights=(interval:readonly [number,number])=>{
    const s=buildThings({...fixture,interval});return Array.from({length:s.lamps.length/4},(_,i)=>[...s.lamps.slice(i*4,(i+1)*4)].join(','));
  };
  const whole=lights([0,1000]),parts=[...lights([0,500]),...lights([500,1000])];
  expect(whole.length).toBeGreaterThan(5);
  expect(parts.sort()).toEqual(whole.sort());
});


it('does not duplicate cut-hay bales in overlapping terrain tiles',()=>{
  const seed=Array.from({length:50},(_,i)=>i).find(i=>landHash(i,105)>.4)!;
  const mapped=new OpenCell({...data,region:'valley',land:[[LAND.field,box(600,350,800,650),'cut-hay',0,seed,6]],streets:[],rails:[],rivers:[],power:[],barriers:[],buildings:[],things:[]});
  const origin={lat:49.3,lon:-123.1,height:0},frame=new LocalFrame(origin);
  const route=new WorldRoute({schemaVersion:1,id:'bale-ownership-fixture',title:'Fixture road',fullRouteComplete:false,elevationStatus:'flat fixture',sourceIds:['fixture'],origin,points:Array.from({length:101},(_,i)=>({...frame.toGlobal({x:500,y:0,z:i*10}),chainage:i*10,width:8,sourceId:'fixture'}))});
  const fixture=input({route,cells:[mapped],use:new LandUse(new Map([['0,0',useOfSquare([mapped],0,0)]]),[mapped]),region:'valley',beyondVerge:()=>100});
  const bales=(interval:readonly [number,number])=>{
    const s=buildThings({...fixture,interval});return Array.from({length:s.solids.length/8},(_,i)=>[...s.solids.slice(i*8,(i+1)*8)]).filter(p=>Math.abs(p[3]!-.66)<.01&&Math.abs(p[4]!-.62)<.01).map(p=>p[0]+','+p[2]);
  };
  const whole=bales([0,1000]),parts=[...bales([0,500]),...bales([500,1000])];
  expect(whole.length).toBeGreaterThan(10);
  expect(whole.length).toBeLessThan(140);
  expect(parts.sort()).toEqual(whole.sort());
});

it('does not duplicate collidable culverts in adjacent terrain tiles',()=>{
  const brook=new OpenCell({...data,region:'metro',land:[],streets:[],rails:[],rivers:[[20,steps([300,400],[700,400])]],power:[],barriers:[],buildings:[],things:[]});
  const origin={lat:49.3,lon:-123.1,height:0},frame=new LocalFrame(origin);
  const route=new WorldRoute({schemaVersion:1,id:'culvert-ownership-fixture',title:'Fixture road',fullRouteComplete:false,elevationStatus:'flat fixture',sourceIds:['fixture'],origin,points:Array.from({length:101},(_,i)=>({...frame.toGlobal({x:500,y:0,z:i*10}),chainage:i*10,width:8,sourceId:'fixture'}))});
  const fixture=input({route,cells:[brook],use:new LandUse(new Map(),[brook]),region:'metro'});
  const mouths=(interval:readonly [number,number])=>[...buildThings({...fixture,interval}).solids];
  const whole=mouths([0,1000]),parts=[...mouths([0,500]),...mouths([500,1000])];
  expect(whole.length).toBe(16);
  expect(parts).toEqual(whole);
});

it('gives mapped wall panels and fixed wall colliders a single terrain owner without a gap',()=>{
  const mapped=new OpenCell({...data,region:'metro',land:[],streets:[],rails:[],rivers:[],power:[],buildings:[],things:[],barriers:[[BARRIERS.wall,20,steps([600,450],[600,550])]]});
  const origin={lat:49.3,lon:-123.1,height:0},frame=new LocalFrame(origin);
  const route=new WorldRoute({schemaVersion:1,id:'mapped-wall-ownership-fixture',title:'Fixture road',fullRouteComplete:false,elevationStatus:'flat fixture',sourceIds:['fixture'],origin,points:Array.from({length:101},(_,i)=>({...frame.toGlobal({x:500,y:0,z:i*10}),chainage:i*10,width:8,sourceId:'fixture'}))});
  const draw=(interval:readonly [number,number])=>{
    const out=new ThingBuilder();barriers(input({route,interval,cells:[mapped],use:new LandUse(new Map(),[mapped]),region:'metro',beyondVerge:()=>100}),out,(x,z)=>sampler.sampleHeight(x,z));return out;
  };
  const whole=draw([0,1000]),a=draw([0,500]),b=draw([500,1000]);
  const indices=(o:ThingBuilder)=>o.finish().reduce((n,p)=>n+p.indices.length,0);
  expect(indices(whole)).toBeGreaterThan(0);
  expect(indices(a)+indices(b)).toBe(indices(whole));
  const spans=[...a.standing,...b.standing],ends=Array.from({length:spans.length/8},(_,i)=>[spans[i*8+2]!-spans[i*8+3]!,spans[i*8+2]!+spans[i*8+3]!] as const).sort((a,b)=>a[0]-b[0]);
  expect(ends.length).toBe(2);
  expect(ends[0]![0]).toBeCloseTo(450,3);expect(ends[1]![1]).toBeCloseTo(550,3);
  expect(ends[0]![1]).toBeCloseTo(ends[1]![0],3);
});

it('keeps the actual mapped Fraser Canyon memorial plaque unique across overlapping terrain tiles',()=>{
  const origin={lat:49.7779467,lon:-121.4425597,height:260},frame=new LocalFrame(origin);
  const route=new WorldRoute({schemaVersion:1,id:'memorial-ownership-fixture',title:'Fixture road beside actual source plaque',fullRouteComplete:false,elevationStatus:'flat fixture',sourceIds:['fixture'],origin,points:Array.from({length:21},(_,i)=>({...frame.toGlobal({x:25,y:0,z:-100+i*10}),chainage:i*10,width:8,sourceId:'fixture'}))});
  const fixture=input({route,cells:[],use:new LandUse(new Map()),region:'canyon',beyondVerge:()=>25,
    sampler:{sample:()=>undefined,sampleHeight:(x,z)=>Math.abs(x)<50&&Math.abs(z)<50?0:undefined},
    bounds:{x0:-50,z0:-50,x1:50,z1:50}});
  const draw=(interval:readonly [number,number])=>{const out=new ThingBuilder();roadsideMemorials({...fixture,interval},out);return out.finish().reduce((n,p)=>n+p.indices.length,0);};
  const whole=draw([0,200]);
  expect(whole).toBeGreaterThan(0);
  expect(draw([0,100])+draw([100,200])).toBe(whole);
});

it('keeps valid rail track when neighbouring mapped records collapse to a point',()=>{
  const valid:[number,number,number[],number,number,number]=[0,0,steps([450,100],[450,900]),0,0,800];
  const collapsed:[number,number,number[]]=[0,0,steps([400,400],[400,400])];
  const single:[number,number,number[]]=[0,0,steps([400,400])];
  const draw=(railRows:LandCell['rails'])=>{
    const mapped=new OpenCell({...data,region:'metro',land:[],streets:[],rails:railRows,rivers:[],power:[],barriers:[],buildings:[],things:[]});
    return buildThings(input({cells:[mapped],use:new LandUse(new Map(),[mapped]),region:'metro',beyondVerge:()=>100})).rails;
  };
  const whole=draw([valid]);expect(whole.length).toBeGreaterThan(0);
  expect(draw([collapsed,single,valid])).toEqual(whole);
});

import { landmarkRoofs } from '../src/world/land-landmarks';

it('keeps the actual Three Valley Gap fallback hotel wing colliders visible on minimum graphics',()=>{
  const origin={lat:50.9339702,lon:-118.4475088,height:500},frame=new LocalFrame(origin);
  const route=new WorldRoute({schemaVersion:1,id:'hotel-wing-fixture',title:'Fixture beside actual hotel source',fullRouteComplete:false,elevationStatus:'flat fixture',sourceIds:['fixture'],origin,points:Array.from({length:101},(_,i)=>({...frame.toGlobal({x:-100,y:0,z:-500+i*10}),chainage:i*10,width:8,sourceId:'fixture'}))});
  const out=new ThingBuilder();
  const fixture=input({route,cells:[],use:new LandUse(new Map()),region:'monashee',beyondVerge:()=>100,sampler:{sample:()=>undefined,sampleHeight:()=>0},bounds:{x0:-500,z0:-500,x1:500,z1:500}});
  landmarkRoofs([],anchor,out,fixture);
  expect(out.standing.length).toBeGreaterThan(0);
  const parts=out.finish();
  // Every fixed wing keeps all 42 body/roof indices on Minimum; roof
  // detailing is separate, visible at the higher scenery settings.
  expect(parts.reduce((n,p)=>n+p.firm,0)).toBe(42*out.solidCount);
  const details=parts.flatMap(p=>Array.from(p.indices.slice(p.firm),i=>[p.positions[3*i]!,p.positions[3*i+1]!,p.positions[3*i+2]!]));
  expect(details.length).toBeGreaterThan(0);
  expect(details.every(v=>v[1]!>11)).toBe(true);
  // Dark window faces on cream dormer fronts, not a plain red ridge.
  const glass=parts.flatMap(p=>Array.from(p.indices.slice(p.firm),i=>[...p.colours.slice(4*i,4*i+3)]));
  expect(glass.some(c=>c[0]===76&&c[1]===100&&c[2]===107)).toBe(true);
  const loose=parts.map(p=>({...p,indices:p.indices.slice(p.firm)}));
  expect(fightingFaces(facesOf(loose,'dormers'),{nearM:.002,leastM2:.005,cellM:4})).toEqual([]);
});

it('gives all fallback hotel wings a unique terrain owner across overlapping tiles',()=>{
  const origin={lat:50.9339702,lon:-118.4475088,height:500},frame=new LocalFrame(origin);
  const route=new WorldRoute({schemaVersion:1,id:'hotel-owner-fixture',title:'Fixture beside actual hotel source',fullRouteComplete:false,elevationStatus:'flat fixture',sourceIds:['fixture'],origin,points:Array.from({length:101},(_,i)=>({...frame.toGlobal({x:-100,y:0,z:-500+i*10}),chainage:i*10,width:8,sourceId:'fixture'}))});
  const fixture=input({route,cells:[],use:new LandUse(new Map()),region:'monashee',beyondVerge:()=>100,sampler:{sample:()=>undefined,sampleHeight:()=>0},bounds:{x0:-500,z0:-500,x1:500,z1:500}});
  const draw=(interval:readonly [number,number])=>{const out=new ThingBuilder();landmarkRoofs([],anchor,out,{...fixture,interval});return {solids:[...out.standing],indices:out.finish().reduce((n,p)=>n+p.indices.length,0)};};
  const whole=draw([0,1000]),a=draw([0,500]),b=draw([500,1000]);
  expect(whole.solids.length).toBeGreaterThan(0);
  expect([...a.solids,...b.solids]).toEqual(whole.solids);
  expect(a.indices+b.indices).toBe(whole.indices);
});

it('supports a modelled retail canopy on both sides or omits it where a support cannot stand',()=>{
  const ring=[{x:194,z:196},{x:206,z:196},{x:206,z:204},{x:194,z:204}];
  const shop:import('../src/world/roadside-buildings').PlacedBuilding={id:'mapped-shop',ring,baseY:5,topY:10,bbox:[194,196,206,204],shape:footprintShape(ring),kind:'retail',facing:{x:0,z:1}};
  const draw=(clearing:ThingsInput['clearing'])=>{const out=new ThingBuilder();buildFrontage(input({buildings:[shop],beyondVerge:()=>20,clearing}),out);return out;};
  const free=draw((x,z)=>({x,z}));expect(free.solidCount).toBe(3);
  const rows=Array.from({length:free.solidCount},(_,i)=>[...free.standing.slice(i*8,(i+1)*8)]);
  const roof=rows.find(r=>r[3]!>2)!;const feet=rows.filter(r=>r!==roof);
  expect(roof[1]).toBeCloseTo(7.48,4);
  for(const p of feet){expect(p[1]).toBeCloseTo(5);expect(p[1]!+p[5]!).toBeCloseTo(roof[1]!,4);}
  const blocked=draw((x,z)=>Math.abs(x-197.55)<.15&&Math.abs(z-206.15)<.15?null:{x,z});
  expect(blocked.solidCount).toBe(0);
});

import { layStreetBridges } from '../src/world/land-bridges';

it('keeps a bridge pier foundation grounded across its full width on a sloping river bank',()=>{
  const mapped=new OpenCell({...data,region:'valley',land:[],streets:[],rails:[],rivers:[],power:[],barriers:[],buildings:[],things:[],bridges:[[50,0,steps([400,400],[500,400])]]});
  const out=new ThingBuilder();
  const ground=(x:number,z:number)=>x<=400||x>=500?10:Math.abs(z-400)>2?-5:0;
  layStreetBridges(input({cells:[mapped],use:new LandUse(new Map(),[mapped]),beyondVerge:()=>100}),out,ground);
  const piers=Array.from({length:out.solidCount},(_,i)=>[...out.standing.slice(i*8,(i+1)*8)]).filter(p=>Math.abs(p[3]!-.8)<.01&&Math.abs(p[4]!-3.75)<.01);
  expect(piers.length).toBeGreaterThan(0);
  expect(piers.every(p=>p[1]!-p[6]!<=-5.3)).toBe(true);
  const feet=out.finish().flatMap(p=>Array.from(p.positions).filter((_,i)=>i%3===1));
  expect(Math.min(...feet)).toBeLessThan(-5.3);
});

it('matches mapped water tower collision to its supporting stalk and elevated tank, not the air underneath',()=>{
  const mapped=new OpenCell({...data,region:'metro',land:[],streets:[],rails:[],rivers:[],power:[],barriers:[],buildings:[],things:[[THINGS.waterTower,400,400,0,0]]});
  const built=buildThings(input({cells:[mapped],use:new LandUse(new Map(),[mapped]),region:'metro',beyondVerge:()=>100}));
  const solids=Array.from({length:built.solids.length/8},(_,i)=>[...built.solids.slice(i*8,(i+1)*8)]);
  expect(solids).toHaveLength(2);
  expect(solids[0]![4]).toBeCloseTo(1.6,4);expect(solids[0]![5]).toBe(22);
  expect(solids[1]![1]).toBe(solids[0]![1]!+22);expect(solids[1]![4]).toBe(6);expect(solids[1]![5]).toBe(8);expect(solids[1]![6]).toBe(0);
});

it('closes the elevated water tower tank underside without a coplanar stalk cap',()=>{
  const mapped=new OpenCell({...data,region:'metro',land:[],streets:[],rails:[],rivers:[],power:[],barriers:[],buildings:[],things:[[THINGS.waterTower,400,400,0,0]]});
  const built=buildThings(input({cells:[mapped],use:new LandUse(new Map(),[mapped]),region:'metro',beyondVerge:()=>100}));
  let underside=0,coplanar=0;
  for(const part of built.parts)for(let i=0;i<part.indices.length;i+=3){
    const v=[part.indices[i]!,part.indices[i+1]!,part.indices[i+2]!];
    if(!v.every(n=>Math.abs(part.positions[n*3+1]!-27)<.001))continue;
    if(v.every(n=>part.normals[n*4+1]! < -100))underside++;
    if(v.every(n=>part.normals[n*4+1]! > 100))coplanar++;
  }
  expect(underside).toBe(12); // 14-sided underside: a 12-triangle fan.
  expect(coplanar).toBe(0);
});


it('lets rear yard fence boards fall without leaving an invisible fixed barrier',()=>{
  const ring=[{x:194,z:196},{x:206,z:196},{x:206,z:204},{x:194,z:204}];
  const home:import('../src/world/roadside-buildings').PlacedBuilding={id:'yard-home',ring,baseY:5,topY:10,bbox:[194,196,206,204],shape:footprintShape(ring),kind:'house',facing:{x:0,z:1}};
  const yard=new OpenCell({...data,land:[[LAND.residential,box(175,175,225,225)]],streets:[],rails:[],rivers:[],power:[],barriers:[]});
  const out=new ThingBuilder();
  rearYards(input({cells:[yard],use:new LandUse(new Map([['0,0',useOfSquare([yard],0,0)]]),[yard]),buildings:[home],beyondVerge:()=>20}),out);
  const parts=out.finish(),things={parts,solids:out.standing,lamps:new Float32Array(),rails:[],animals:new Float32Array()};
  const boards=roadsidePosts(things,anchor).filter(p=>p.board);
  expect(boards).toHaveLength(5);expect(out.solidCount).toBe(1); // Only the shed is fixed.
  expect([...out.standing.slice(3,6)]).toEqual([1.5,expect.closeTo(1.15,5),2.5]);
  const before=parts.map(p=>p.positions.slice());postBends.get(boards[0]!)!({dx:0,dz:1,seconds:1,angle:Math.PI/2});
  expect(parts.some((p,i)=>p.positions.some((v,j)=>Math.abs(v-before[i]![j]!)>.5))).toBe(true);
  postBends.get(boards[0]!)!();expect(parts.map(p=>p.positions)).toEqual(before);
});


it('keeps a collidable barn door visible on Minimum, not the decorative driveway',()=>{
  const ring=[{x:194,z:196},{x:206,z:196},{x:206,z:204},{x:194,z:204}];
  const barn:import('../src/world/roadside-buildings').PlacedBuilding={id:'fixture-barn',ring,baseY:5,topY:10,bbox:[194,196,206,204],shape:footprintShape(ring),kind:'barn',facing:{x:0,z:1}};
  const out=new ThingBuilder();buildFrontage(input({buildings:[barn],beyondVerge:()=>20}),out);
  expect(out.solidCount).toBe(1);
  const parts=out.finish(),firm=parts.flatMap(p=>Array.from(p.indices.slice(0,p.firm),i=>[p.positions[3*i]!,p.positions[3*i+1]!,p.positions[3*i+2]!]));
  expect(firm).toHaveLength(30); // Four side quads and the top.
  expect(Math.min(...firm.map(v=>v[1]!))).toBeCloseTo(4.82);
  expect(Math.max(...firm.map(v=>v[1]!))).toBeCloseTo(8);
  expect(parts.some(p=>p.indices.length>p.firm)).toBe(true);
});

it('gives rock-cut net courses one owner at actual tile and survey-row seams',()=>{
  const origin={lat:49.35,lon:-123.2,height:0},frame=new LocalFrame(origin);
  const route=new WorldRoute({schemaVersion:1,id:'nrn-bc-hope-offline-v1',title:'Controlled terrain at real wall chainages',fullRouteComplete:false,elevationStatus:'flat fixture',sourceIds:['fixture'],origin,points:Array.from({length:121},(_,i)=>({...frame.toGlobal({x:0,y:0,z:i*250}),chainage:i*250,width:8,sourceId:'fixture'}))});
  const fixture=input({route,cells:[],use:new LandUse(new Map()),beyondVerge:()=>100,sampler:{sample:()=>undefined,sampleHeight:x=>Math.abs(x)*.7},bounds:{x0:-500,z0:0,x1:500,z1:30000}});
  const draw=(interval:readonly [number,number])=>{
    const out=new ThingBuilder();landmarkRoofs([],anchor,out,{...fixture,interval});const lines:string[]=[];
    for(const p of out.finish())for(let v=0;v<p.positions.length/3;v+=4){
      if(p.colours[v*4+3]!==FACE.line)continue;
      const end=(q:number)=>[...p.positions.slice(q*3,q*3+3)].map(x=>Math.round(x*1000)).join(',');
      lines.push([end(v),end(v+2)].sort().join(':'));
    }
    return lines;
  };
  // The Cypress wall crosses this actual terrain tile boundary.
  const seam=8801.215351793358,a=draw([seam-5,seam]),b=draw([seam,seam+5]);
  expect(a.length).toBeGreaterThan(0);expect(b.length).toBeGreaterThan(0);
  expect(a.filter(k=>b.includes(k))).toEqual([]);
  const atSeam=(end:string)=>Math.abs(Number(end.split(',')[2])-Math.round(seam*1000))<=2;
  const onlySeam=(line:string)=>line.split(':').every(atSeam);
  expect(a.filter(onlySeam)).toHaveLength(0);
  expect(b.filter(onlySeam)).toHaveLength(13); // nine vertical strands, four anchors
  expect(a.some(k=>k.split(':').some(atSeam))).toBe(true); // adjoining strands still reach it

  // Two contiguous surveyed pieces of the same Second Narrows wall.
  const together=draw([24290,24300]);
  expect(together.length).toBeGreaterThan(0);expect(new Set(together).size).toBe(together.length);
});
