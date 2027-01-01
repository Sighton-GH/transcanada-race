import { afterEach, describe, expect, it } from 'vitest';
import { PhysicsWorld } from '../src/app/physics-world';
import { createVehicleState, IDLE_INPUT, VEHICLE_FIXED_DT } from '../src/vehicles';
import { LAND_CELL_M, LAND_STEP_M, OpenCell, useOfSquare, type LandCell } from '../src/world/land-map';
import { FACE, ThingBuilder, type LandThings, type ThingsInput } from '../src/world/land-things';
import { LandUse } from '../src/world/land-use';
import { buildLines, LineBook } from '../src/world/land-wires';
import { hangWires, postBends, roadsidePosts } from '../src/world/roadside-damage';
import { WireAuditor } from './support/wire-audit';

/** Points as a land cell stores them, from the cell's corner: steps from the one before. */
const steps = (...points: readonly (readonly [number, number])[]) => { let u = 0, v = 0; return points.flatMap(([x, z]) => { const a = Math.round(x / LAND_STEP_M), b = Math.round(z / LAND_STEP_M), out = [a - u, b - v]; u = a; v = b; return out; }); };
const cellOf = (power: LandCell['power'], i = 0, j = 0): OpenCell => new OpenCell({ schema: 'tcr-land-cell/1', i, j, region: 'valley', land: [], streets: [], rails: [], rivers: [], power, buildings: [], things: [] });
const anchor = { x: 0, y: 0, z: 0 }, FAR = LAND_CELL_M + 24;
interface Made { things: LandThings; sheet: string }
/** The lines of one tile, whose ground is level at 5 m between two values of z. */
function tile(cells: readonly OpenCell[], more: Partial<ThingsInput> = {}, from = -1e4, to = 1e4, book = new LineBook(), id = 'a'): Made {
  const use = new LandUse(new Map([['0,0', useOfSquare(cells, 0, 0)]]), cells), out = new ThingBuilder(), ground = (_x: number, z: number) => z >= from && z < to ? 5 : undefined;
  buildLines({ cells, use, region: 'valley', sampler: { sample: () => undefined, sampleHeight: () => undefined }, anchor, bounds: { x0: -1000, z0: -1000, x1: 9000, z1: 9000 }, beyondVerge: x => Math.abs(x - 500) - 16, toRoad: () => ({ x: 1, z: 0 }), taken: () => false, built: () => false, lowWire: () => false, railDeck: () => undefined,
    clearing: (x, z) => ({ x, z }), highwayLamps: [], highwayPoles: [], roadFence: [], lines: { book, sheet: book.open(id, 'r') }, ...more }, out, ground);
  return { things: { parts: out.finish(), solids: out.standing, lamps: new Float32Array(), rails: [], animals: new Float32Array() }, sheet: id };
}
const audit = (...tiles: Made[]) => { const a = new WireAuditor(); for (const t of tiles) a.look(t.sheet, t.things.parts, anchor, () => 5); return a.finish(); };
const count = ({ things }: Made, colour: string) => things.parts.reduce((sum, p) => { for (let v = 0; v < p.colours.length; v += 16) if (p.colours[v + 3] === FACE.line && p.colours.slice(v, v + 3).join() === colour) sum++; return sum; }, 0);
const poles = ({ things }: Made) => things.parts.flatMap(p => p.posts ?? []).filter(p => p.pole).length;
const street = (n: number, x = 360, first = 10) => cellOf([[25, steps(...Array.from({ length: n }, (_, k) => [x, first + k * 50] as const))]]);

describe('power lines (G29)', () => {
  it('end on a last pole with a guy wire', () => {
    const made = tile([street(8)]); expect(poles(made)).toBe(8); expect(audit(made).loose).toEqual([]); expect(count(made, '122,126,130')).toBe(2);
  });
  it('go on across the edge of a land cell, where the map only cuts them', () => {
    // One span of 400 m over the edge; the cut points, 24 m past it, are no pylons.
    const west = cellOf([[230, steps([3500, 300], [3900, 300], [FAR, 300])]]), east = cellOf([[230, steps([-24, 300], [204, 300], [600, 300])]], 1, 0), made = tile([west, east]), { loose, wires } = audit(made);
    expect(loose).toEqual([]); expect(wires).toBe(3); expect(made.things.solids.length / 8).toBe(4 * 4);
  });
  it('go on from tile to tile, hung once and by the tile that comes second', () => {
    const cells = [street(12)], book = new LineBook(), a = tile(cells, {}, 0, 285, book, 'a'), b = tile(cells, {}, 285, 1000, book, 'b'), whole = tile(cells);
    expect(audit(a).loose).toEqual([]); expect(audit(a, b).loose).toEqual([]);
    const spans = (t: Made) => t.things.parts.flatMap(p => p.wires ?? []).filter(w => w.from && w.to).length; expect(spans(a) + spans(b)).toBe(spans(whole)); expect(spans(whole)).toBe(11 * 4);
    // Prepared again while the other still stands, a tile leaves the span over the border to it.
    book.close('a'); expect(spans(tile(cells, {}, 0, 285, book, 'a'))).toBe(spans(a));
  });
  for(const reverse of [false,true])it('owns a mapped pole exactly on the tile boundary, including reverse loading '+reverse,()=>{
    const cells=[street(12)],book=new LineBook(),bounds={x0:-1000,x1:9000,z0:0,z1:260};
    const a=()=>tile(cells,{bounds},0,260,book,'a');
    const b=()=>tile(cells,{bounds:{...bounds,z0:260,z1:1000}},260,1000,book,'b');
    const tiles=reverse?[b(),a()]:[a(),b()];
    expect(tiles.reduce((n,t)=>n+poles(t),0)).toBe(12);
    const spans=tiles.flatMap(t=>t.things.parts.flatMap(p=>p.wires??[])).filter(w=>w.from&&w.to);
    expect(spans).toHaveLength(44);
    expect(audit(...tiles).loose).toEqual([]);
  });
  it('hang above a road that crosses, on taller poles', () => {
    const road = (y: number) => (_x: number, at: number, z: number) => Math.abs(z - 235) < 14 && at < y + 5 && at > y - 2, low = tile([street(9)]), made = tile([street(9)], { lowWire: road(8) }), over = ({ things }: Made) => { let least = Infinity; for (const p of things.parts) if (p.wires) for (let k = 0; k < p.positions.length; k += 3) if (Math.abs(p.positions[k + 2]! - 235) < 30) least = Math.min(least, p.positions[k + 1]!); return least; };
    expect(over(low)).toBeLessThan(13); expect(over(made)).toBeGreaterThan(12.9); expect(audit(made).loose).toEqual([]); expect(poles(made)).toBe(9);
  });
  it('go down the poles and under the ground where a high road leaves no way over', () => {
    const made = tile([street(9)], { lowWire: (_x, _y, z) => Math.abs(z - 235) < 14 }); expect(audit(made).loose).toEqual([]); expect(count(made, '112,114,116')).toBe(2);
  });
  it('take a pole that the road leaves no room for out of the line, wires and all', () => {
    const made = tile([street(9)], { clearing: (x, z) => Math.abs(z - 210) < 5 ? null : { x, z } }); expect(poles(made)).toBe(8); expect(audit(made).loose).toEqual([]);
  });
  it('get the poles that nobody mapped in a long gap', () => {
    const made = tile([cellOf([[25, steps([360, 10], [360, 60], [360, 460], [360, 510])]])]); expect(poles(made)).toBeGreaterThan(8); expect(audit(made).loose).toEqual([]);
  });
});

const flat = { positions: new Float32Array([-2000, 5, -2000, 2000, 5, -2000, -2000, 5, 2000, 2000, 5, 2000]), indices: new Uint32Array([0, 2, 1, 1, 2, 3]) }, owned: PhysicsWorld[] = [];
afterEach(() => { for (const w of owned) w.dispose(); owned.length = 0; });
describe('a pole that is knocked over takes its wires along (G08, G29)', () => {
  /** Poles this near to a road are round. The one at z = 260 stands on the border: its wires hang on both tiles. A car comes down the line toward it. */
  const scene = async (speed: number) => {
    const cells = [street(12)], book = new LineBook(), beside = { beyondVerge: () => 20 }, tiles = [tile(cells, beside, 0, 285, book, 'a'), tile(cells, beside, 285, 1000, book, 'b')], state = createVehicleState('atlas-v16', { x: 360, y: 5.7, z: 245 }); state.speedMps = speed;
    const world = await PhysicsWorld.create(flat, null, state); owned.push(world); const posts = tiles.flatMap(t => roadsidePosts(t.things, anchor)), stop = tiles.map(t => hangWires(t.things)), post = posts.find(p => Math.abs(p.z - 260) < 1)!;
    tiles.forEach((t, k) => world.trees.addTile(t.sheet, posts.filter(p => (p.z < 285) === !k))); world.trees.update(360, 245);
    return { world, tiles, post, posts, stop, before: tiles.map(t => t.things.parts.map(p => p.positions.slice())) };
  };
  const ends = (tiles: Made[], pole: string) => tiles.flatMap(t => t.things.parts.flatMap(p => (p.wires ?? []).flatMap(w => [...w.from === pole ? [w.start] : [], ...w.to === pole ? [w.end - 3] : []].map(k => ({ x: p.positions[k]!, y: p.positions[k + 1]!, z: p.positions[k + 2]! })))));
  it('drops them to the ground on both sides, over the border of a tile too, and puts all back with the pole', async () => {
    const { world, tiles, post, stop, before } = await scene(30), name = tiles.flatMap(t => t.things.parts.flatMap(p => p.posts ?? [])).find((p, k) => p.pole && tiles[0]!.things.parts.some(part => part.posts?.[k] === p && Math.abs(part.positions[p.start + 2]! - 260) < 1))!.pole!;
    const held = ends(tiles, name); expect(held.length).toBe(8); expect(Math.min(...held.map(p => p.y))).toBeGreaterThan(12);
    for (let n = 0; n < 4 / VEHICLE_FIXED_DT; n++) world.step(IDLE_INPUT);
    expect(world.trees.down.has(post as never)).toBe(true); expect(Math.max(...ends(tiles, name).map(p => p.y))).toBeLessThan(6);
    // The pole lies there whole and as thick as it stood, not pressed flat: seen from the side it is still a pole.
    const part = tiles[0]!.things.parts.find(p => p.posts?.some(q => q.pole === name))!, k = tiles[0]!.things.parts.indexOf(part), range = part.posts!.find(q => q.pole === name)!, was = before[0]![k]!;
    for (let i = range.start; i < range.end; i += 21) for (let j = i + 9; j < range.end; j += 33) { const d = (p: Float32Array) => Math.hypot(p[i]! - p[j]!, p[i + 1]! - p[j + 1]!, p[i + 2]! - p[j + 2]!); expect(d(part.positions)).toBeCloseTo(d(was), 2); }
    // Nothing of the two spans still hangs as high as it did, and nothing went into the ground.
    for (const t of tiles) for (const p of t.things.parts) for (const w of p.wires ?? []) if (w.from === name || w.to === name) for (let k = w.start + 1; k < w.end; k += 3) { expect(p.positions[k]!).toBeGreaterThan(4.6); }
    expect(audit(...tiles).loose).toEqual([]);
    world.trees.standAgain(); expect(tiles.map(t => t.things.parts.map(p => p.positions))).toEqual(before); for (const end of stop) end();
  });
  it('stands when a car only rolls into it', async () => {
    const { world, tiles, post, before } = await scene(5); for (let n = 0; n < 5 / VEHICLE_FIXED_DT; n++) world.step({ ...IDLE_INPUT, throttle: .1 });
    expect(world.trees.down.has(post as never)).toBe(false); expect(world.state.position.z).toBeLessThan(260); expect(tiles.map(t => t.things.parts.map(p => p.positions))).toEqual(before);
  });
  it('is one post, not a rock beside it', () => { const made = tile([street(4)]); expect(made.things.solids.length).toBe(0); expect(roadsidePosts(made.things, anchor).every(p => postBends.has(p) && p.radiusM === .17)).toBe(true); });

  for(const action of ['standAgain','dispose'] as const)it('restores a neighbouring wire when its fallen pole is unloaded before '+action,async()=>{
    const {world,tiles,post,stop,before}=await scene(30);
    try{
      for(let n=0;n<4/VEHICLE_FIXED_DT;n++)world.step(IDLE_INPUT);
      expect(world.trees.down.has(post as never)).toBe(true);
      world.trees.removeTile('a');stop[0]!();
      expect(tiles[1]!.things.parts.map(p=>p.positions)).not.toEqual(before[1]);
      if(action==='standAgain')world.trees.standAgain();else world.dispose();
      expect(tiles[1]!.things.parts.map(p=>p.positions)).toEqual(before[1]);
    }finally{postBends.get(post)?.();for(const end of stop)end();}
  });
});
