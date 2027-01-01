// @vitest-environment happy-dom
/* eslint-disable @typescript-eslint/no-explicit-any -- drives private parts of the game */
// The message a player reads when a key is already taken names the action in the words the controls dialog uses.
import { beforeEach, expect, it, vi } from 'vitest';
import { realGame, rendererStub } from './support/real-game';

const mocks = vi.hoisted(() => ({ create: vi.fn() }));
vi.mock('../src/render/renderer', () => ({ GameRenderer: { create: mocks.create } }));
vi.mock('../src/audio/engine', () => ({ GameAudio: class { nodeCount = 0; unlock = async () => undefined; pause = async () => undefined; update() {} playUI() {} playImpact() { return false; } diagnostics() { return {}; } updateSettings() {} async dispose() {} } }));
let made: Awaited<ReturnType<typeof realGame>>, game: any;
beforeEach(async () => {
  mocks.create.mockImplementation(async (_canvas: unknown, route: unknown) => rendererStub(route));
  vi.spyOn(globalThis.crypto, 'getRandomValues').mockImplementation((into: any) => into.fill(20261226));
  localStorage.clear(); made = await realGame(); game = made.game;
}, 60_000);
const idle = () => vi.waitFor(() => { expect(game.ready).toBe(true); expect(game.transitionBusy || !!game.resuming).toBe(false); }, { timeout: 20_000, interval: 5 });

it('names the action that already holds the key, in the words the controls dialog shows', async () => {
  await idle();
  await game.action('controls');
  // Throttle holds KeyW. Ask to give it to steering left, then press KeyW.
  document.querySelector<HTMLElement>('[data-action="remap"][data-value="left"]')!.click();
  await vi.waitFor(() => expect(game.remapping).toBe('left'));
  for (const target of [window, document]) target.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW', bubbles: true, cancelable: true }));
  await vi.waitFor(() => expect(made.toasts.length).toBeGreaterThan(0));
  const message = made.toasts.at(-1)!;
  expect(message).toBe('That key is assigned to Accelerate. Choose another.');
  expect(message).not.toMatch(/throttle|brakeOnly|targetUp/);
  expect(game.settings.bindings.left).toBe('KeyA');
  expect(made.errors).toEqual([]);
}, 60_000);
