import { afterAll, describe, expect, it } from 'vitest';
import { PhysicsWorld } from '../src/app/physics-world';
import { createVehicleState, IDLE_INPUT, VEHICLES } from '../src/vehicles';
import { appendRailRun } from '../src/world/median-rails';

const flat = { positions: new Float32Array([-600, 0, -600, 600, 0, -600, -600, 0, 1500, 600, 0, 1500]), indices: new Uint32Array([0, 2, 1, 1, 2, 3]) };
type Piece = { positions: Float32Array; indices: Uint32Array };
/** What stands beside the road for 700 m, in tiles of 96 m as the game loads it: concrete with both windings, a steel rail or cables. */
function barrier(kind: 'concrete' | 'w-beam' | 'cable'): Piece[] {
  if (kind !== 'concrete') { const rows = Array.from({ length: 90 }, (_, k) => ({ chainage: k * 8, base: [.195, 0, k * 8 - 60] as [number, number, number], across: [1, 0] as [number, number] })), p: number[] = [], solid: number[] = []; appendRailRun(kind, rows, p, [], [], solid); return [{ positions: Float32Array.from(p), indices: Uint32Array.from(solid) }]; }
  return Array.from({ length: 8 }, (_, tile) => { const p: number[] = [], ix: number[] = [];
    for (let k = 0; k <= 12; k++) { const z = tile * 96 + k * 8 - 60, c = [[0, -.3], [0, .9], [.5, .9], [.5, -.3]], at = p.length / 3; for (const [x, y] of c) p.push(x!, y!, z);
      if (k) for (let f = 0; f < 3; f++) { const a = at - 4 + f, b = a + 1, d = at + f, e = d + 1; ix.push(a, d, b, b, d, e, a, b, d, b, e, d); } }
    return { positions: Float32Array.from(p), indices: Uint32Array.from(ix) }; });
}
async function hit(car: string, kind: Parameters<typeof barrier>[0], kmh: number, deg: number) {
  const v = kmh / 3.6, a = deg * Math.PI / 180, state = createVehicleState(car, { x: -Math.sin(a) * v * .2 - 1.6 - Math.sin(a) * 1.4, y: .62, z: -Math.cos(a) * v * .2 }); state.heading = a; state.speedMps = v;
  const world = await PhysicsWorld.create(flat, null, state); for (const piece of barrier(kind)) world.addSurface(piece);
  let turned = 0, tipped = 0, rubbed = 0, through = -Infinity; for (let i = 0; i < 300; i++) { world.step(IDLE_INPUT); if (world.scrape?.elapsedS === state.elapsedS) rubbed++; const h = Math.atan2(Math.sin(state.heading), Math.cos(state.heading)), q = state.rotation!; turned = Math.max(turned, Math.abs(h - a) * 57.3); tipped = Math.max(tipped, Math.acos(Math.min(1, 1 - 2 * (q.x * q.x + q.z * q.z))) * 57.3); through = Math.max(through, state.position.x); }
  const lv = world.body.linvel(), lost = 1 - Math.hypot(lv.x, lv.z) / v, d = state.damage; world.dispose(); return { lost, turned, tipped, rubbed, through, structure: d.structure, body: d.body, engine: d.powertrain, dents: d.dents, dead: state.destroyed };
}
const out: string[] = []; afterAll(() => { if (process.env.TCR_SHOW) process.stdout.write(out.join('\n') + '\n'); });

describe('the angle decides what a barrier does (G08)', () => {
  it.each(VEHICLES.map(v => v.id))('%s only gets a scratched side from a brush at up to 10 degrees, and keeps its way', async car => {
    for (const kind of ['concrete', 'w-beam', 'cable'] as const) for (const [kmh, deg] of [[110, 3], [160, 6], [100, 10]] as const) {
      const r = await hit(car, kind, kmh, deg), what = `${car} ${kind} ${kmh} km/h ${deg}°`; out.push(`${what}: lost ${(r.lost * 100).toFixed(1)}% turned ${r.turned.toFixed(0)}° structure ${r.structure.toFixed(4)} body ${r.body.toFixed(3)}`);
      expect(r.lost, what).toBeLessThan(.15); expect(r.turned, what).toBeLessThan(35); expect(r.tipped, what).toBeLessThan(15); expect(r.through, what).toBeLessThan(0);
      expect(r.body, what).toBeGreaterThan(0); expect(r.structure, what).toBeLessThan(.03); expect(r.engine, what).toBeLessThan(.01); expect(r.dead, what).toBe(false); expect(r.rubbed, what).toBeGreaterThan(0);
      // The marks are on the side that touched (+x), not on the other.
      const side = (x: number) => Array.from({ length: 9 }, (_, j) => r.dents![x + 5 * j]!).reduce((a, b) => a + b); expect(side(4), what).toBeGreaterThan(side(0));
    }
  }, 30000);
  it('does more the steeper the hit, from a scratch to a wreck, and never lets a car through', async () => {
    for (const kind of ['concrete', 'w-beam', 'cable'] as const) { let last = 0; for (const deg of [5, 15, 30, 50, 90]) { const r = await hit('atlas-v16', kind, 100, deg); out.push(`${kind} 100 km/h ${deg}°: lost ${(r.lost * 100).toFixed(0)}% structure ${r.structure.toFixed(3)} turned ${r.turned.toFixed(0)}°`); expect(r.structure, `${kind} ${deg}°`).toBeGreaterThan(last); last = r.structure; expect(r.through).toBeLessThan(0); } expect(last).toBeGreaterThan(.2); }
    for (const kmh of [200, 330]) for (const deg of [30, 90]) expect((await hit('northstar-rs', 'concrete', kmh, deg)).through).toBeLessThan(0);
  });
});
