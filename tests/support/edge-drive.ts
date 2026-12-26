/** Drives a car off the road and back onto it, over the surfaces that the tiles really make solid, and says where it is caught. */
import { PhysicsWorld } from '../../src/app/physics-world';
import { solidPart, surfacePieces } from '../../src/app/surface-pieces';
import type { SurfaceMesh } from '../../src/render/world';
import { createVehicleState } from '../../src/vehicles';
import { highwaySide, linkPlans } from '../../src/world/road-links';
import { SurfaceSampler } from '../../src/world/surface-sampler';
import { drawnTiles } from './ground-tiles';
import { placed } from './link-clearance';
import { model } from './link-driver';

export interface EdgeDrive { crossings: number; walls: number; caught: { where: string; /** Speed lost at once, or upward speed gained, m/s. */ jolt: number; thrown: boolean }[] }
/** Kinds that are solid and meant to be driven over. */
export const SOFT = ['road', 'shoulder', 'terrain'], NOT_SOLID = /^(water|sign|roof)/;
const RUN_M = 7, IN_M = 4;
/** A loss of speed within a tenth of a second that no slope explains, m/s. */
/** Ground that rises or falls more than this in a metre is a bank. */
const BANK_M = .6;
const JOLT_MPS = 3, THROWN_MPS = 5;

export async function driveOverEdges(from: number, to: number, everyM: number, ways: ReadonlyArray<{ speedMps: number; degrees: number }>): Promise<EdgeDrive> {
  const { race, tiles } = await drawnTiles([[from, to]]), vehicle = createVehicleState(model, { x: 0, y: 0, z: 0 });
  const of = (keep: (kind: string) => boolean) => new SurfaceSampler(tiles.flatMap(t => t.surfaces.filter(s => keep(s.kind)).map(s => ({ positions: placed(s.positions, t.anchor), indices: s.indices }))), 6);
  const soft = of(kind => SOFT.includes(kind)), wall = of(kind => !SOFT.includes(kind) && !NOT_SOLID.test(kind));
  const middle = race.route.sample((from + to) / 2), origin = { x: Math.round(middle.x / 256) * 256, y: 0, z: Math.round(middle.z / 256) * 256 };
  Object.assign(vehicle.position, { x: middle.x, y: middle.y + 2, z: middle.z });
  const physics = await PhysicsWorld.create(null, null, vehicle); physics.rebase(origin); const kinds = new Map<number, string>();
  for (const tile of tiles) for (const s of tile.surfaces) {
    if (NOT_SOLID.test(s.kind)) continue; const mesh = { positions: s.positions, indices: s.indices } as SurfaceMesh, solid = s.uvs ? solidPart(mesh, s.uvs) : mesh;
    if (solid) for (const piece of surfacePieces(solid)) kinds.set(physics.addSurface(piece, tile.anchor, s.kind === 'terrain').handle, s.kind);
  }
  const result: EdgeDrive = { crossings: 0, walls: 0, caught: [] };
  /** How a car stands on the slope where it starts: under its four wheels, not level with its nose in the bank. */
  const heightsAlong = (x: number, z: number, fx: number, fz: number, near: number) => {
    const at = (a: number, r: number) => soft.sample(x + fx * a + fz * r, z + fz * a - fx * r, near - 6, near + 6)?.height, front = at(1.5, 0), rear = at(-1.5, 0), right = at(0, .9), left = at(0, -.9); if (front === undefined || rear === undefined || right === undefined || left === undefined) return null;
    const nose = (front - rear) / 3, roll = (right - left) / 1.8; if (Math.abs(nose) > .4 || Math.abs(roll) > .4) return null;
    const yaw = Math.atan2(fx, fz) / 2, pitch = -Math.atan(nose) / 2, bank = Math.atan(roll) / 2;
    // Yaw, then pitch about the car's own right, then roll about its own nose.
    const a = { x: Math.cos(yaw) * Math.sin(pitch), y: Math.sin(yaw) * Math.cos(pitch), z: -Math.sin(yaw) * Math.sin(pitch), w: Math.cos(yaw) * Math.cos(pitch) }, sz = Math.sin(bank), cz = Math.cos(bank);
    return { y: Math.max((front + rear) / 2, (left + right) / 2), nose, rotation: { x: a.x * cz + a.y * sz, y: a.y * cz - a.x * sz, z: a.z * cz + a.w * sz, w: a.w * cz - a.z * sz } };
  };
  const cross = (x: number, y: number, z: number, nx: number, nz: number, name: string) => {
    for (const { speedMps, degrees } of ways) for (const back of [false, true]) for (const lean of [-1, 1]) {
      const a = degrees * Math.PI / 180, dx = nx * Math.sin(a) + nz * Math.cos(a) * lean, dz = nz * Math.sin(a) - nx * Math.cos(a) * lean, sign = back ? -1 : 1, before = (back ? RUN_M : IN_M) / Math.sin(a), after = (back ? IN_M : RUN_M) / Math.sin(a);
      // The way there: no wall beside it, and no bank or drop that would stop or throw any car (a step is what is looked for).
      let clear = true;
      for (const track of [-1, 0, 1]) { const line: number[] = []; let h = y;
        for (const way of [-1, 1]) { h = y; const part: number[] = []; for (let d = 0; d <= (way < 0 ? before : after) + 3 && clear; d += .5) {
          const px = x + dx * sign * d * way + dz * track, pz = z + dz * sign * d * way - dx * track, g = soft.sample(px, pz, h - 3, h + 1.2)?.height, w = wall.sample(px, pz, h - .5, h + 2.5)?.height;
          if (g === undefined || w !== undefined && w > g + .1) { clear = false; break; } part.push(h = g); }
          line.push(...(way < 0 ? part.reverse() : part)); }
        for (let i = 2; i < line.length && clear; i++) if (line[i]! - line[i - 2]! > BANK_M || line[i - 2]! - line[i]! > BANK_M) clear = false; }
      if (!clear) { result.walls++; continue; }
      const sx = x - dx * sign * before, sz = z - dz * sign * before, foot = heightsAlong(sx, sz, dx * sign, dz * sign, y); if (!foot) continue;
      const car = createVehicleState(model, { x: sx, y: foot.y + model.cogHeightM + .08, z: sz }); car.heading = Math.atan2(dx * sign, dz * sign); car.speedMps = speedMps; car.verticalSpeedMps = speedMps * foot.nose; car.rotation = foot.rotation; physics.setVehicle(car);
      result.crossings++; const hits = physics.impactCount, steps = Math.min(600, Math.ceil((before + after) / speedMps * 120)), speeds: number[] = [], rises: number[] = []; let why = '', jolt = 0, thrown = false;
      for (let k = 0; k < steps && !why; k++) {
        physics.step({ throttle: .25, brake: 0, steer: 0 }, { grip: 1, gradeRad: 0, ambientTemperatureC: 15, windForwardMps: 0 });
        const speed = Math.hypot(car.speedMps, car.lateralSpeedMps); speeds.push(speed); rises.push(car.verticalSpeedMps ?? 0);
        // It stood in the bank from the start, or it drove along a bank so steep that it rolled over.
        if (physics.impactCount > hits && (k < 6 || (physics.lastImpact as { rollOver?: boolean } | null)?.rollOver)) { why = ''; result.crossings--; break; }
        if (physics.impactCount > hits || k > 24 && speeds[k - 12]! - speed > JOLT_MPS) { if (touching(physics, kinds).some(kind => !SOFT.includes(kind))) { why = ''; result.walls++; result.crossings--; break; } }
        if (physics.impactCount > hits) { jolt = physics.lastImpact?.deltaVMps ?? 0; why = `hit something at ${jolt.toFixed(1)} m/s`; }
        else if (k > 24 && speeds[k - 12]! - speed > JOLT_MPS) { jolt = speeds[k - 12]! - speed; why = `lost ${jolt.toFixed(1)} m/s at once`; }
        else if (k > 24 && rises[k]! - rises[k - 6]! > THROWN_MPS) { jolt = rises[k]! - rises[k - 6]!; thrown = true; why = `thrown up at ${jolt.toFixed(1)} m/s`; }
      }
      if (why) { const p = race.route.project(car.position.x, car.position.z, (from + to) / 2, to - from + 2000); result.caught.push({ jolt, thrown, where: `${name}, ${back ? 'back on' : 'off'} at ${degrees} degrees and ${Math.round(speedMps * 3.6)} km/h: ${why} (km ${(p.chainage / 1000).toFixed(3)}, ${Math.abs(p.lateral).toFixed(1)} m ${p.lateral < 0 ? 'left' : 'right'})` }); }
    }
  };
  try {
    for (const section of race.sections) {
      const route = section.world.route, move = route.frame.transformTo(race.route.frame), own = [Math.max(from, section.startM + 30) - section.offsetM, Math.min(to, section.endM - 30) - section.offsetM] as const;
      const go = (x: number, y: number, z: number, nx: number, nz: number, name: string) => { const p = move.point({ x, y, z }), q = move.point({ x: x + nx, y, z: z + nz }), g = soft.sample(p.x, p.z, p.y - 2, p.y + 1)?.height; if (g !== undefined) cross(p.x, g, p.z, q.x - p.x, q.z - p.z, name); };
      for (let s = own[0]; s < own[1]; s += everyM) {
        const p = route.sample(s); if (p.structure === 'bridge' || p.structure === 'tunnel') continue;
        for (const side of [-1, 1] as const) { const o = highwaySide(route, s, side).paved, c = Math.cos(p.heading), n = -Math.sin(p.heading); go(p.x + c * o, p.y, p.z + n * o, c * side, n * side, `km ${((s + section.offsetM) / 1000).toFixed(3)} ${side < 0 ? 'left' : 'right'}`); }
      }
      for (const plan of linkPlans(route, own[0], own[1])) for (const link of plan.links) {
        const at = (link.fromM + link.toM) / 2; if (link.spec.kind === 'path' || link.spec.kind === 'rail' || at < own[0] || at >= own[1]) continue;
        for (let i = 2; i < link.rows.length - 2; i += Math.max(1, Math.round(everyM / 5))) { const row = link.rows[i]!; if (row.bridge || row.beside) continue; for (const side of [-1, 1]) { const o = side < 0 ? row.left : row.right; go(row.x + row.nx * o, row.y + row.tilt * o, row.z + row.nz * o, row.nx * side, row.nz * side, `${link.spec.kind} ${link.spec.id} at km ${((row.s + section.offsetM) / 1000).toFixed(3)} ${side < 0 ? 'left' : 'right'}`); } }
      }
    }
  } finally { physics.dispose(); }
  return result;
}

/** What the car's body touches now. */
function touching(physics: PhysicsWorld, kinds: ReadonlyMap<number, string>): string[] {
  const w = physics as unknown as { world: { contactPair(a: unknown, b: unknown, f: (m: { numContacts(): number; contactDist(i: number): number }) => void): void }; chassisColliders: unknown[]; surfaces: Map<{ handle: number }, number> }, found = new Set<string>();
  for (const chassis of w.chassisColliders) for (const collider of w.surfaces.keys()) w.world.contactPair(chassis, collider, m => { for (let i = 0; i < m.numContacts(); i++) if (m.contactDist(i) < .1) found.add(kinds.get(collider.handle) ?? 'something'); });
  return [...found];
}
