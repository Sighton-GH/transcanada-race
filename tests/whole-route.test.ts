// @vitest-environment happy-dom
/* eslint-disable @typescript-eslint/no-explicit-any -- drives private parts of the game */
import { writeFileSync } from 'node:fs';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { drive, placeAt, realGame, rendererStub } from './support/real-game';

/**
 * G01/G02/G28: the route is driven end to end by itself: Freeplay with autodrive, live traffic, roadworks and crash scenes, in the
 * whole game on streamed road. A place where the drive stops, where it leaves the road or where the car is lost fails.
 *
 * Every run tries a few kilometres, and the places where a longer drive once ended: off the road at km 208.5, 563.3 and 820.4, and
 * for good behind a boat trailer that would not go round the cones at km 589.0. The weekly check on GitHub (.github/workflows/weekly.yml) does the whole route in parts, with
 * another number for traffic and scenes each week:
 *   TCR_WHOLE_ROUTE=100000:220000 TCR_SEED=7 npx vitest run tests/whole-route.test.ts
 * TCR_WHOLE_ROUTE_OUT names a file for the figures.
 */
const SPAN = process.env.TCR_WHOLE_ROUTE?.split(':').map(Number) as [number, number] | undefined, LONG_S = SPAN ? 10_800_000 : 180_000;
const DRIVES: ReadonlyArray<readonly [number, number, number]> = SPAN ? [[...SPAN, Number(process.env.TCR_SEED ?? 20261227) >>> 0]] : [
  [398000, 402000, 20261227], [206500, 209500, 1], [562000, 565000, 1], [585000, 590000, 2], [819500, 821500, 1]];
/** Seconds of driving in which a drive that goes on has to get this far. */
const STILL_S = 90, STILL_M = 60;
const mocks = vi.hoisted(() => ({ create: vi.fn() }));
vi.mock('../src/render/renderer', () => ({ GameRenderer: { create: mocks.create } }));
vi.mock('../src/audio/engine', () => ({ GameAudio: class { nodeCount = 0; unlock = async () => undefined; pause = async () => undefined; setPlaybackHold() {} update() {} playUI() {} playImpact() { return false; } diagnostics() { return {}; } updateSettings() {} dispose = async () => undefined; } }));
let made: Awaited<ReturnType<typeof realGame>>, game: any;
beforeEach(async () => {
  mocks.create.mockImplementation(async (_canvas: unknown, route: unknown) => rendererStub(route)); vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  localStorage.clear(); made = await realGame(); game = made.game;
}, 240_000);
afterEach(() => vi.restoreAllMocks());

it.each(DRIVES)('drives itself from %i m to %i m, traffic and scenes of %i', async (FROM, TO, seed) => {
  const random = vi.spyOn(crypto, 'getRandomValues').mockImplementation((a: any) => { a.fill(seed); return a; });
  game.ui.startOptions(game.vehicle);
  for (const [id, value] of [['#start-mode', 'free-drive'], ['#start-rivals', 'off'], ['#start-difficulty', 'off']] as const) { const select = document.querySelector<HTMLSelectElement>(id)!; select.value = value; select.dispatchEvent(new Event('change', { bubbles: true })); }
  await game.action('begin'); random.mockRestore(); expect(game.mode).toBe('driving'); game.renderer.viewDistanceM = 3000;
  const end = Math.min(TO, game.route.length - 400), from = Math.max(FROM, 200);
  await placeAt(game, from, { speed: 25, lane: game.route.twoWayAt(from) ? 1.8 : 2, scenes: true }); await game.setAutopilot(true); expect(game.autopilotOn).toBe(true);
  const recover = vi.spyOn(game, 'recoverToRoad'), trouble: string[] = [], at = () => `km ${(game.campaign.progressM / 1000).toFixed(3)}`, began = game.campaign.elapsedS;
  let mark = game.campaign.progressM, since = game.campaign.elapsedS, resets = 0, hits = game.physics.impactCount;
  while (game.campaign.progressM < end && trouble.length < 8) {
    await drive(game, 120 * 60, () => {
      const c = game.campaign, now = game.physics.impactCount;
      if (now !== hits) { hits = now; const hit = game.physics.lastImpact; if (hit && hit.deltaVMps > 4) trouble.push(`${at()}: hit ${hit.otherActorId ?? (hit.tree ? 'a tree' : 'something')} at ${Math.round(hit.deltaVMps * 3.6)} km/h`); }
      if (recover.mock.calls.length !== resets) { resets = recover.mock.calls.length; trouble.push(`${at()}: put back on the road`); }
      if (c.progressM > mark + STILL_M) { mark = c.progressM; since = c.elapsedS; } else if (c.elapsedS - since > STILL_S) { trouble.push(`${at()}: no way on for ${STILL_S} s`); return true; }
      return c.progressM >= end;
    });
    if (game.mode !== 'driving') { trouble.push(`${at()}: ${game.mode}, ${game.pauseReason ?? ''}`); break; }
    if (trouble.at(-1)?.includes('no way on')) break;
  }
  const seconds = game.campaign.elapsedS - began, row = { from: FROM, to: TO, seed, reachedM: Math.round(game.campaign.progressM), seconds: Math.round(seconds), meanKmh: Math.round((game.campaign.progressM - from) / seconds * 3.6), trouble };
  if (process.env.TCR_WHOLE_ROUTE_OUT) writeFileSync(process.env.TCR_WHOLE_ROUTE_OUT, JSON.stringify(row, null, 1) + '\n');
  expect(made.errors).toEqual([]); expect(trouble).toEqual([]); expect(game.campaign.progressM).toBeGreaterThanOrEqual(end - 1);
}, LONG_S);
