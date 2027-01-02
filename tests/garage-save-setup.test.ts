// @vitest-environment happy-dom
/* eslint-disable @typescript-eslint/no-explicit-any -- drives private parts of the game */
/**
 * G27.06: the paint and tuning the player leaves a car with in the garage belong to the car, so a drive that is
 * continued from a save, or started afterwards, is driven and shown with them. A save with no garage setup of its
 * own (every save made before the garage kept one) keeps exactly the paint and tuning it was saved with.
 */
import { expect, it, vi } from 'vitest';
import { drive, placeAt, realGame, rendererStub } from './support/real-game';

const mocks = vi.hoisted(() => ({ create: vi.fn() }));
vi.mock('../src/render/renderer', () => ({ GameRenderer: { create: mocks.create } }));
vi.mock('../src/audio/engine', () => ({ GameAudio: class { nodeCount = 0; unlock = async () => undefined; pause = async () => undefined; update() {} playUI() {} playImpact() { return false; } diagnostics() { return {}; } updateSettings() {} async dispose() {} } }));

async function menuGame() {
  mocks.create.mockImplementation(async (_canvas: unknown, route: unknown) => rendererStub(route));
  vi.spyOn(globalThis.crypto, 'getRandomValues').mockImplementation((into: any) => into.fill(20261231));
  localStorage.clear();
  return realGame();
}
/** The garage's own controls, as the page has them. */
function garageControl<T extends HTMLElement>(selector: string): T { const found = document.querySelector<T>(selector); if (!found) throw new Error(`No garage control ${selector}`); return found; }

it('keeps the garage paint and tuning through Continue and the drive after it', async () => {
  const made = await menuGame(), game = made.game;
  await placeAt(game, 1_000, { speed: 18 }); await drive(game, 60);
  await game.action('pause'); await game.action('save');
  expect(game.saved).not.toBeNull();
  expect(game.saved.vehicle.cosmetics.paint).not.toBe('#ff0000');
  await game.action('home'); expect(game.mode).toBe('menu');
  await game.action('garage');
  const paint = garageControl<HTMLInputElement>('[data-cosmetic="paint"]'), finalDrive = garageControl<HTMLInputElement>('[data-tune="finalDrive"]');
  paint.value = '#ff0000'; await game.change({ target: paint });
  finalDrive.value = '1.1'; await game.change({ target: finalDrive });
  const wanted = { paint: '#ff0000', finalDrive: 1.1 };
  expect({ paint: game.vehicle.cosmetics.paint, finalDrive: game.vehicle.tuning.finalDrive }).toEqual(wanted);
  await game.action('close');
  // The continued drive is shown and driven with the setup the player just chose, not the one in the save.
  await game.action('continue'); expect(game.mode, game.pauseReason).toBe('driving');
  expect({ paint: game.vehicle.cosmetics.paint, finalDrive: game.vehicle.tuning.finalDrive }).toEqual(wanted);
  // And the garage it comes back to agrees with it, as does a new drive begun from there.
  await game.action('pause'); await game.action('home'); await game.action('garage');
  expect(game.vehicle.cosmetics.paint).toBe('#ff0000'); await game.action('close');
  await game.action('new');
  const mode = garageControl<HTMLSelectElement>('#start-mode'); mode.value = 'campaign'; mode.dispatchEvent(new Event('change', { bubbles: true }));
  await game.action('begin'); await drive(game, 60);
  expect({ paint: game.vehicle.cosmetics.paint, finalDrive: game.vehicle.tuning.finalDrive }).toEqual(wanted);
  expect(made.errors).toEqual([]);
}, 120_000);

it('keeps a save that predates the garage exactly as it was saved', async () => {
  const made = await menuGame(), game = made.game;
  // No car has a stored setup in this browser: what the save holds is all there is.
  expect(localStorage.getItem('transcanada-race-garage-v1')).toBeNull();
  await placeAt(game, 1_000, { speed: 18 }); await drive(game, 60);
  game.vehicle.cosmetics.paint = '#123456'; game.vehicle.tuning.finalDrive = 1.1;
  await game.action('pause'); await game.action('save');
  expect(game.saved).not.toBeNull();
  await game.action('home'); expect(game.mode).toBe('menu');
  await game.action('continue'); expect(game.mode, game.pauseReason).toBe('driving');
  expect({ paint: game.vehicle.cosmetics.paint, finalDrive: game.vehicle.tuning.finalDrive }).toEqual({ paint: '#123456', finalDrive: 1.1 });
  expect(made.errors).toEqual([]);
}, 120_000);
