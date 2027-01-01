// @vitest-environment happy-dom
/* eslint-disable @typescript-eslint/no-explicit-any -- drives private parts of the game */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { getVehicleDefinition, requestService, SUPPORT_TRUCK } from '../src/vehicles';
import { crossSection } from '../src/world/carriageway';
import { drive, driver, placeAt, realGame, rendererStub } from './support/real-game';

/** G06/G28: the refuelling truck is solid to the player's car in the whole game, and never the one that does the hitting. */
const mocks = vi.hoisted(() => ({ create: vi.fn() }));
vi.mock('../src/render/renderer', () => ({ GameRenderer: { create: mocks.create } }));
vi.mock('../src/audio/engine', () => ({ GameAudio: class { nodeCount = 0; unlock = async () => undefined; pause = async () => undefined; setPlaybackHold() {} update() {} playUI() {} playImpact() { return false; } diagnostics() { return {}; } updateSettings() {} dispose = async () => undefined; } }));
let made: Awaited<ReturnType<typeof realGame>>, game: any, initial: any;
beforeEach(async () => {
  mocks.create.mockImplementation(async (_canvas: unknown, route: unknown) => rendererStub(route)); vi.spyOn(console, 'warn').mockImplementation(() => undefined); if (game) return;
  localStorage.clear(); made = await realGame(); game = made.game; game.ui.startOptions(game.vehicle);
  for (const [id, value] of [['#start-mode', 'free-drive'], ['#start-rivals', 'off'], ['#start-difficulty', 'off']] as const) { const select = document.querySelector<HTMLSelectElement>(id)!; select.value = value; select.dispatchEvent(new Event('change', { bubbles: true })); }
  await game.action('begin'); game.settings.cornerAssist = false; initial = game.snapshot(); initial.campaign.traffic.density = 0; Object.assign(initial.campaign.weather, { kind: 'clear', target: 'clear', intensity: 0, wetness: 0, nextChangeS: 1e9 });
}, 240_000);
afterEach(() => { expect(made.errors).toEqual([]); vi.restoreAllMocks(); });

const AT = 100_000, truck = () => game.vehicle.service.truck, along = () => { const v = game.vehicle, t = truck(), dx = v.position.x - t.x, dz = v.position.z - t.z; return { ahead: dx * Math.sin(t.heading) + dz * Math.cos(t.heading), beside: Math.abs(dx * Math.cos(t.heading) - dz * Math.sin(t.heading)) }; };
const touching = () => (SUPPORT_TRUCK.widthM + getVehicleDefinition(game.vehicle.definitionId).widthM) / 2;
/** On the outer lane with the truck pumping beside the car, on its left. */
async function fuelling(speed: () => number, offset: (own: number) => number) {
  const snap = vi.spyOn(game, 'snapshot').mockImplementationOnce(() => structuredClone(initial)), own = crossSection(game.route.sample(AT).width).laneCentresM[0]!; await placeAt(game, AT, { speed: 22, lane: own }); snap.mockRestore();
  game.campaign.wallet.credits = 1e5; game.vehicle.fuelL = 12; driver(game, 22, () => offset(own)); const sample = game.input.sample;
  game.input.sample = () => { const input = sample(), want = speed(); return want >= 22 ? input : { ...input, throttle: 0, brake: game.vehicle.speedMps > want ? 1 : 0 }; };
  expect(requestService(game.vehicle, 'mobile')).toBe(true); await drive(game, 120 * 60, () => game.vehicle.service.phase === 'transferring'); expect(game.vehicle.service.phase).toBe('transferring'); expect(game.physics.truck.present).toBe(true);
}
it('fills the car to the end without touching it, and leaves nothing behind', async () => {
  const hits = game.physics.impactCount; await fuelling(() => 22, own => own); await drive(game, 120 * 90, () => !truck());
  expect(game.vehicle.service.phase).toBe('complete'); expect(truck()).toBeUndefined(); expect(game.physics.truck.present).toBe(false); expect(game.physics.impactCount).toBe(hits); expect(game.vehicle.damage.body).toBe(0);
}, 90_000);
it('a car that swerves into the truck meets it and does not drive through', async () => {
  let swerve = false; await fuelling(() => 22, own => swerve ? own - 12 : own); swerve = true; let nearest = Infinity;
  await drive(game, 120 * 4, () => { if (!truck()) return true; const { ahead, beside } = along(); if (Math.abs(ahead) < SUPPORT_TRUCK.lengthM / 2) nearest = Math.min(nearest, beside); });
  expect(nearest).toBeGreaterThan(touching() - .3); expect(game.vehicle.destroyed).toBe(false); expect(game.vehicle.speedMps).toBeGreaterThan(5);
}, 60_000);
it('a car that cuts in front of the truck and brakes hard is not run down', async () => {
  await fuelling(() => 22, own => own); const { truck: solid } = game.physics, body = getVehicleDefinition(game.vehicle.definitionId);
  // Straight in front of it, slower than it.
  const t = truck(); Object.assign(game.vehicle.position, { x: t.x + Math.sin(t.heading) * 14, z: t.z + Math.cos(t.heading) * 14 }); game.vehicle.speedMps = 8; solid.update(game.vehicle); expect(solid.present).toBe(false);
  // Beside it again there is something to hit, but not while the car stands in its place.
  Object.assign(game.vehicle.position, { x: t.x, z: t.z }); solid.update(game.vehicle); expect(solid.present).toBe(false);
  const clear = (SUPPORT_TRUCK.widthM + body.widthM) / 2 + .5; Object.assign(game.vehicle.position, { x: t.x + Math.cos(t.heading) * clear, z: t.z - Math.sin(t.heading) * clear }); solid.update(game.vehicle); expect(solid.present).toBe(true);
}, 60_000);
