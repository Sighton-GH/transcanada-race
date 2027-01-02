// @vitest-environment happy-dom
/* eslint-disable @typescript-eslint/no-explicit-any -- drives private parts of the game */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createWorldActors } from '../src/ai/world-actors';
import { placeAt, realGame, rendererStub } from './support/real-game';

const mocks = vi.hoisted(() => ({ create: vi.fn() }));
vi.mock('../src/render/renderer', () => ({ GameRenderer: { create: mocks.create } }));
vi.mock('../src/audio/engine', () => ({ GameAudio: class { nodeCount = 0; unlock = async () => undefined; pause = async () => undefined; update() {} playUI() {} playImpact() { return false; } diagnostics() { return {}; } updateSettings() {} dispose = async () => undefined; } }));
let made: Awaited<ReturnType<typeof realGame>>, game: any;
beforeEach(async () => {
  mocks.create.mockImplementation(async (_canvas: unknown, route: unknown) => rendererStub(route));
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  if (!game) { localStorage.clear(); made = await realGame(); game = made.game; }
}, 240_000);
afterEach(() => { expect(made.errors).toEqual([]); vi.restoreAllMocks(); });

it('a withdrawing unit crosses back while only a car on the other carriageway is passing', async () => {
  if (game.mode !== 'menu') await game.returnHome(); game.ui.startOptions(game.vehicle);
  const pick = (id: string, value: string) => { const s = document.querySelector<HTMLSelectElement>(id)!; s.value = value; s.dispatchEvent(new Event('change', { bubbles: true })); };
  pick('#start-mode', 'free-drive'); pick('#start-rivals', 'off');
  await game.action('begin');
  let m = 20_000; while (m < 600_000 && !game.route.hasOppositeCarriageway(m)) m += 500;
  expect(m).toBeLessThan(600_000);
  const placed = await placeAt(game, m, { speed: 0 });
  const state = createWorldActors(11, placed.campaign.elapsedS); placed.campaign.worldActors = state;
  const metadata = game.routeMetadata;
  const lane = metadata.trafficLanes.find((l: any) => l.direction === 1 && l.carriageway !== 'opposite');
  const unit = game.worldActors.createGround(state, 'police-sedan', 'police-9', lane, m + 60, metadata, 0);
  expect(unit).toBeTruthy();
  unit.status = 'withdrawing'; unit.vehicle.speedMps = 5;
  const step = (obstacles: any[]) => {
    unit.laneOffsetM = unit.laneOffsetM0; // same start each time
    (game.worldActors.coordinator as any).preparedObstacles = obstacles;
    game.worldActors.patrol(unit, undefined, obstacles, metadata);
    return unit.laneOffsetM - unit.laneOffsetM0;
  };
  unit.laneOffsetM0 = unit.laneOffsetM + 2;
  const clear = step([]);
  const other = { id: 'oncoming', progressM: m + 60 - 90, laneOffsetM: -6, direction: -1 as const, speedMps: 30, lengthM: 4.6, widthM: 1.82 };
  const oncoming = step([other]);
  const same = step([{ ...other, id: 'behind-us', direction: 1 as const, laneOffsetM: 2 }]);
  // Nothing near: it eases back towards its lane.
  expect(Math.abs(clear)).toBeGreaterThan(.001);
  // A faster car behind on our own carriageway holds it in its lane (the fix of 601dbe4).
  expect(same).toBe(0);
  // A car on the other carriageway has already passed and can never arrive: it must not hold the unit.
  expect(oncoming).not.toBe(0);
  await game.dispose();
}, 240_000);
