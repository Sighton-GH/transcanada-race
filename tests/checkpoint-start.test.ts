// @vitest-environment happy-dom
/* eslint-disable @typescript-eslint/no-explicit-any -- drives private parts of the game */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createWorldActors } from '../src/ai/world-actors';
import { drive, driver, placeAt, realGame, rendererStub } from './support/real-game';

// Freeplay's map through the real game class: streamed road, Rapier, traffic and saves (tests/support/real-game.ts).
const mocks = vi.hoisted(() => ({ create: vi.fn() }));
vi.mock('../src/render/renderer', () => ({ GameRenderer: { create: mocks.create } }));
vi.mock('../src/audio/engine', () => ({ GameAudio: class { nodeCount = 0; unlock = async () => undefined; pause = async () => undefined; setPlaybackHold() {} update() {} playUI() {} playImpact() { return false; } diagnostics() { return {}; } updateSettings() {} dispose = async () => undefined; } }));
let made: Awaited<ReturnType<typeof realGame>>, game: any;
beforeEach(async () => {
  mocks.create.mockImplementation(async (_canvas: unknown, route: unknown) => rendererStub(route));
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  if (!game) { localStorage.clear(); made = await realGame(); game = made.game; }
}, 240_000);
afterEach(() => { expect(made.errors).toEqual([]); vi.restoreAllMocks(); });
async function begin(mode: string, rivals = 'off') {
  if (game.mode !== 'menu') await game.returnHome(); game.ui.startOptions(game.vehicle);
  const pick = (id: string, value: string) => { const select = document.querySelector<HTMLSelectElement>(id)!; select.value = value; select.dispatchEvent(new Event('change', { bubbles: true })); };
  pick('#start-mode', mode); if (mode === 'free-drive') pick('#start-rivals', rivals);
  await game.action('begin'); game.settings.cornerAssist = false; expect(game.mode).toBe('driving');
}
it('restarts moving checkpoints at rest on either grade and releases on gas', async () => {
  await begin('free-drive');
  for (const sign of [-1, 1]) for (const speed of [100, 400]) {
    let m = 10000;
    while (m < 600000 && sign * game.route.sample(m).grade < .035) m += 1000;
    expect(m).toBeLessThan(600000);
    const s = await placeAt(game, m, { speed: speed / 3.6 });
    // Restore an older moving checkpoint, including a patrol approaching
    // in our direction. It must survive the restart without hitting us.
    const state = s.campaign.worldActors = createWorldActors(77, s.campaign.elapsedS);
    s.campaign.police = true;
    const metadata = game.routeMetadata;
    const lane = metadata.trafficLanes.find((l: any) => l.direction === 1);
    const patrol = game.worldActors.createGround(state, 'police-sedan', 'police-1', lane, m - 22, metadata, 28);
    expect(patrol).toBeTruthy();
    state.serial = 1;
    s.vehicle.cruiseActive = s.vehicle.nitroActive = true;
    game.checkpoint = s; game.pause(); await game.action('restart');
    expect(game.vehicle).toMatchObject({ speedMps: 0, yawRate: 0, cruiseActive: false, nitroActive: false });
    expect(game.campaign.worldActors.ground.some((a: any) => a.id === patrol.id)).toBe(true);
    expect(game.campaign.progressM).toBeLessThan(patrol.progressM - 14);
    const start = game.campaign.progressM, impacts = game.physics.impactCount;
    expect(await drive(game, 1200)).toBe(1200);
    expect(game.physics.impactCount).toBe(impacts);
    expect(Math.abs(game.campaign.progressM - start)).toBeLessThan(.1);
    expect(Math.abs(game.vehicle.speedMps)).toBeLessThan(.01);
  }
  driver(game, 20, () => 1.8); await drive(game, 600);
  expect(game.vehicle.speedMps).toBeGreaterThan(1);
  await game.dispose();
}, 240_000);
