// @vitest-environment happy-dom
/* eslint-disable @typescript-eslint/no-explicit-any -- drives private parts of the game */
/**
 * G12.01/G12.05: a drive the game can save is a drive it saves. Everything a save carries goes through
 * validateSnapshot first, so any bound in there that the running game can cross turns into a refused save in the
 * middle of a drive - the worst place for it, because the player is four hours into a run. A pursuit on a two-way road
 * is the busiest state the game reaches: police units with chase records and posts, wanted level, roadworks closures,
 * traffic, rivals and the driver all live at once, on the half of the road where oncoming cars run.
 */
import { expect, it, vi } from 'vitest';
import { drive, driver, placeAt, realGame, rendererStub } from './support/real-game';
import { decodeSave, encodeSave } from '../src/storage/save';

const mocks = vi.hoisted(() => ({ create: vi.fn() }));
vi.mock('../src/render/renderer', () => ({ GameRenderer: { create: mocks.create } }));
vi.mock('../src/audio/engine', () => ({ GameAudio: class { nodeCount = 0; unlock = async () => undefined; pause = async () => undefined; update() {} playUI() {} playImpact() { return false; } diagnostics() { return {}; } updateSettings() {} async dispose() {} } }));

it('saves the drive at every second of a pursuit on a two-way road', async () => {
  mocks.create.mockImplementation(async (_canvas: unknown, route: unknown) => rendererStub(route));
  // The drive's own numbers, which the game draws at random: the same traffic and police every time.
  vi.spyOn(globalThis.crypto, 'getRandomValues').mockImplementation((into: any) => into.fill(20270101));
  localStorage.clear();
  const made = await realGame(), game = made.game;
  const at = 250_000;
  expect(game.route.twoWayAt(at), 'km 250 is a two-way section').toBe(true);
  await placeAt(game, at, { speed: 22, rivalGapM: 9_000 });
  // A wanted driver with the pursuit under way, as a few offences leave it.
  game.campaign.pursuit.difficulty = 'relentless'; game.campaign.pursuit.heat = 90; game.campaign.pursuit.stage = 'active';
  game.campaign.pursuit.wanted.offences = game.campaign.pursuit.wanted.total = 4; game.campaign.pursuit.wanted.serial = 4;
  game.campaign.pursuit.requestedGroundUnits = 6;
  const lane = game.route.project(game.vehicle.position.x, game.vehicle.position.z, game.campaign.progressM, 100).lateral;
  driver(game, 30, () => lane, undefined, true);
  const refused: string[] = []; let police = 0;
  for (let second = 0; second < 20; second++) {
    await drive(game, 120);
    if (game.mode !== 'driving') break;
    police = Math.max(police, game.campaign.worldActors?.ground.filter((actor: any) => actor.kind === 'police').length ?? 0);
    // The save the game would write now: validated, encoded and read back as the store and Import save do it.
    try { await decodeSave(await encodeSave(game.snapshot())); } catch (error) { refused.push(`${second}s: ${String(error)}`); }
  }
  // The pursuit really was on: police units on the road, and the drive still running.
  expect(police).toBeGreaterThan(0);
  expect(game.mode, game.pauseReason).toBe('driving');
  expect(refused).toEqual([]);
  expect(made.errors).toEqual([]);
}, 90_000);
