import {signatureBridgesFor} from '../src/world/highway-structures';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { loadWorld } from '../src/world/load-world';
import { carveRiverbeds, clearSpans, planeCoordinates, RIVERBED_DEPTH_M, waterCrossingsFor, waterPlane, waterSurfacesForTile } from '../src/world/water-crossings';

const folder = 'assets/geodata/hope-drive/world';
afterEach(() => vi.unstubAllGlobals());

async function hope() {
  const fetcher: typeof fetch = async input => {
    const path = String(input);
    if (!/^\/world\/[a-zA-Z0-9_./-]+$/.test(path) || path.includes('..')) throw new Error('Unexpected world URL');
    return new Response(Uint8Array.from(readFileSync(join(folder, path.slice('/world/'.length)))));
  };
  vi.stubGlobal('fetch', fetcher);
  return (await loadWorld(fetcher, 'hope-preview')).route;
}

it('lists the Hope water crossings, each under a bridge of the route, with Port Mann over the Fraser', async () => {
  const route = await hope(), crossings = waterCrossingsFor(route.id);
  expect(crossings.map(c => c.name)).toEqual(expect.arrayContaining(['Fraser River (Port Mann)', 'Burrard Inlet (Second Narrows)', 'Capilano River', 'Vedder Canal']));
  expect(waterCrossingsFor('another-route')).toEqual([]);
  for (const c of crossings) {
    for (const chainage of [c.waterFromM, (c.waterFromM + c.waterToM) / 2, c.waterToM]) expect(route.sample(chainage).structure, `${c.name} at ${chainage}`).toBe('bridge');
    // The water lies below the deck.
    const plane = waterPlane(c, route, route.frame), deck = route.sample(plane.chainage);
    expect(planeCoordinates(plane, deck.x, deck.z).y, c.name).toBeLessThan(deck.y - 3);
  }
  const portMann = crossings.find(c => c.name.includes('Port Mann'))!;
  expect(portMann.fromM).toBeGreaterThan(44000); expect(portMann.toM).toBeLessThan(47000);
  const signature=signatureBridgesFor(route).find(b=>b.kind==='cable-stayed')!;
  const [a,b]=signature.towersM;expect(a).toBeGreaterThan(portMann.waterFromM);expect(a).toBeLessThan(portMann.waterToM);expect(b).toBeGreaterThan(portMann.waterToM);
  const supported=clearSpans(crossings,route).find(([from,to])=>a!>=from&&b!<=to)!;
  expect(supported).toEqual([a!-signature.backSpanM,b!+signature.backSpanM]);expect(supported[1]-supported[0]).toBeCloseTo(850,6);
});

it('draws a level water plane under Port Mann that follows the Earth and carves beds below it', async () => {
  const route = await hope(), crossings = waterCrossingsFor(route.id), portMann = crossings.find(c => c.name.includes('Port Mann'))!;
  const middle = (portMann.waterFromM + portMann.waterToM) / 2, s = route.sample(middle), anchor = { x: Math.round(s.x), y: Math.round(s.y), z: Math.round(s.z) };
  const [surface, ...rest] = waterSurfacesForTile(crossings, [middle - 1000, middle + 1000], route, route.frame, anchor);
  expect(rest).toEqual([]);
  expect(surface!.tone).toBe('silty');
  expect(surface!.uvs.length).toBe(surface!.positions.length / 3 * 2);
  // Every vertex lies on the water surface (within the fall of the Earth over a kilometre).
  const plane = waterPlane(portMann, route, route.frame);
  for (let i = 0; i < surface!.positions.length; i += 3) {
    const x = surface!.positions[i]! + anchor.x, z = surface!.positions[i + 2]! + anchor.z;
    expect(Math.abs(surface!.positions[i + 1]! + anchor.y - planeCoordinates(plane, x, z).y)).toBeLessThan(1e-3);
  }
  // Ground just above the water under the bridge is carved below it; ground well above is kept;
  // ground beside the road beyond the bridge is kept even when it is low.
  const n = { x: Math.cos(s.heading), z: -Math.sin(s.heading) }, water = planeCoordinates(plane, s.x + n.x * 200, s.z + n.z * 200).y;
  const beyond = route.sample(portMann.toM + 120);
  const positions = Float32Array.from([
    s.x + n.x * 200 - anchor.x, water + .3 - anchor.y, s.z + n.z * 200 - anchor.z,
    s.x + n.x * 200 - anchor.x, water + 20 - anchor.y, s.z + n.z * 200 - anchor.z,
    beyond.x - anchor.x, water + .2 - anchor.y, beyond.z - anchor.z,
  ]);
  expect(carveRiverbeds(positions, anchor, crossings, route, route.frame, [middle - 1000, middle + 1000])).toBe(1);
  expect(positions[1]! + anchor.y).toBeCloseTo(water - RIVERBED_DEPTH_M, 1);
  expect(positions[4]! + anchor.y).toBeCloseTo(water + 20, 3);
  expect(positions[7]! + anchor.y).toBeCloseTo(water + .2, 3);
});
