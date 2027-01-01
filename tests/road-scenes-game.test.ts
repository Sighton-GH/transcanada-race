// @vitest-environment happy-dom
/* eslint-disable @typescript-eslint/no-explicit-any -- drives private parts of the game */
import { beforeEach, expect, it, vi } from 'vitest';
import { importReplay } from '../src/race/replay';
import { roadScenes } from '../src/world/road-scenes';
import { drive, MemoryStore, placeAt, realGame, rendererStub } from './support/real-game';

// Roadworks and crash scenes (D42, D37, G09, G17, G25) in the real game class (tests/support/real-game.ts); nothing here is drawn or heard.
const mocks = vi.hoisted(() => ({ create: vi.fn() }));
vi.mock('../src/render/renderer', () => ({ GameRenderer: { create: mocks.create } }));
vi.mock('../src/audio/engine', () => ({ GameAudio: class { nodeCount = 0; unlock = async () => undefined; pause = async () => undefined; setPlaybackHold() {} update() {} playUI() {} playImpact() { return false; } diagnostics() { return {}; } updateSettings() {} async dispose() {} } }));
beforeEach(() => {
  mocks.create.mockImplementation(async (_canvas: unknown, route: unknown) => rendererStub(route));
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});
/** `autodrive`: Freeplay against the field, since only Freeplay has the autopilot. */
async function started(store?: any, autodrive = false) { const made = await realGame(store), { game } = made; game.ui.startOptions(game.vehicle);
  if (autodrive) for (const [id, value] of [['#start-mode', 'free-drive'], ['#start-rivals', 'on']] as const) document.querySelector<HTMLSelectElement>(id)!.value = value;
  await game.action('begin'); game.settings.cornerAssist = false; return made; }

it.each([['a closed lane of a divided highway', false], ['one lane for both directions', true]])('autodrive and rivals pass %s without touching it', async (_, shared) => {
  const { game, errors } = await started(undefined, true); game.campaign.roadScenes = { version: 1, seed: 85860390, fromM: 0 };
  const scene = roadScenes(game.route, game.campaign.roadScenes).find(s => s.lanesClosed > 0 && s.shared === shared && s.closedFromM > 60_000)!;
  await placeAt(game, scene.taperFromM - 520, { scenes: true, speed: 45, rivalGapM: 60 }); expect(game.campaign.roadScenes.seed).toBe(85860390); await game.setAutopilot(true);
  const inside = new Set<string>(); let slowest = Infinity, solids = 0;
  await drive(game, 120 * 45, i => {
    if (i % 12 === 0) for (const o of game.physicalAgents.obstacles) if (o.standOffM === undefined && o.direction > 0 && (o.id === 'player' || game.physicalAgents.states.has(o.id)) && game.laneClosures.occupies(o.progressM, o.laneOffsetM, o.widthM - .4, o.lengthM)) inside.add(o.id);
    const at = game.campaign.progressM; solids = Math.max(solids, game.sceneSolids.count); if (at > scene.closedFromM && at < scene.closedToM) slowest = Math.min(slowest, game.vehicle.speedMps);
    const behind = game.campaign.rivals.filter((r: any) => r.progressM < scene.endM + 20).length; return at > scene.endM + 60 && behind < 11;
  });
  expect(errors).toEqual([]); expect(game.mode).toBe('driving'); expect([...inside]).toEqual([]); expect(solids).toBeGreaterThan(3);
  expect(game.campaign.progressM).toBeGreaterThan(scene.endM + 60); expect(game.vehicle.damage.body).toBeLessThan(.02); // A clear path must not inherit the old blanket closure cap.
  expect(Number.isFinite(slowest)).toBe(true); expect(slowest).toBeGreaterThan(90);
  expect(game.campaign.rivals.filter((r: any) => r.progressM > scene.endM && r.status === 'racing').length).toBeGreaterThan(3); for (const r of game.campaign.rivals) expect(r.vehicle.damage.structure).toBeLessThan(.05);
  await game.dispose();
}, 120_000);

it.each([['a divided highway', false], ['a two-way road', true]])('autodrive switched on among the cones of %s finds its way out, and a rival that comes into view there drives on', async (_, shared) => {
  const { game, errors } = await started(undefined, true); game.campaign.roadScenes = { version: 1, seed: 85860390, fromM: 0 };
  const scene = roadScenes(game.route, game.campaign.roadScenes).find(s => s.lanesClosed > 0 && s.side === 'right' && s.shared === shared && s.closedFromM > 60_000)!, at = scene.taperFromM + (scene.closedFromM - scene.taperFromM) * .5;
  await placeAt(game, at, { scenes: true, speed: 0, lane: (scene.lineM + scene.outerM) / 2 - .4, rivalGapM: -250 }); // The first rivals are 250 and 50 m further on, in the lane that is shut.
  expect(game.laneClosures.occupies(at, (scene.lineM + scene.outerM) / 2 - .4)).toBe(true); await game.setAutopilot(true);
  await drive(game, 120 * 45, () => [game.campaign, ...game.campaign.rivals.slice(0, 2)].every((c: any) => c.progressM > scene.endM + 80));
  expect(errors).toEqual([]); expect(game.mode).toBe('driving'); expect(game.campaign.progressM).toBeGreaterThan(scene.endM + 80); expect(game.vehicle.damage.body).toBeLessThan(.02);
  for (const r of game.campaign.rivals.slice(0, 2)) { expect(r.progressM).toBeGreaterThan(scene.endM + 80); expect(r.vehicle.damage.structure).toBeLessThan(.05); }
  await game.dispose();
}, 120_000);

it.each([['a closed lane of a divided highway', false], ['one lane for both directions', true]])('traffic and rivals far from the player keep out of %s, and never jump sideways there', async (_, shared) => {
  const { game, errors } = await started(); game.campaign.roadScenes = { version: 1, seed: 85860390, fromM: 0 };
  const scene = roadScenes(game.route, game.campaign.roadScenes).find(s => s.lanesClosed > 0 && s.shared === shared && s.closedFromM > 60_000)!;
  await placeAt(game, scene.taperFromM - 420, { scenes: true, speed: 0, rivalGapM: 90, seed: 3 }); const agents = game.physicalAgents, last = new Map<string, number>(), inside = new Set<string>(), jumped = new Set<string>(), past = new Set<string>(), coasted = new Set<string>();
  // Forty seconds, and on until a car out of sight has come by: on a slow machine the road loads later and the traffic falls out otherwise.
  await drive(game, 120 * 150, i => {
    if (i % 12) return false;
    for (const o of agents.obstacles) {
      // One that is out of sight and not drawn either way may be set down again (isUnseen).
      if (o.id === 'player' || o.standOffM !== undefined || agents.isUnseen(o.id) || !agents.states.has(o.id)) { last.delete(o.id); continue; }
      const near = o.progressM > scene.taperFromM - 300 && o.progressM < scene.endM + 200, before = last.get(o.id); last.set(o.id, o.laneOffsetM); if (!near) continue;
      if (o.direction > 0 && game.laneClosures.occupies(o.progressM, o.laneOffsetM, o.widthM - .4, o.lengthM)) inside.add(o.id); if (before !== undefined && Math.abs(o.laneOffsetM - before) > .45) jumped.add(`${o.id} ${(o.laneOffsetM - before).toFixed(2)}`);
      if (agents.coasters.has(o.id)) coasted.add(o.id); if (o.direction > 0 ? o.progressM > scene.endM : o.progressM < scene.taperFromM) past.add(o.id);
    }
    return i > 120 * 40 && past.size > 3 && coasted.size > 0;
  });
  expect(errors).toEqual([]); expect([...inside]).toEqual([]); expect([...jumped]).toEqual([]); expect(past.size).toBeGreaterThan(3); expect(coasted.size).toBeGreaterThan(0); await game.dispose();
}, 240_000);

it.each([['on a two-way road', true], ['on a divided highway', false]])('rivals drive on past a player who has stopped before the cones %s', async (_, shared) => {
  // The same field and traffic every time: with others the queue behind the player can be slower (docs/KNOWN-ISSUES.md).
  vi.spyOn(globalThis.crypto, 'getRandomValues').mockImplementation((into: any) => into.fill(7930));
  const { game, errors } = await started(); game.campaign.roadScenes = { version: 1, seed: 85860390, fromM: 0 };
  const scene = roadScenes(game.route, game.campaign.roadScenes).find(s => s.lanesClosed > 0 && s.shared === shared && s.side === 'right' && s.closedFromM > 60_000)!;
  await placeAt(game, scene.taperFromM - 16, { scenes: true, speed: 0, lane: scene.lineM + 1.8, rivalGapM: 250 }); expect(Math.abs(scene.openLaneM - scene.lineM - 1.8)).toBeGreaterThan(2.8);
  const past = () => game.campaign.rivals.filter((r: any) => r.progressM > scene.endM).length; expect(past()).toBe(0);
  await drive(game, 120 * 70, () => past() > 3);
  expect(errors).toEqual([]); expect(past()).toBeGreaterThan(3); expect(game.vehicle.damage.body).toBe(0); await game.dispose(); vi.mocked(globalThis.crypto.getRandomValues).mockRestore();
}, 120_000);

it('keeps the scenes of a drive through a save, and gives an older save its own from further on', async () => {
  const store = new MemoryStore(), { game } = await started(store); expect(game.campaign.roadScenes).toEqual({ version: 1, seed: game.campaign.seed, fromM: 0 });
  await placeAt(game, 120_000, { scenes: true, speed: 20 }); game.pause(); await game.action('save'); const plan = structuredClone(game.campaign.roadScenes), saved = structuredClone(game.saved); await game.dispose();
  const again = await realGame(store); await again.game.action('continue'); expect(again.game.campaign.roadScenes).toEqual(plan); await again.game.dispose();
  // As a save from before there were scenes.
  delete saved.campaign.roadScenes; await store.save(saved);
  const old = await realGame(store); await old.game.action('continue'); expect(old.errors).toEqual([]); expect(old.game.mode).toBe('driving');
  expect(old.game.campaign.roadScenes.fromM).toBeGreaterThan(122_000); for (const s of old.game.laneClosures.follow(old.game.campaign.roadScenes).scenes) expect(s.signsFromM).toBeGreaterThan(122_000);
  await old.game.dispose();
  for (const bad of [{ version: 1, seed: -3, fromM: 0 }, 'x', { version: 9 }]) { const broken = structuredClone(saved); broken.campaign.roadScenes = bad; await expect(store.save(broken).then(() => store.load())).rejects.toThrow(); }
}, 120_000);

it('records the scenes with a replay, and plays an older one without them', async () => {
  const { game } = await started(undefined, true); await placeAt(game, 60_000, { scenes: true, speed: 30, rivalGapM: 9000 }); await game.setAutopilot(true); await drive(game, 120 * 4); game.pause(); await game.action('replay');
  const frames = game.replay.frames; expect(frames.at(-1).roadScenes).toEqual(game.campaign.roadScenes);
  const text = game.recorder.export(), load = (edit: (frame: any) => void) => { const data = JSON.parse(text); edit(data.frames[0]); return importReplay(JSON.stringify(data), data.datasetId, data.routeHash); };
  expect(load(() => undefined).frames.at(-1)!.roadScenes).toEqual(game.campaign.roadScenes); expect(load(f => { delete f.roadScenes; }).frames[0]!.roadScenes).toBeUndefined(); expect(() => load(f => { f.roadScenes = { version: 1, seed: 'x', fromM: 0 }; })).toThrow(/road scenes/);
  const drawn = () => game.renderer.update.mock.calls.at(-1)[1].roadScenes; game.replayTime = frames.at(-1).timeS; game.renderReplay(1); expect(drawn()).toEqual(game.campaign.roadScenes);
  for (const frame of frames) delete frame.roadScenes; game.renderReplay(1); expect(drawn()).toBeUndefined();
  await game.dispose();
}, 120_000);
