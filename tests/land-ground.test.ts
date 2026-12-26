import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CROPS, LAND, REGIONS, regionAt } from '../src/world/land-classes';
import { CLASS_PX, fieldAt, LAND_STEP_M, mapLevels, MAP_PX, OpenCell, paintSquare, SQUARE_M, useOfSquare, type LandCell } from '../src/world/land-map';
import { CROP_LOOKS, LAND_SEASONS, landSeason, turnSeason } from '../src/world/land-seasons';
import { LAND_CELLS, LAND_ATTRIBUTION } from '../src/world/generated/land-cells';
import { landReach } from '../src/render/land-reach';
import { QUALITY } from '../src/render/quality';

const VALLEY = 'assets/geodata/hope-drive/world/land', small = MAP_PX.small;
/** The land cell with the most farmland among the first ones of the valley. */
const cells = readdirSync(VALLEY).map(name => JSON.parse(readFileSync(`${VALLEY}/${name}`, 'utf8')) as LandCell), farmland = (cell: LandCell) => cell.land.filter(a => a[0] === LAND.field).length;
const farm = new OpenCell(cells.reduce((a, b) => farmland(b) > farmland(a) ? b : a));
const [i, j] = (() => {
  // A square with several fields.
  let best = [0, 0], most = -1;
  for (let a = Math.floor(farm.x / SQUARE_M); a < (farm.x + 4096) / SQUARE_M; a++) for (let b = Math.floor(farm.z / SQUARE_M); b < (farm.z + 4096) / SQUARE_M; b++) { const n = useOfSquare([farm], a, b).classes.filter(c => c === LAND.field).length; if (n > most) { most = n; best = [a, b]; } }
  return best as [number, number];
})();

describe('the mapped land beside the highway (D37, G29)', () => {
  it('is served in cells that match their index, with the credit OpenStreetMap asks for', () => {
    expect(LAND_ATTRIBUTION).toContain('OpenStreetMap contributors'); expect(LAND_ATTRIBUTION).toContain('ODbL');
    const index = Object.values(LAND_CELLS); expect(index).toHaveLength(7);
    expect(readdirSync(VALLEY)).toHaveLength(Object.keys(index[0]!).length);
    for (const cell of cells) { expect(cell.schema).toBe('tcr-land-cell/1'); for (const [kind] of cell.land) expect(Object.values(LAND)).toContain(kind); }
  });
  it('gives every kilometre a region, from the coast to the Rockies', () => {
    expect(regionAt(0)).toBe('north-shore'); expect(regionAt(100_000)).toBe('valley'); expect(regionAt(450_000)).toBe('dry-thompson'); expect(regionAt(940_000)).toBe('rockies');
    let last = 0; for (let m = 0; m < 944_000; m += 500) { const at = REGIONS.indexOf(regionAt(m)); expect(at).toBeGreaterThanOrEqual(last); last = at; }
  });
  it('is painted the same every time, and differently in each season', () => {
    const paint = (season: typeof LAND_SEASONS[number]) => paintSquare([farm], 1, i, j, small, season).colour;
    expect(paint('summer')).toEqual(paint('summer'));
    const seen = LAND_SEASONS.map(season => { const c = paint(season); let r = 0, g = 0; for (let k = 0; k < c.length; k += 4) { r += c[k]!; g += c[k + 1]!; } return g / r; });
    // Greenest in spring and summer, brownest in winter.
    expect(Math.min(seen[0]!, seen[1]!)).toBeGreaterThan(Math.max(seen[2]!, seen[3]!));
  });
  it('covers each square edge to edge, so squares that meet show no gap', () => {
    const use = useOfSquare([farm], i, j); expect(use.classes).toHaveLength(CLASS_PX * CLASS_PX);
    const left = paintSquare([farm], 1, i, j, small), right = paintSquare([farm], 1, i + 1, j, small), px = small.colour; let apart = 0, rows = 0;
    for (let r = 0; r < px; r++) { const a = (r * px + px - 1) * 4, b = r * px * 4; if (left.classes[Math.floor((r + .5) * CLASS_PX / px) * CLASS_PX + CLASS_PX - 1] !== right.classes[Math.floor((r + .5) * CLASS_PX / px) * CLASS_PX]) continue; rows++; apart += Math.abs(left.colour[a + 1]! - right.colour[b + 1]!); }
    expect(rows).toBeGreaterThan(px / 2); expect(apart / rows).toBeLessThan(14);
  });
  it('divides large farmland into fields that keep their crop and their rows', () => {
    const area = { kind: LAND.field, crop: '', bearing: .4, seed: 99, hectares: 400 }, seen = new Set<number>(), crops = new Set<string>();
    for (let x = 0; x < 2000; x += 40) for (let z = 0; z < 2000; z += 40) { const f = fieldAt(area, 'valley', x, z), again = fieldAt(area, 'valley', x, z); expect(f).toEqual(again); seen.add(f.id); crops.add(f.crop); expect(CROPS).toContain(f.crop); }
    expect(seen.size).toBeGreaterThan(20); expect(crops.size).toBeGreaterThan(3);
    expect(fieldAt({ ...area, crop: 'blueberry' }, 'valley', 500, 700).crop).toBe('blueberry');
  });
  it('has a look for every crop in every season: red blueberries in October, no corn in April', () => {
    for (const season of LAND_SEASONS) for (const crop of CROPS) for (const c of [...CROP_LOOKS[season][crop].rgb, ...CROP_LOOKS[season][crop].between]) { expect(c).toBeGreaterThanOrEqual(30); expect(c).toBeLessThanOrEqual(230); }
    const [r, g, b] = CROP_LOOKS.autumn.blueberry.rgb; expect(r).toBeGreaterThan(2 * g); expect(r).toBeGreaterThan(2 * b);
    expect(CROP_LOOKS.spring.corn.rgb[0]).toBeGreaterThan(CROP_LOOKS.spring.corn.rgb[1]); expect(landSeason('christmas')).toBe('winter');
    const coast = [110, 124, 64], inland = [110, 124, 64]; turnSeason(coast, 'grass', 'winter', 'valley'); turnSeason(inland, 'grass', 'winter', 'columbia'); expect(coast[1]! / coast[0]!).toBeGreaterThan(inland[1]! / inland[0]!);
  });
  it('paves a lot to its mapped outline and no farther, and keeps it off the verge of the highway', () => {
    // One lot of 400 by 400 m, its corner 200 m into the square, with a pond in it; the highway runs along its left side.
    const outline = (x: number, z: number, side: number) => [x, z, side, 0, 0, side, -side, 0, 0, -side], data = { ...farm.data, land: [], streets: [], rails: [], rivers: [] } as unknown as LandCell;
    const lot = { ...data, land: [[LAND.commercial, [outline(200 / LAND_STEP_M, 200 / LAND_STEP_M, 400 / LAND_STEP_M)]], [LAND.water, [outline(400 / LAND_STEP_M, 400 / LAND_STEP_M, 60 / LAND_STEP_M)]]] } as unknown as LandCell;
    const cell = new OpenCell(lot), a = cell.x / SQUARE_M, b = cell.z / SQUARE_M, px = MAP_PX.full.detail, metre = px / SQUARE_M, paved = (square: ReturnType<typeof paintSquare>, x: number, z: number) => square.detail[(Math.floor(z * metre) * px + Math.floor(x * metre)) * 4]! > 127;
    const free = paintSquare([cell], 1, a, b), road = Array.from({ length: 60 }, (_, k) => [cell.x + 190, cell.z + k * 20]).flat(), kept = paintSquare([cell], 1, a, b, MAP_PX.full, 'summer', road);
    expect(paved(free, 206, 300)).toBe(true); expect(paved(free, 194, 300)).toBe(false); expect(paved(free, 594, 300)).toBe(true); expect(paved(free, 606, 300)).toBe(false); expect(paved(free, 430, 430)).toBe(false);
    expect(paved(kept, 206, 300)).toBe(false); expect(paved(kept, 222, 300)).toBe(false); expect(paved(kept, 236, 300)).toBe(true); expect(paved(kept, 594, 300)).toBe(true);
  });
  it('paints water blue enough in the light picture of the lowest level that the shader knows every river by it, the silty ones too', () => {
    const outline = [200, 200, 1200, 0, 0, 1200, -1200, 0, 0, -1200], { colour: px } = small, at = (Math.floor(px * 300 / SQUARE_M) * px + Math.floor(px * 300 / SQUARE_M)) * 4;
    const seen = (region: typeof REGIONS[number], kind: number) => {
      const cell = new OpenCell({ ...farm.data, region, land: [[kind, [outline]]], streets: [], rails: [], rivers: [] } as unknown as LandCell), c = paintSquare([cell], 1, cell.x / SQUARE_M, cell.z / SQUARE_M, small).colour;
      expect(c[at + 3]).toBe(255); return (c[at + 2]! - c[at]!) / 255 * .86 * 1.1; // As land-ground.ts reads it: water from .03 up, all of it at .09.
    };
    for (const region of REGIONS) { expect(seen(region, LAND.water), region).toBeGreaterThan(.075); expect(seen(region, LAND.field), region).toBeLessThan(.03); }
  });
  it('makes its smaller pictures by averaging, down to one texel', () => {
    const levels = mapLevels(new Uint8Array(8 * 8 * 4).fill(100), 8); expect(levels.map(l => l.length)).toEqual([256, 64, 16, 4]); expect(levels.at(-1)![0]).toBe(100);
  });
});
describe('how far the land shows (G15, G16)', () => {
  it('adds no trees, buildings, trains or animals at the two lowest graphics levels', () => {
    for (const level of ['Minimum', 'Low'] as const) expect(Object.values(landReach(QUALITY[level])).every(m => m === 0)).toBe(true);
  });
  it('reaches farther at each higher level, never past the render distance', () => {
    const reach = (['Medium', 'High', 'Ultra', 'Extreme'] as const).map(level => ({ own: landReach(QUALITY[level]), view: QUALITY[level].viewDistance }));
    reach.forEach(({ own, view }, k) => { expect(own.farM).toBeLessThanOrEqual(view); if (k) { expect(own.farM).toBeGreaterThan(reach[k - 1]!.own.farM); expect(own.smallM).toBeGreaterThan(reach[k - 1]!.own.smallM); } });
  });
});

it('distinguishes damp coastal ground from dry interior soil on the small map',()=>{
  const outline=[200,200,1200,0,0,1200,-1200,0,0,-1200];
  const green=(region:typeof REGIONS[number])=>{
    const cell=new OpenCell({...farm.data,region,land:[[LAND.bare,[outline],'',0,0,1]],streets:[],rails:[],rivers:[]});
    const {colour,colourPx}=paintSquare([cell],1,cell.x/SQUARE_M,cell.z/SQUARE_M,small,'summer');
    const at=Math.floor(colourPx*300/SQUARE_M)*(colourPx+1)*4;
    return colour[at+1]!-colour[at]!;
  };
  expect(green('valley')).toBeGreaterThan(0);
  expect(green('dry-thompson')).toBeLessThan(0);
});
