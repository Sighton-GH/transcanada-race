/** The one frame of the race (src/world/drive-frame.ts), checked on the road points of every packaged section. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { RIGID_FRAME_LIMIT_LON } from '../scripts/race-legs.mjs';
import { PhysicsWorld } from '../src/app/physics-world';
import { RACE_FRAME_ORIGIN, RACE_SECTIONS } from '../src/race/legs';
import { createVehicleState } from '../src/vehicles';
import { DriveFrame, RIGID_LIMIT_LON, joinedFrame, mapBack, mapInto, raceDriveFrame, rigidFrame, type FrameLike } from '../src/world/drive-frame';
import { LocalFrame, geodesicDistance, type Geodetic, type Vec3 } from '../src/world/geodesy';
import { localVerticalAt, trueNorthRad } from '../src/world/race-vertical';

/** A road point on the globe and in its package's own frame. */
interface RoadPoint extends Geodetic, Vec3 { chainage: number }
interface Section { id: string; frame: LocalFrame; points: RoadPoint[] }
const LEGS = JSON.parse(readFileSync('tools/legs/highway-1-legs.json', 'utf8')) as { legs: Array<{ id: string; world: string }> };
/** Every section's own road, as packaged: about one point in 10 m. */
const sections: Section[] = LEGS.legs.map(({ id, world }) => {
  const manifest = JSON.parse(readFileSync(join(world, 'route-manifest.json'), 'utf8')) as { route: { url: string } };
  const route = JSON.parse(readFileSync(join(world, manifest.route.url.replace(/^\/world\//, '')), 'utf8')) as { origin: Geodetic; points: Array<Geodetic & { chainage: number }> }, own = new LocalFrame(route.origin);
  return { id, frame: own, points: route.points.map(p => ({ lat: p.lat, lon: p.lon, height: p.height, chainage: p.chainage, ...own.toLocal(p) })) };
});
const frame = raceDriveFrame(), west = new LocalFrame(RACE_FRAME_ORIGIN);
const sub = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z }), dot = (a: Vec3, b: Vec3) => a.x * b.x + a.y * b.y + a.z * b.z, size = (a: Vec3) => Math.hypot(a.x, a.y, a.z);
const angleDeg = (a: Vec3, b: Vec3) => 2 * Math.asin(Math.min(1, size(sub(a, b)) / 2)) * 180 / Math.PI;
/** The road's slope against the vertical where the car is, as gravity and the tyres have it. */
const slopeIn = (of: FrameLike, a: Vec3, b: Vec3) => {
  const d = sub(b, a), up = localVerticalAt(of, { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: (a.z + b.z) / 2 }).up, rise = dot(d, up);
  return rise / Math.sqrt(dot(d, d) - rise * rise);
};

describe('the drive frame', () => {
  it('covers every section of the race', () => {
    expect(sections.map(s => s.id)).toEqual(RACE_SECTIONS.map(s => s.leg.id));
    expect(sections.length).toBe(47);
    expect(sections.at(-1)!.points.at(-1)!.lon).toBeGreaterThan(-63.8);
  });

  it('is the tangent frame itself up to its line, to the last bit', () => {
    expect(RIGID_FRAME_LIMIT_LON).toBe(RIGID_LIMIT_LON);
    expect(joinedFrame(RACE_FRAME_ORIGIN)).toBe(frame); expect(frame.origin).toEqual(RACE_FRAME_ORIGIN);
    // The first seven sections lie wholly west of the line, with a hillside to spare; only the eighth crosses it.
    for (const section of sections.slice(0, 7)) expect(Math.max(...section.points.map(p => p.lon)), section.id).toBeLessThan(RIGID_LIMIT_LON - .05);
    for (const section of sections.slice(0, 8)) for (let i = 0; i < section.points.length; i += 97) {
      const g = section.points[i]!; if (g.lon > RIGID_LIMIT_LON) continue;
      const p = west.toLocal(g); expect(frame.toLocal(g)).toEqual(p); expect(frame.toGlobal(p)).toEqual(west.toGlobal(p));
    }
    // Packages up to there keep moving by one rigid transform, the same as before.
    const pkg = sections[6]!.frame, map = mapInto(pkg, frame, -115.6), before = pkg.transformTo(west), p = sections[6]!.points.at(-1)!;
    expect(map.rigid).toBeDefined(); expect(map.point(p)).toEqual(before.point(p)); expect(map.rotationAt(p)).toEqual(before.matrix);
    expect(rigidFrame(frame)).toBe(frame.west);
    // A joined route at any other origin (short test routes) has a plain tangent frame.
    expect(joinedFrame({ lat: 49, lon: -121, height: 0 })).toBeInstanceOf(LocalFrame);
  });

  it('goes there and back within a micrometre, keeps lengths within 0.08 % and the vertical within 3.6 degrees, all along the road', () => {
    let back = 0, up = 1, low = 0, high = 0, lowEased = 0, highEased = 0;
    for (const { points } of sections) for (let i = 0; i + 1 < points.length; i += 20) {
      const g = points[i]!, n = points[i + 1]!, p = frame.toLocal(g), q = frame.toLocal(n), r = frame.toGlobal(p), again = frame.toLocal(r);
      back = Math.max(back, size(sub(again, p)), geodesicDistance(r, g), Math.abs(r.height - g.height));
      up = Math.min(up, frame.verticalAt(p).up.y);
      const true_ = size(sub(n, g)); if (true_ < 2) continue;
      const scale = size(sub(q, p)) / true_ - 1;
      if (g.lon > -113) { low = Math.min(low, scale); high = Math.max(high, scale); } else { lowEased = Math.min(lowEased, scale); highEased = Math.max(highEased, scale); }
    }
    expect(back).toBeLessThan(1e-6);
    expect(up).toBeGreaterThan(.998);
    // The map; the best any flat map of this road could do is 0.065 % either way.
    expect(low).toBeGreaterThan(-.00076); expect(high).toBeLessThan(.00063);
    // Up to where the tangent frame is eased into it (exact up to the line).
    expect(lowEased).toBeGreaterThan(-.00004); expect(highEased).toBeLessThan(.0004);
  });

  it('shows gravity and the tyres the road\'s own grade, within 0.05 %', () => {
    let worst = 0, steepest = 0, checked = 0;
    for (const { points, frame: own } of sections) for (let i = 0; i < points.length; i += 23) {
      const a = points[i]!; let j = i + 1; while (j < points.length && points[j]!.chainage - a.chainage < 10) j++;
      const b = points[j]; if (!b) break;
      const packaged = slopeIn(own, a, b), driven = slopeIn(frame, frame.toLocal(a), frame.toLocal(b));
      worst = Math.max(worst, Math.abs(driven - packaged)); steepest = Math.max(steepest, Math.abs(packaged)); checked++;
    }
    expect(checked).toBeGreaterThan(15_000); expect(steepest).toBeGreaterThan(.06);
    expect(worst).toBeLessThan(.0005);
  });

  it('has no step, no kink and no jump of the vertical, at its line or anywhere east of it', () => {
    for (const lat of [49.5, 51.17, 52]) {
      // Along the parallel in 70 m steps, through the line and on past where the easing ends; then coarser to the end.
      const walk = (fromLon: number, toLon: number, stepLon: number) => {
        let last: { p: Vec3; dir?: Vec3; up: Vec3 } | undefined;
        for (let lon = fromLon; lon < toLon; lon += stepLon) {
          const p = frame.toLocal({ lat, lon, height: 1400 }), up = frame.verticalAt(p).up;
          let dir: Vec3 | undefined;
          if (last) {
            const d = sub(p, last.p), l = size(d), true_ = geodesicDistance({ lat, lon }, { lat, lon: lon - stepLon });
            // Away from the road (land seen, not driven) the scale may stray a little further.
            expect(Math.abs(l / true_ - 1)).toBeLessThan(.003);
            dir = { x: d.x / l, y: d.y / l, z: d.z / l };
            if (last.dir) expect(angleDeg(dir, last.dir)).toBeLessThan(l / 1000 * .02 + 1e-5);
            expect(angleDeg(up, last.up)).toBeLessThan(l / 1000 * .02 + 1e-5);
          }
          last = { p, up, ...(dir ? { dir } : {}) };
        }
      };
      walk(RIGID_LIMIT_LON - .02, RIGID_LIMIT_LON + .02, .001); walk(-116, -112, .02); walk(-112, -63, .25);
    }
  });

  it('turns true north against its own +z towards the east, and lies flat there', () => {
    const north = (g: Geodetic) => {
      const p = frame.toLocal(g), q = frame.toLocal({ ...g, lat: g.lat + 1e-4 }), vertical = localVerticalAt(frame, p), turned = trueNorthRad(vertical);
      expect(turned).toBeCloseTo(Math.atan2(q.x - p.x, q.z - p.z), 3);
      return turned * 180 / Math.PI;
    };
    expect(Math.abs(north({ lat: 50.3, lon: -119.45, height: 0 }))).toBeLessThan(1e-9);
    expect(Math.abs(north({ lat: 51.17, lon: -115.57, height: 1400 }))).toBeLessThan(3.1);
    const places = [-104.6, -97.1, -89.2, -79.4, -71.2, -63.7].map(lon => north({ lat: 48, lon, height: 100 }));
    for (let i = 1; i < places.length; i++) expect(Math.abs(places[i]!)).toBeGreaterThan(Math.abs(places[i - 1]!));
    expect(Math.abs(places.at(-1)!)).toBeGreaterThan(35); expect(Math.abs(places.at(-1)!)).toBeLessThan(45);
    expect(frame.verticalAt(frame.toLocal({ lat: 46.3, lon: -63.7, height: 5 })).up).toEqual({ x: 0, y: 1, z: 0 });
  });

  it('moves a package\'s points and directions there and back, whichever side of the line they are on', () => {
    for (const at of [7, 8, 11, 24, 37, 46]) {
      const { frame: pkg, points } = sections[at]!, to = mapInto(pkg, frame, Infinity), from = mapBack(frame, pkg, Infinity);
      expect(to.rigid).toBeUndefined();
      for (const p of [points[0]!, points[points.length >> 1]!, points.at(-1)!]) {
        const q = to.point(p); expect(size(sub(q, frame.toLocal(p)))).toBeLessThan(1e-6); expect(size(sub(from.point(q), p))).toBeLessThan(1e-6);
        const m = to.rotationAt(p), inverse = from.rotationAt(q);
        for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) {
          expect(m[r * 3]! * m[c * 3]! + m[r * 3 + 1]! * m[c * 3 + 1]! + m[r * 3 + 2]! * m[c * 3 + 2]!).toBeCloseTo(r === c ? 1 : 0, 9);
          expect(inverse[r * 3 + c]).toBeCloseTo(m[c * 3 + r]!, 9);
        }
        // What turns normals is how the ground there really turns.
        for (const [k, d] of [{ x: 10, y: 0, z: 0 }, { x: 0, y: 10, z: 0 }, { x: 0, y: 0, z: 10 }].entries()) {
          const moved = sub(to.point({ x: p.x + d.x, y: p.y + d.y, z: p.z + d.z }), q);
          expect(Math.abs(moved.x / 10 - m[k]!)).toBeLessThan(2e-3); expect(Math.abs(moved.y / 10 - m[3 + k]!)).toBeLessThan(2e-3); expect(Math.abs(moved.z / 10 - m[6 + k]!)).toBeLessThan(2e-3);
        }
      }
    }
  });

  it('refuses places it cannot hold', () => {
    const own = new DriveFrame();
    expect(() => own.toLocal({ lat: 90, lon: -90, height: 0 })).toThrow(/Invalid/); expect(() => own.toLocal({ lat: 50, lon: -90, height: NaN })).toThrow(/Invalid/);
    expect(() => own.toGlobal({ x: NaN, y: 0, z: 0 })).toThrow(/Invalid/);
  });
});

describe('the physics world 4,000 km from the frame\'s origin', () => {
  const start = frame.toLocal(sections.at(-1)!.points.at(-300)!), ground = { x: Math.round(start.x / 256) * 256, y: Math.round(start.y / 256) * 256, z: Math.round(start.z / 256) * 256 };
  const slab = { positions: new Float32Array([-200, 0, -200, 200, 0, -200, -200, 0, 200, 200, 0, 200]), indices: new Uint32Array([0, 2, 1, 1, 2, 3]) };
  it('keeps fixtures, posts and the road where they are through any number of origin shifts, with or without a car', async () => {
    const state = createVehicleState('atlas-v16', { x: ground.x + .3, y: ground.y + .8, z: ground.z + .7 }), physics = await PhysicsWorld.create(null, null, state);
    try {
      // Placed while the origin is still at the far end of the country, where 32 bits only resolve a quarter of a metre.
      physics.addSurface(slab, ground, true);
      const post = { x: ground.x + 5.13, y: ground.y + 1.07, z: ground.z + 9.21 }, fixture = physics.addFixture(post, { x: .1, y: 1, z: .1 }, .4), box = physics.addBoxObstacle({ ...post, x: post.x + 3 }, { x: .5, y: .5, z: .5 });
      physics.releaseVehicle();
      physics.rebase({ x: ground.x, y: 0, z: 0 }); physics.rebase({ x: 0, y: ground.y, z: ground.z });
      const at = fixture.translation(); expect(at.x).toBeCloseTo(5.13, 5); expect(at.y).toBeCloseTo(1.07, 5); expect(at.z).toBeCloseTo(9.21, 5);
      expect(box.translation().x).toBeCloseTo(8.13, 5);
      physics.setVehicle(createVehicleState('atlas-v16', { x: ground.x + .3, y: ground.y + .8, z: ground.z + .7 }));
      expect(physics.state.position.x - ground.x).toBeCloseTo(.3, 5); expect(physics.state.position.z - ground.z).toBeCloseTo(.7, 5);
      for (let i = 0; i < 480; i++) physics.step({ throttle: 0, brake: 1, steer: 0 });
      expect(physics.state.position.y - ground.y).toBeGreaterThan(.2); expect(physics.state.position.y - ground.y).toBeLessThan(.8);
      expect(Math.abs(physics.state.speedMps)).toBeLessThan(.02); expect(Object.values(physics.state.wheels).every(wheel => wheel.grounded)).toBe(true);
      for (let i = 0; i < 40; i++) physics.rebase({ x: i % 2 ? 256 : -256, y: 0, z: 0 });
      expect(fixture.translation().x).toBeCloseTo(5.13, 5);
    } finally { physics.dispose(); }
  });
});
