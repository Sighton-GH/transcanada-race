// @vitest-environment happy-dom
import { beforeEach, expect, it, vi } from 'vitest';
import { drive, realGame, rendererStub } from './support/real-game';

// Every way a drive stops by itself, through the real game class (tests/support/real-game.ts): what it says, and the details under it.
const mocks = vi.hoisted(() => ({ create: vi.fn() }));
vi.mock('../src/render/renderer', () => ({ GameRenderer: { create: mocks.create } }));
vi.mock('../src/audio/engine', () => ({ GameAudio: class { nodeCount = 0; unlock = async () => undefined; pause = async () => undefined; update() {} playUI() {} playImpact() { return false; } diagnostics() { return {}; } updateSettings() {} dispose = async () => undefined; } }));
beforeEach(() => {
  localStorage.clear(); vi.spyOn(console, 'warn').mockImplementation(() => undefined); vi.spyOn(console, 'error').mockImplementation(() => undefined);
  mocks.create.mockImplementation(async (_canvas: unknown, route: unknown) => rendererStub(route));
});
/** The road is looked at every fourth step, or at once when a car gains or loses its body. */
const holdsWithinFour = (game: { step(dt: number): unknown }) => [1, 2, 3, 4].some(() => game.step(1 / 120) === false);
const said = () => document.querySelector('.pause-reason')!.textContent!, details = () => document.querySelector('.stop-details pre')?.textContent ?? '';

it('says why the drive stopped for each kind of stop, and forgets it when the drive goes on', async () => {
  const { game } = await realGame(); await game.action('new'); document.querySelector<HTMLSelectElement>('#start-mode')!.value = 'free-drive'; await game.action('begin'); await drive(game, 60);
  // A road request that never ends, and one that ends in an error.
  const pilot = game.streamingPilot, ready = vi.spyOn(pilot, 'readiness').mockReturnValue({ ready: false, requiredTileIds: ['tile-7'], missingTileIds: ['tile-7'] } as never);
  const ask = vi.spyOn(game, 'requestedHandoff').mockImplementation(() => game.handoffRequest = { promise: new Promise(() => undefined), tileIds: ['tile-7'], inFlight: true, error: null });
  // Coverage is scheduled every fourth step, and whenever a vehicle gains
  // a body. Traffic makes the phase after 60 steps seed-dependent. Inject
  // both outages at a scheduled coverage check, as on simulation resume.
  game.handoffPlanIn = 0;
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }); expect(game.step(1 / 120)).toBe(false); await vi.advanceTimersByTimeAsync(15_100); vi.useRealTimers();
  expect(game.mode).toBe('paused'); expect(said()).toMatch(/did not finish loading within 15 seconds.*safe/); expect(details()).toMatch(/Drive: Freeplay, .* km 0\.\d\d/); expect(details()).toMatch(/Road asked for: tile-7, on its way/); expect(details()).toMatch(/Browser: /);
  // The pause menu opened again from Settings still has them.
  await game.action('settings'); await game.action('close'); expect(details()).toMatch(/tile-7/);
  ready.mockRestore(); ask.mockRestore(); await game.action('resume'); expect(game.mode).toBe('driving'); game.pause(); expect(details()).toBe(''); await game.action('resume');

  vi.spyOn(pilot, 'readiness').mockReturnValue({ ready: false, requiredTileIds: ['tile-8'], missingTileIds: ['tile-8'] } as never); vi.spyOn(game, 'requestedHandoff').mockImplementation(() => game.handoffRequest = { promise: Promise.resolve(), tileIds: ['tile-8'], inFlight: false, error: 'HTTP 503' });
  game.handoffPlanIn = 0;
  expect(game.step(1 / 120)).toBe(false); await vi.waitFor(() => expect(game.mode).toBe('paused')); expect(said()).toMatch(/^Road ahead is unavailable\. HTTP 503/); expect(details()).toMatch(/Error: HTTP 503/);
  vi.mocked(pilot.readiness).mockRestore(); vi.mocked(game.requestedHandoff).mockRestore(); await game.action('resume'); expect(game.mode).toBe('driving');

  await game.action('camera'); game.fail(new Error('WebGL context lost while presenting.')); expect(said()).toMatch(/graphics driver took the graphics card away.*Your drive is safe/); expect(details()).toMatch(/Just before: .*camera changed to cockpit/); expect(details()).toMatch(/context lost while presenting/);
  await game.action('resume'); expect(game.mode).toBe('driving');

  game.fail(new TypeError('x is undefined')); expect(document.querySelector('#dialog-title')!.textContent).toBe('The game ran into an error.'); expect(details()).toMatch(/Error: TypeError: x is undefined\nStack: /); expect(details()).toMatch(/km 0\.\d\d/);
  await game.dispose();
}, 60_000);

it('writes the same facts into the recording as the pause menu shows, and nothing at all while recording is off', async () => {
  const sent: { event?: string; value?: unknown }[] = [];
  // The road has a worker of its own; only the recording's counts here.
  vi.stubGlobal('Worker', class { constructor(_url: URL, private readonly options?: WorkerOptions) {} postMessage(data: { event?: string }) { if (this.options?.name === 'diagnostics') sent.push(data); } terminate() {} });
  const { game } = await realGame(); await game.action('new'); document.querySelector<HTMLSelectElement>('#start-mode')!.value = 'free-drive'; await game.action('begin'); await drive(game, 60);
  game.stopFor('road-timeout', 'The road ahead did not finish loading.'); expect(sent).toHaveLength(0); await game.action('resume');
  game.logbook.toggle(true); await game.action('camera'); await drive(game, 2); game.stopFor('road-timeout', 'The road ahead did not finish loading.');
  const events = sent.filter(entry => entry?.event); expect(events.map(entry => entry.event)).toEqual(expect.arrayContaining(['start', 'note', 'pause', 'stop']));
  expect(events.find(entry => entry.event === 'pause')?.value).toBe('road-timeout'); expect(events.find(entry => entry.event === 'stop')?.value).toBe(details()); expect(details()).toMatch(/Recording of diagnostics: on/);
  expect(events.some(entry => entry.event === 'note' && /camera changed/.test(String(entry.value)))).toBe(true);
  // Nobody is named in it: no page address, no key that was pressed.
  expect(JSON.stringify(sent)).not.toMatch(/https?:|Key[A-Z]"\s*,\s*"at/);
  await game.action('resume'); game.logbook.toggle(false); sent.length = 0; game.pause(); expect(sent).toHaveLength(0);
  await game.dispose(); vi.unstubAllGlobals();
}, 60_000);
