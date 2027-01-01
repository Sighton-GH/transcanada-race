// @vitest-environment happy-dom
/* eslint-disable @typescript-eslint/no-explicit-any -- drives private parts of the game */
/**
 * G12: "Keep this drive" is the player's answer to another tab's save. It keeps the drive that is on the screen, and
 * where the car cannot be saved at all it writes nothing and says so, rather than keeping an older checkpoint and
 * calling it the drive.
 */
import { expect, it, vi } from 'vitest';
import { drive, driver, placeAt, realGame, rendererStub } from './support/real-game';

const mocks = vi.hoisted(() => ({ create: vi.fn() }));
vi.mock('../src/render/renderer', () => ({ GameRenderer: { create: mocks.create } }));
vi.mock('../src/audio/engine', () => ({ GameAudio: class { nodeCount = 0; unlock = async () => undefined; pause = async () => undefined; update() {} playUI() {} playImpact() { return false; } diagnostics() { return {}; } updateSettings() {} async dispose() {} } }));

it('writes nothing, and says so, when the car cannot be kept where it stands', async () => {
  mocks.create.mockImplementation(async (_canvas: unknown, route: unknown) => rendererStub(route));
  vi.spyOn(globalThis.crypto, 'getRandomValues').mockImplementation((into: any) => into.fill(20261231));
  localStorage.clear();
  const made = await realGame(), game = made.game;
  await placeAt(game, 5_000, { speed: 18 }); await drive(game, 60);
  game.checkpoint = game.snapshot();
  await game.action('pause'); await game.action('save');
  const kept = made.store.current;
  await game.action('resume'); expect(game.mode).toBe('driving');
  const lane = game.route.project(game.vehicle.position.x, game.vehicle.position.z, game.campaign.progressM, 100).lateral;
  driver(game, 18, () => lane, undefined, true); await drive(game, 120 * 12);
  const live = game.campaign.progressM;
  await game.action('pause');
  // Off the pavement, as on a shoulder in a bend: the game will not save the car here.
  game.vehicle.position.x += 60; game.vehicle.position.y += 4;
  expect(game.canSave()).toBe(false);
  game.otherSave = true; game.showPause();
  await game.action('save-here');
  // Nothing written: the other tab's drive is untouched and this drive is not quietly replaced by an older checkpoint.
  expect(made.store.current).toBe(kept);
  expect(made.toasts.at(-1)).toMatch(/cannot be saved where it stands/);
  expect(game.otherSave).toBe(true);
  expect(game.mode).toBe('paused');
  // Back on the road it keeps the drive as it stands, and only then.
  game.vehicle.position.x -= 60; game.vehicle.position.y -= 4;
  expect(game.canSave()).toBe(true);
  await game.action('save-here');
  expect(made.store.current).not.toBe(kept);
  // The drive as it stands, not an older checkpoint.
  const saved = await made.store.load({}); expect(saved).not.toBeNull();
  expect(Math.abs(saved!.snapshot.campaign.progressM - live)).toBeLessThan(1);
  expect(made.toasts.at(-1)).toMatch(/This drive is saved/);
  expect(game.otherSave).toBe(false);
  expect(made.errors).toEqual([]);
}, 120_000);
