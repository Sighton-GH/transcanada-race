import RAPIER from '@dimforge/rapier3d-compat';
import { expect, it } from 'vitest';
import { PhysicsWorld } from '../src/app/physics-world';
import { solidPart } from '../src/app/surface-pieces';
import { ChaseFollow } from '../src/render/chase-camera';
import { createVehicleState, getVehicleDefinition } from '../src/vehicles';
import { canyon, canyonRoute } from '../src/world/generated/canyon-structures';
import { passRoute, sheds } from '../src/world/generated/pass-structures';
import { rivers } from '../src/world/generated/river-structures';
import { buildStructureTile, overpassPlans } from '../src/world/highway-structures';
import { frameAt } from '../src/world/interchanges';
import { section } from '../src/world/road-signs';
import { ROAD_SURFACE_RISE_M } from '../src/world/road-surface';
import { raceWorld } from './support/ground-tiles';

it('keeps traffic clear of the installed concrete and steel and the chase camera inside each gallery', async () => {
  const race = await raceWorld();
  const state = createVehicleState('atlas-v16', { x: 0, y: 0, z: 0 });
  const world = await PhysicsWorld.create(null, null, state);
  const eye = new RAPIER.Ball(.25), roof = new RAPIER.Cuboid(.2, 1, .2), cog = getVehicleDefinition(state.definitionId).cogHeightM;
  let galleries = 0, crossings = 0;
  try {
    for (const { world: { route } } of race.sections.slice(1)) {
      const spans = [
        ...(rivers[route.id] ?? []),
        ...(route.id === passRoute ? sheds : []),
        ...(route.id === canyonRoute ? [...canyon.decks, ...canyon.walls, ...canyon.faces] : []),
        ...overpassPlans(route).map(p => {
          const reach = Math.ceil((p.half + 20 * Math.abs(p.cos)) / p.sin) + 5;
          return { from: p.spec.chainageM - reach, to: p.spec.chainageM + reach };
        }),
      ];
      for (const span of spans) {
        const { from, to } = span, anchor = route.sample(from);
        const tile = buildStructureTile({ route, anchor, interval: [from, to] });
        const solids = [tile.structure, tile.steel].flatMap(mesh => {
          const part = solidPart(mesh, mesh.uvs);
          return part?.indices.length ? [world.addSurface(part)] : [];
        });
        const where = route.id + ' at ' + from;
        expect(solids.length, where).toBeGreaterThan(0);
        crossings++;
        // Adjacent full-lane boxes overlap along the road. Test triangles,
        // including the interior of each roof panel and vertical wall.
        const shed = 'open' in span;
        const follow = new ChaseFollow(), camera = { x: 0, y: 0, z: 0 };
        for (let s = from - (shed ? 40 : 0); s <= to + (shed ? 25 : 0); s++) {
          const f = frameAt(route, s), lanes = section(route, s);
          const at = (d: number, h: number) => ({
            x: f.x - anchor.x + d * f.nx, y: f.y - anchor.y + ROAD_SURFACE_RISE_M + h, z: f.z - anchor.z + d * f.nz,
          });
          const yaw = Math.atan2(f.tx, f.tz) / 2;
          const rotation = { x: 0, y: Math.sin(yaw), z: 0, w: Math.cos(yaw) };
          for (const [l, r] of [[lanes.laneLeft, lanes.laneRight], [lanes.theirLeft, lanes.theirRight]] as const) {
            if (r <= l) continue;
            // Include 40 cm below the reference pavement for the opposing crossfall.
            const box = new RAPIER.Cuboid((r - l) / 2, 2.7, .6);
            if (solids.some(c => c.intersectsShape(box, at((l + r) / 2, 2.3), rotation))) {
              throw Error(where + ' lane ' + l + ' to ' + r + ' obstructed at ' + s);
            }
          }
          if (!shed) continue;
          // Follow the right lane at 180 km/h, one metre per 20 ms.
          const d = lanes.laneRight - (lanes.laneRight - lanes.laneLeft) / (2 * lanes.lanes);
          const desired = at(d, cog + 3.1), behind = 8.2 + 50 * .025;
          desired.x -= behind * f.tx;
          desired.z -= behind * f.tz;
          follow.follow(camera, desired, .02);
          if (solids.some(c => c.intersectsShape(eye, camera, rotation))) throw Error(where + ' camera hit at ' + s);
          if (s > from && s < to) {
            // A box spans shared panel edges where a single ray may graze.
            if (!solids.some(c => c.intersectsShape(roof, at(d, 6.25), rotation))) throw Error(where + ' missing roof at ' + s);
          }
        }
        if (shed) galleries++;
        solids.forEach(c => world.removeSurface(c));
      }
    }
    expect(galleries).toBe(8);
    expect(crossings).toBeGreaterThan(40);
  } finally {
    world.dispose();
  }
}, 60000);
