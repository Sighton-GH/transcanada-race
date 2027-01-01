// @vitest-environment happy-dom
/* eslint-disable @typescript-eslint/no-explicit-any -- drives private parts of the game */
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { expect, it, vi } from 'vitest';
import { realGame, rendererStub } from './support/real-game';

const mocks = vi.hoisted(() => ({ create: vi.fn() }));
vi.mock('../src/render/renderer', () => ({ GameRenderer: { create: mocks.create } }));
vi.mock('../src/audio/engine', () => ({ GameAudio: class { nodeCount = 0; unlock = async () => undefined; pause = async () => undefined; setPlaybackHold() {} update() {} playUI() {} playImpact() { return false; } diagnostics() { return {}; } updateSettings() {} async dispose() {} } }));

it('opens the pause menu, and drives on from it, when the graphics card answers too late for a save that was just opened', async () => {
  mocks.create.mockImplementation(async (_canvas: unknown, route: unknown) => rendererStub(route));
  localStorage.clear(); const game = (await realGame()).game as any;
  const text = gunzipSync(readFileSync('tests/fixtures/old-saves/f7cb7c7-canyon.json.gz')).toString();
  if (game.mode !== 'menu') { if (game.mode === 'driving') await game.action('pause'); await game.action('home'); }
  document.querySelector<HTMLElement>('[data-action="saves"]')!.click();
  game.renderer.warmup = vi.fn().mockRejectedValueOnce(new Error('WebGL rendering completion timed out.')).mockResolvedValue(undefined);
  const input = document.querySelector<HTMLInputElement>('#import-save')!; Object.defineProperty(input, 'files', { value: [new File([text], 'save.json')] });
  await game.change({ target: input });
  // It used to stay on the road with its clock standing still, and only a toast that went by.
  expect(game.mode).toBe('paused'); expect(game.ui.modal).toBe('pause'); expect(game.pauseReason).toMatch(/Your drive is safe/);
  await game.action('resume'); expect(game.mode).toBe('driving'); expect(game.campaign.paused).toBe(false); expect(game.clock.paused).toBe(false);
  await game.dispose();
}, 60_000);
