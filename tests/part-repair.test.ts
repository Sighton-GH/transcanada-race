import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import type { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { PhysicsWorld } from '../src/app/physics-world';
import { repairCost, repairTick, requestRepair } from '../src/app/repair';
import { damageCost } from '../src/app/service-bill';
import { PitPlanner } from '../src/ai/autopilot-pit';
import { carAt } from '../src/race/jump';
import { createWallet } from '../src/race/wallet';
import { createPlayerVisual } from '../src/render/actor-visual';
import { captureVehiclePresentation, replayVehicleState } from '../src/render/replay-vehicle';
import type { ReplayVehicle } from '../src/race/replay';
import { applyCollision, createVehicleState, dentBody, durabilityPercent, IDLE_INPUT, repairVehicle, restoreDamage, stepVehicle, validateVehicleState, VEHICLES, WHEEL_IDS, type VehicleState } from '../src/vehicles';
import { puncture, wheelOff } from '../src/vehicles/puncture';

// G06/G07: a part repair mends a part of everything, and no damage, heat or empty wallet leaves a car that cannot move.
const GAS = { throttle: 1, brake: 0, steer: 0 };
/** Every kind of damage at once. */
function battered(id = 'atlas-v16'): VehicleState {
  const s = createVehicleState(id); for (const side of ['front', 'rear', 'left'] as const) for (let i = 0; i < 10; i++) applyCollision(s, { deltaVMps: 5, side, increment: .02, along: 0 });
  dentBody(s, { at: { x: 0, y: 0, z: 2 }, side: 'front', dv: 12, increment: .3 }); puncture(s.damage, 'frontLeft'); puncture(s.damage, 'rearRight');
  s.collapse = { front: .6, rear: .3, left: .12, right: .08, coolant: 0, airbagS: 1 }; s.film = { dirt: .8, snow: 0, bonnet: .4 }; s.temperatureC = 210; s.elapsedS = 60; for (const w of WHEEL_IDS) s.wheels[w].temperatureC = 105;
  return s;
}
/** Everything a full repair resets, as numbers that are 0 on a sound car. */
function faults(s: VehicleState): Record<string, number> {
  const d = s.damage, z = s.collapse, out: Record<string, number> = { loss: d.loss ?? 0, structure: d.structure, body: d.body, powertrain: d.powertrain, cooling: d.cooling, brakes: d.brakes, aero: d.aero, suspension: d.suspension, dents: (d.dents ?? []).reduce((a, b) => a + b, 0),
    front: z?.front ?? 0, rear: z?.rear ?? 0, left: z?.left ?? 0, right: z?.right ?? 0, coolantLost: 1 - (z?.coolant ?? 1), heat: Math.max(0, s.temperatureC - 90), dirt: s.film?.dirt ?? 0, bonnet: s.film?.bonnet ?? 0 };
  for (const w of WHEEL_IDS) { out[`wheel ${w}`] = d.wheels[w]; out[`rim ${w}`] = d.flats?.[w] ?? d.wheels[w]; out[`tyre heat ${w}`] = s.wheels[w].temperatureC - 25; }
  return out;
}
const work = (s: VehicleState, dollars: number) => { const wallet = createWallet(dollars); expect(requestRepair(s, wallet, false).paid).toBe(true); let said: string | null = null; while (!(said = repairTick(s, wallet))); return said; };

describe('a part repair', () => {
  it.each(VEHICLES.map(v => v.id))('mends half of everything on the %s for half the price, and all of it for the rest', id => {
    const s = battered(id), before = faults(s), price = damageCost(s); expect(Object.values(before).every(v => v > 0)).toBe(true);
    expect(work(s, Math.round(price / 2))).toMatch(/Out of money/);
    for (const [what, was] of Object.entries(before)) { const left = faults(s)[what]! / was; expect(left, what).toBeGreaterThan(.48); expect(left, what).toBeLessThan(.52); }
    // It saves and loads half mended, also with a tyre that is half flat.
    expect(validateVehicleState(JSON.parse(JSON.stringify(s)))).toBe(true); expect(Object.keys(s.damage.flats!)).toEqual(['frontLeft', 'rearRight']);
    expect(damageCost(s)).toBeLessThanOrEqual(Math.ceil(price / 2) + 1);
    expect(work(s, price)).toMatch(/Repair complete/); expect(Object.values(faults(s)).every(v => v === 0)).toBe(true); expect(s.collapse).toBeUndefined(); expect(s.damage.flats).toBeUndefined();
  });
  it('makes a flat tyre hold more the further it is mended', () => {
    const top = (keep: number) => { const s = createVehicleState('northstar-rs'); for (const w of WHEEL_IDS) puncture(s.damage, w); s.damage.loss = .4; if (keep < 1) work(s, Math.round(960 * (1 - keep))); for (let i = 0; i < 480; i++) stepVehicle(s, GAS); return s.speedMps; };
    expect(top(.5)).toBeGreaterThan(top(1) * 1.1); expect(top(.1)).toBeGreaterThan(top(.5));
  });
  it('gives the crushed body its length back as it goes', async () => {
    const flat = { positions: new Float32Array([-100, 0, -100, 100, 0, -100, -100, 0, 100, 100, 0, 100]), indices: new Uint32Array([0, 2, 1, 1, 2, 3]) }, s = battered(); s.position.y = .7; const world = await PhysicsWorld.create(flat, null, s);
    const half = () => world.body.collider(0).halfExtents()!.z, short = half(); work(s, Math.round(damageCost(s) / 2)); world.step(IDLE_INPUT); const middle = half(); restoreDamage(s); world.step(IDLE_INPUT); const whole = half(); world.dispose();
    expect(middle - short).toBeCloseTo(.225, 2); expect(whole - middle).toBeCloseTo(.225, 2);
  });
  it('is asked for by the autopilot as soon as coolant runs out', () => {
    const s = createVehicleState('atlas-v16'), pit = new PitPlanner(); (pit as unknown as { money: object }).money = { credits: 1e5, truckEach: 30, repairCost: 90 };
    s.damage.loss = .04; expect(pit.wantsRepair(s, false)).toBe(false); s.collapse = { front: .3, rear: 0, left: 0, right: 0, coolant: .9 }; expect(pit.wantsRepair(s, false)).toBe(true);
  });
});

describe('a car that still runs always moves', () => {
  it('drives away from the drive in the picture: 207 °C, no coolant, 85% and one dollar', () => {
    const s = createVehicleState('atlas-v16'); s.damage.loss = 353 / 2400; s.damage.cooling = .5; s.damage.powertrain = .1; s.collapse = { front: .5, rear: 0, left: 0, right: 0, coolant: 0 }; s.temperatureC = 207; expect(durabilityPercent(s)).toBe(85); expect(repairCost(s)).toBe(353);
    const go = structuredClone(s); for (let i = 0; i < 120 * 60; i++) { stepVehicle(go, GAS); expect(go.temperatureC).toBeLessThan(208); } expect(go.speedMps).toBeGreaterThan(10); expect(go.distanceM).toBeGreaterThan(400);
    // Standing still cools it: out of the overheated range within a minute, down to normal within three.
    const rest = structuredClone(s); for (let i = 0; i < 120 * 60; i++) stepVehicle(rest, IDLE_INPUT); expect(rest.temperatureC).toBeLessThan(125); for (let i = 0; i < 120 * 120; i++) stepVehicle(rest, IDLE_INPUT); expect(rest.temperatureC).toBeLessThan(110);
  });
  it('never heats itself without end, however long and however it is driven', () => {
    for (const front of [.19, .25, .5, .88]) for (const throttle of [.3, 1]) { const s = createVehicleState('atlas-v16'); s.damage.cooling = 1; s.collapse = { front, rear: 0, left: 0, right: 0, coolant: .24 }; let most = 0; for (let i = 0; i < 120 * 400; i++) { stepVehicle(s, { ...GAS, throttle }, { gradeRad: .06 }); most = Math.max(most, s.temperatureC); } expect(most, `${front} ${throttle}`).toBeLessThan(260); }
  });
  const slope = (g: number) => ({ positions: new Float32Array([-300, -100 * g, -100, 300, -100 * g, -100, -300, 700 * g, 700, 300, 700 * g, 700]), indices: new Uint32Array([0, 2, 1, 1, 2, 3]) });
  it.each(VEHICLES.map(v => v.id))('%s creeps on from a standstill uphill, whatever is broken, however hot and with nothing in the wallet', async id => {
    for (const grade of [0, .06]) for (const [what, wheels] of [['no wheel', []], ['front wheels', [0, 1]], ['rear wheels', [2, 3]], ['left wheels', [0, 2]], ['every wheel', [0, 1, 2, 3]]] as const) for (const crushed of [false, true]) for (const heat of [35, 207, 700]) {
      const s = createVehicleState(id, { x: 0, y: .75, z: 0 }), d = s.damage; d.structure = d.body = d.powertrain = .99; d.cooling = d.aero = d.suspension = d.brakes = 1; d.loss = .98; s.temperatureC = heat; for (const i of wheels) d.wheels[WHEEL_IDS[i]!] = 1; if (crushed) s.collapse = { front: .88, rear: 0, left: .2, right: .2, coolant: 0 };
      const world = await PhysicsWorld.create(slope(grade), null, s); for (let i = 0; i < 60; i++) world.step({ ...IDLE_INPUT, brake: 1 }); if (wheels.length) expect(wheels.some(i => wheelOff(s, WHEEL_IDS[i]!)), what).toBe(true);
      const from = s.position.z; for (let i = 0; i < 120 * 8; i++) world.step({ ...GAS, steer: Math.max(-1, Math.min(1, -s.position.x * .05 - s.heading * 2)) }, { gradeRad: Math.atan(grade) }); const went = s.position.z - from; world.dispose();
      expect(s.destroyed).toBe(false); expect(went, `${what} off, ${crushed ? 'crushed, ' : ''}${heat} °C, grade ${grade}`).toBeGreaterThan(2);
    }
  }, 60_000);
});

describe('the airbag', () => {
  const engine = new NullEngine(), scene = new Scene(engine); afterAll(() => { scene.dispose(); engine.dispose(); vi.unstubAllGlobals(); });
  beforeAll(() => { const context = new Proxy({}, { get: () => () => undefined, set: () => true }); vi.stubGlobal('OffscreenCanvas', class { constructor(readonly width: number, readonly height: number) {} getContext() { return context; } }); });
  const bag = () => scene.meshes.find(mesh => mesh.name === 'driver-cushion'), hanging = () => !!bag()?.isEnabled();
  it('hangs from the wheel until the car is whole again, and is matt cloth', () => {
    const fresh = createVehicleState('atlas-v16'), visual = createPlayerVisual(scene, VEHICLES.find(v => v.id === 'atlas-v16')!), hands = () => scene.transformNodes.filter(node => node.name === 'grip').map(node => node.absolutePosition.y);
    const show = (s: VehicleState) => { visual.update(s); for (const node of scene.transformNodes) node.computeWorldMatrix(true); return hanging(); };
    expect(show(fresh)).toBe(false); const held = hands();
    const paid = battered(); expect(show(paid)).toBe(true); const cloth = bag()!.material as PBRMaterial; expect(cloth.metallic).toBe(0); expect(cloth.roughness).toBe(1); expect(cloth.metallicF0Factor).toBe(0);
    // White by day, and dim with the rest of the cabin at night.
    const eye = { x: 0, y: 0, z: 0 }; visual.illuminate!(1, [], eye, 0); const day = cloth.albedoColor.g; visual.illuminate!(0, [], eye, 0); expect(cloth.albedoColor.g).toBeLessThan(day * .4); visual.illuminate!(1, [], eye, 0); expect(cloth.albedoColor.g).toBeCloseTo(day, 6);
    work(paid, Math.round(damageCost(paid) / 2)); expect(show(paid)).toBe(true); work(paid, 3000); expect(show(paid)).toBe(false); hands().forEach((y, i) => expect(y).toBeCloseTo(held[i]!, 2));
    const station = battered(); expect(show(station)).toBe(true); expect(repairVehicle(station, true)).toBe(true); expect(show(station)).toBe(false);
    // A save keeps it as it was; a restart from a checkpoint or a jump on the map brings a car without one.
    const saved = JSON.parse(JSON.stringify(battered())) as VehicleState; expect(validateVehicleState(saved)).toBe(true); expect(show(saved)).toBe(true);
    const at = { sample: () => ({ x: 0, y: 0, z: 0, heading: 0, grade: 0, width: 9.2 }), length: 1e5, twoWayAt: () => false } as unknown as Parameters<typeof carAt>[1]; const restarted = carAt(saved, at, 500); expect(restarted.collapse).toBeUndefined(); expect(show(restarted)).toBe(false);
    // A replay shows it while it hung there and not after the repair.
    const record = (s: VehicleState) => replayVehicleState({ id: 'player', carId: s.definitionId, x: 0, y: 0, z: 0, heading: 0, speedMps: 0, steer: 0, wheelAngle: 0, damage: 0, presentation: captureVehiclePresentation(s) } as unknown as ReplayVehicle);
    expect(show(record(battered()))).toBe(true); expect(show(record(paid))).toBe(false); visual.dispose();
  });
});
