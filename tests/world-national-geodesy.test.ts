import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { ecefToGeodetic, geodeticToEcef, LocalFrame, RigidFrameTransform, rebaseKinematics } from '../src/world/geodesy';
import type { Quaternion, RotationMatrix, Vec3 } from '../src/world/geodesy';

function distance(a: Vec3, b: Vec3): number { return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z); }
function norm(a: Vec3): number { return Math.hypot(a.x, a.y, a.z); }
function rotate(q: Quaternion, v: Vec3): Vec3 {
  const t = { x: 2 * (q.y * v.z - q.z * v.y), y: 2 * (q.z * v.x - q.x * v.z), z: 2 * (q.x * v.y - q.y * v.x) };
  return { x: v.x + q.w * t.x + q.y * t.z - q.z * t.y, y: v.y + q.w * t.y + q.z * t.x - q.x * t.z, z: v.z + q.w * t.z + q.x * t.y - q.y * t.x };
}
const western = { lat: 49.373328658994055, lon: -123.27204873215837, height: -5.8599986443296075 };
describe('national ECEF/local-frame transforms (numeric coordinates; not source survey accuracy)', () => {
  it('matches the published PROJ topocentric example after explicit ENU to EUN axis ordering', () => {
    const frame = new LocalFrame({ lat: 55, lon: 5, height: 200 });
    const p = frame.toLocal({ lat: 53.80939444, lon: 2.12955, height: 73 });
    expect(Math.abs(p.x - -189013.869)).toBeLessThan(.001);
    expect(Math.abs(p.y - -4220.171)).toBeLessThan(.001);
    expect(Math.abs(p.z - -128642.040)).toBeLessThan(.001);
  });
  it('round trips arbitrary Cartesian positions directly through ECEF without geodetic inversion', () => {
    for (const origin of [western, { lat: 90, lon: 180, height: 0 }, { lat: -89, lon: -179, height: 500 }, { lat: 0, lon: 0, height: 0 }]) {
      const frame = new LocalFrame(origin);
      for (const p of [{ x: 1700.5, y: -8.25, z: -2400.75 }, { x: 5e6, y: -2e6, z: 3e6 }]) expect(distance(frame.ecefToLocal(frame.localToEcef(p)), p)).toBeLessThan(4e-9);
    }
  });
  it('inverts generated WGS84 coordinates near both poles to micrometre height precision', () => {
    for (const lat of [89.999999, -89.999999]) {
      const original = { lat, lon: -123.27204873215837, height: 345.67 };
      const inverse = ecefToGeodetic(geodeticToEcef(original));
      expect(Math.abs(inverse.lat - lat)).toBeLessThan(1e-10);
      expect(Math.abs(inverse.height - original.height)).toBeLessThan(1e-6);
    }
  });
  it('rejects the exact geocentre where ECEF inversion is undefined', () => {
    expect(() => ecefToGeodetic({ x: 0, y: 0, z: 0 })).toThrow(/geocentre/);
  });
  it('changes direction and quaternion consistently across large rotations, including quaternion branch cases', () => {
    const from = new LocalFrame(western), v = { x: 87, y: -4, z: 112 };
    const q = { x: .1, y: .2, z: -.3, w: Math.sqrt(.86) };
    for (const origin of [{ lat: 46.2, lon: -63.2, height: 15 }, { lat: -49, lon: 57, height: 200 }, { lat: 49, lon: 57, height: 0 }, { lat: -49, lon: -123, height: 0 }]) {
      const to = new LocalFrame(origin), transform = from.transformTo(to);
      expect(Math.abs(norm(transform.direction(v)) - norm(v))).toBeLessThan(1e-12);
      expect(distance(to.directionToEcef(transform.direction(v)), from.directionToEcef(v))).toBeLessThan(1e-12);
      expect(distance(rotate(transform.rotation(q), v), transform.direction(rotate(q, v)))).toBeLessThan(1e-12);
      const p = { x: 74, y: 2, z: 103 };
      expect(distance(transform.inverse().point(transform.point(p)), p)).toBeLessThan(4e-9);
      expect(distance(to.localToEcef(transform.point(p)), from.localToEcef(p))).toBeLessThan(5e-9);
    }
  });
  it('preserves exact non-coordinate state and does not mistake angular velocity for a position', () => {
    const frame = new LocalFrame(western), next = new LocalFrame({ lat: 46.2, lon: -63.2, height: 15 });
    const state = { position: { x: 1, y: 2, z: 3 }, rotation: { x: 0, y: 0, z: 0, w: 1 }, linearVelocity: { x: 15, y: 2, z: 81 }, angularVelocity: { x: .1, y: -.4, z: .3 }, resources: { fuelLitres: 39.172, batteryKWh: 60.44, nitro: .8 }, damage: { chassis: .37 }, elapsedSeconds: 523.1234, wheelSpin: [20, 21, 20, 21] };
    const before = structuredClone(state), moved = rebaseKinematics(state, frame.transformTo(next));
    expect(state).toEqual(before);
    expect(moved.resources).toBe(state.resources); expect(moved.damage).toBe(state.damage); expect(moved.wheelSpin).toBe(state.wheelSpin); expect(moved.elapsedSeconds).toBe(state.elapsedSeconds);
    expect(Math.abs(norm(moved.angularVelocity) - norm(state.angularVelocity))).toBeLessThan(1e-15);
    expect(distance(next.directionToEcef(moved.linearVelocity), frame.directionToEcef(state.linearVelocity))).toBeLessThan(1e-12);
    expect(distance(rotate(moved.rotation, { x: 0, y: 0, z: 1 }), { x: 0, y: 0, z: 1 })).toBeGreaterThan(.1);
  });
  it('retains metre distances through all 234 actual Ottawa-v2 package frames without changing canonical chainage', () => {
    const manifest = JSON.parse(readFileSync('assets/geodata/national-packages-ottawa-v2/manifest.json', 'utf8'));
    const origins = manifest.tiles.map((tile: { path: string }) => {
      const sample = JSON.parse(gunzipSync(readFileSync(tile.path)).toString()).samples[0];
      return { lon: sample[0], lat: sample[1], height: sample[4] };
    });
    expect(origins.length).toBe(234); expect(manifest.canonicalLengthMetres).toBe(5844195.535394364);
    let frame = new LocalFrame(origins[0]), p = { x: 10, y: 5, z: 12 }, b = { x: 13, y: 9, z: 24 }, velocity = { x: 75, y: -1, z: 88 };
    const ecef = frame.localToEcef(p), globalVelocity = frame.directionToEcef(velocity), initialDistance = distance(p, b);
    for (const origin of [...origins.slice(1), origins[0]]) {
      const next = new LocalFrame(origin), transform = frame.transformTo(next);
      p = transform.point(p); b = transform.point(b); velocity = transform.direction(velocity); frame = next;
    }
    expect(distance(frame.localToEcef(p), ecef)).toBeLessThan(2e-7);
    expect(Math.abs(distance(p, b) - initialDistance)).toBeLessThan(2e-7);
    expect(distance(frame.directionToEcef(velocity), globalVelocity)).toBeLessThan(1e-10);
    const east = new LocalFrame(origins.at(-1));
    const translationOnlyError = distance(east.directionToEcef({ x: 75, y: -1, z: 88 }), globalVelocity);
    expect(translationOnlyError).toBeGreaterThan(50);
  });
  it('rejects overflowing rotated vector sums and point transforms', () => {
    const s = Math.SQRT1_2;
    const rotated = new RigidFrameTransform([s, -s, 0, s, s, 0, 0, 0, 1], { x: 0, y: 0, z: 0 });
    expect(() => rotated.direction({ x: Number.MAX_VALUE, y: Number.MAX_VALUE, z: 0 })).toThrow(/vector/);
    const translated = new RigidFrameTransform([1, 0, 0, 0, 1, 0, 0, 0, 1], { x: Number.MAX_VALUE, y: 0, z: 0 });
    expect(() => translated.point({ x: Number.MAX_VALUE, y: 0, z: 0 })).toThrow(/vector/);
  });
  it('rejects scale/reflection/nonfinite transforms and freezes origin inputs against mutation', () => {
    expect(() => new RigidFrameTransform([2, 0, 0, 0, 1, 0, 0, 0, 1], { x: 0, y: 0, z: 0 })).toThrow(/scale/);
    expect(() => new RigidFrameTransform([-1, 0, 0, 0, 1, 0, 0, 0, 1], { x: 0, y: 0, z: 0 })).toThrow(/handedness/);
    const sparse: number[] = Array(9);
    sparse[0] = 1; sparse[4] = 1; sparse[8] = 1;
    expect(() => new RigidFrameTransform(sparse as unknown as RotationMatrix, { x: 0, y: 0, z: 0 })).toThrow(/rotation/);
    const origin = { ...western }, frame = new LocalFrame(origin), global = frame.localToEcef({ x: 0, y: 0, z: 0 });
    origin.lat = 0; expect(frame.origin.lat).toBe(western.lat); expect(frame.localToEcef({ x: 0, y: 0, z: 0 })).toEqual(global);
    expect(() => frame.directionToEcef({ x: NaN, y: 0, z: 0 })).toThrow(/vector/);
    expect(() => frame.transformTo(frame).rotation({ x: 0, y: 0, z: 0, w: 0 })).toThrow(/quaternion/);
  });
});
