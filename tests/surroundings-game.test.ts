// @vitest-environment happy-dom
/* eslint-disable @typescript-eslint/no-explicit-any -- drives private parts of the game */
import { beforeEach, expect, it, vi } from 'vitest';
import { importReplay, sampleReplay } from '../src/race/replay';
import { roadScenes } from '../src/world/road-scenes';
import { strikeWall, wallHistory } from '../src/world/roadside-damage';
import { drive, driver, placeAt, realGame, rendererStub } from './support/real-game';

// What a crash broke stays broken in a save and in a replay (G06, G17), in the real game class; nothing here is drawn or heard.
const mocks = vi.hoisted(() => ({ create: vi.fn() }));
vi.mock('../src/render/renderer', () => ({ GameRenderer: { create: mocks.create } }));
vi.mock('../src/audio/engine', () => ({ GameAudio: class { nodeCount = 0; unlock = async () => undefined; pause = async () => undefined; setPlaybackHold() {} update() {} playUI() {} playImpact() { return false; } diagnostics() { return {}; } updateSettings() {} async dispose() {} } }));
beforeEach(() => { mocks.create.mockImplementation(async (_canvas: unknown, route: unknown) => rendererStub(route)); vi.spyOn(console, 'warn').mockImplementation(() => undefined); });

it('keeps knocked-down cones and a broken wall where they are, through a save and in a replay', async () => {
  const { game, errors } = await realGame(); game.ui.startOptions(game.vehicle); await game.action('begin'); game.settings.cornerAssist = false; game.campaign.roadScenes = { version: 1, seed: 85860390, fromM: 0 };
  const scene = roadScenes(game.route, game.campaign.roadScenes).find(s => s.lanesClosed > 0 && s.side === 'right' && s.shared === false && s.closedFromM > 60_000)!;
  await placeAt(game, scene.taperFromM - 60, { scenes: true, speed: 25, lane: scene.lineM + 1.8, rivalGapM: 9000 });
  driver(game, 25, () => scene.lineM + 1.8);
  await drive(game, 120 * 3); const wall = { x: game.vehicle.position.x + 40, y: game.vehicle.position.y + 1, z: game.vehicle.position.z }; let struckAt = 0;
  await drive(game, 120 * 7, i => { if (i === 240) { strikeWall(wall, { x: 1, y: 0, z: 0 }, 14, 'wood'); struckAt = game.campaign.elapsedS; } return false; });
  const before = game.physics.surroundings(0); expect(before.props.length).toBeGreaterThan(2); expect(before.walls).toHaveLength(1);

  // The replay: whole before the blow, broken after it, also where the recording holds no news of its own.
  const replay = importReplay(game.recorder.export(), game.recorder.data.datasetId, game.recorder.data.routeHash), first = replay.frames[0]!.timeS, last = replay.frames.at(-1)!.timeS;
  expect(sampleReplay(replay, struckAt - .5)!.surroundings?.walls).toEqual([]); expect(sampleReplay(replay, last)!.surroundings!.walls).toHaveLength(1);
  expect(sampleReplay(replay, last)!.surroundings!.props.length).toBeGreaterThan(2); expect(sampleReplay(replay, first)!.surroundings).toBeDefined();
  expect(replay.frames.filter(f => f.surroundings).length).toBeLessThan(8);

  const saved = JSON.parse(JSON.stringify(game.snapshot())); game.physics.mendSurroundings(); expect(wallHistory()).toEqual([]);
  await game.restore(saved); await drive(game, 60); const after = game.physics.surroundings(0);
  expect(after.walls).toEqual(before.walls); const lies = new Map<string, any>(after.props);
  for (const [key, prop] of before.props) { expect(lies.has(key), key).toBe(true); if (!prop.velocity) expect(Math.hypot(lies.get(key).at.x - prop.at.x, lies.get(key).at.z - prop.at.z), key).toBeLessThan(1); }
  expect(errors).toEqual([]);

  // A save from before this holds nothing of it, and loads with everything whole.
  delete saved.campaign.surroundings; await game.restore(saved); expect(game.physics.surroundings(0).walls).toEqual([]); expect(game.physics.surroundings(0).props).toEqual([]);
  await game.dispose();
}, 120_000);
