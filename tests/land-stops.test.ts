import { stopOpenings } from '../src/app/tile-land';
import { raceWorld } from './support/ground-tiles';
import { expect, it } from 'vitest';
import { LocalFrame } from '../src/world/geodesy';
import { LANES, SITES } from '../src/world/land-sites';
import { roadsideStops } from '../src/world/land-stops';
import { ThingBuilder } from '../src/world/land-things';
import { LandUse } from '../src/world/land-use';

it('fits the mapped lots on a level test surface, respecting excluded pavement and water', () => {
  const use = new LandUse(new Map()); let solids = 0;
  for (const site of SITES) {
    const [lat, lon, height] = site.ring[0]!;
    const frame = new LocalFrame({ lat: lat!, lon: lon!, height: height! });
    const run = (wet: boolean, paved: boolean) => {
      const out = new ThingBuilder(),
        lamps: number[] = [];
      use.waterWithin = () => wet;
      roadsideStops(
        { frame },
        {
          anchor: { x: 0, y: 0, z: 0 },
          bounds: { x0: -1, x1: 1, z0: -1, z1: 1 },
          use,
          sampler: { sampleHeight: () => 0, sample: () => undefined },
          built: () => false,
          beyondVerge: () => 30,
          clearing: (x, z) => (paved ? null : { x, z }),
        },
        out,
        lamps,
      );
      // What is as big as a bin stops a car: eight numbers each, standing on this level ground.
      const solid = out.standing; expect(solid.length % 8).toBe(0); solids = Math.max(solids, solid.length / 8);
      return out.finish();
    };
    expect(run(false, false).length, String(site.way)).toBeGreaterThan(0);
    expect(run(true, false)).toEqual([]);
    expect(run(false, true)).toEqual([]);
  }
  // A parked truck: its frame, cab, bonnet and trailers.
  expect(solids).toBeGreaterThan(4);
});

it('opens only the entry and exit on the mapped side of both highway pullouts', async () => {
  const { route } = await raceWorld();
  expect(Object.keys(LANES).length).toBe(SITES.length);
  for (const site of SITES) expect(LANES[site.way]?.length).toBeGreaterThan(1);
  const spans = stopOpenings(route, { x0: -Infinity, x1: Infinity, z0: -Infinity, z1: Infinity });
  expect(spans).toHaveLength(4);
  for (const [id, side] of [
    [299549073, 0],
    [584166717, 1],
  ] as const) {
    const line = LANES[id]!;
    const pair = spans.filter((span) => span.side === side).sort((a, b) => a.fromM - b.fromM);
    expect(pair).toHaveLength(2);
    expect(pair[0]!.toM).toBeLessThan(pair[1]!.fromM);
    for (const [lat, lon, height] of [line[0]!, line.at(-1)!]) {
      const p = route.frame.toLocal({ lat: lat!, lon: lon!, height: height! });
      const s = route.project(p.x, p.z).chainage;
      expect(pair.some(({ fromM, toM }) => Math.abs((fromM + toM) / 2 - s) < 90)).toBe(true);
    }
    for (const { fromM, toM } of pair) {
      expect(toM - fromM).toBeLessThan(40);
      for (let s = fromM; s <= toM; s++) expect(['bridge', 'tunnel']).not.toContain(route.sample(s).structure);
    }
  }
}, 90000);

it('draws every mapped Hope weighbridge lane and apron patch exactly once across neighbouring tiles', () => {
  const site = SITES.find(q=>q.way===262313439)!;
  const [lat,lon,height] = site.ring[0]!;
  const frame = new LocalFrame({lat:lat!,lon:lon!,height:height!});
  const points = [...site.ring,...LANES[site.way]!].map(([lat,lon,height])=>frame.toLocal({lat:lat!,lon:lon!,height:height!}));
  const border = { x0: Math.min(...points.map(p=>p.x))-10, x1: Math.max(...points.map(p=>p.x))+10, z0: Math.min(...points.map(p=>p.z))-10, z1: Math.max(...points.map(p=>p.z))+10 };
  const mid = (border.x0+border.x1)/2;
  const draw = (x0:number,x1:number) => {
    const out = new ThingBuilder(), use = new LandUse(new Map()), patches:string[]=[];
    const face = out.face.bind(out);
    out.face = (...args: Parameters<ThingBuilder['face']>) => {
      if(args[0].length===4&&args[0].every(p=>p[1]===.045||p[1]===.041))patches.push(JSON.stringify(args[0]));
      return face(...args);
    };
    roadsideStops({frame},{anchor:{x:0,y:0,z:0},bounds:{...border,x0,x1},use,sampler:{sampleHeight:()=>0,sample:()=>undefined},built:()=>false,beyondVerge:()=>30,clearing:(x,z)=>({x,z})},out,[]);
    return patches.sort();
  };
  const all=draw(border.x0,border.x1),left=draw(border.x0,mid),right=draw(mid,border.x1);
  expect(left.length).toBeGreaterThan(0);expect(right.length).toBeGreaterThan(0);
  expect(left.filter(p=>right.includes(p))).toEqual([]);
  expect([...left,...right].sort()).toEqual(all);
});
