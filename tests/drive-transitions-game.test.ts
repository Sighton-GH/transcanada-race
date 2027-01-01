// @vitest-environment happy-dom
import { beforeEach, expect, it, vi } from 'vitest';
import { drive, placeAt, realGame, rendererStub } from './support/real-game';

// Drives through the real game class (tests/support/real-game.ts); nothing here is drawn or heard.
const mocks = vi.hoisted(() => ({ create: vi.fn(), unlock: vi.fn(async (): Promise<void> => undefined) }));
vi.mock('../src/render/renderer', () => ({ GameRenderer: { create: mocks.create } }));
vi.mock('../src/audio/engine', () => ({ GameAudio: class { nodeCount = 0; unlock = () => mocks.unlock(); pause = async () => undefined; setPlaybackHold() {} update() {} playUI() {} playImpact() { return false; } diagnostics() { return {}; } updateSettings() {} async dispose() {} } }));
beforeEach(() => {
  mocks.unlock.mockReset(); mocks.unlock.mockResolvedValue(undefined);
  mocks.create.mockImplementation(async (_canvas: unknown, route: unknown) => rendererStub(route));
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});


const never = () => new Promise<void>(() => undefined), settle = async () => { for (let i = 0; i < 20; i++) await new Promise(done => setTimeout(done, 0)); };
const press = (code: string) => { window.dispatchEvent(new KeyboardEvent('keydown', { code, bubbles: true })); window.dispatchEvent(new KeyboardEvent('keyup', { code, bubbles: true })); };
const running = (game: { mode: string; campaign: { paused: boolean }; clock: { paused: boolean }; input: { enabled: boolean } }) => game.mode === 'driving' && !game.campaign.paused && !game.clock.paused && game.input.enabled;

it('drives, pauses, changes the view and leaves for the menu when the browser never starts the sound', async () => {
  const { game, errors } = await realGame(); mocks.unlock.mockImplementation(never);
  await game.action('new'); void game.action('begin'); await vi.waitFor(() => expect(running(game)).toBe(true), 20_000);
  press('KeyV'); await vi.waitFor(() => expect(running(game)).toBe(true)); expect(game.drivingCamera).toBe('cockpit');
  await drive(game, 60); press('Escape'); expect(game.mode).toBe('paused');
  void game.action('resume'); await vi.waitFor(() => expect(running(game)).toBe(true));
  press('Escape'); void game.action('restart'); await vi.waitFor(() => expect(running(game)).toBe(true), 20_000);
  await settle(); press('Escape'); void game.action('home'); await vi.waitFor(() => expect(game.mode).toBe('menu')); await settle();
  void game.action('continue'); await vi.waitFor(() => expect(running(game)).toBe(true), 20_000);
  expect(errors).toEqual([]); await game.dispose();
}, 60_000);

it('goes on driving when Continue is pressed again, or the view changed, while the drive is still getting ready', async () => {
  const { game, errors } = await realGame(); await game.action('new'); await game.action('begin');
  let ready: () => void = () => undefined; const slow = () => { game.renderer.warmup.mockImplementationOnce(() => new Promise<void>(done => { ready = done; })); };
  // Continue, Escape and Continue again before the first picture was ready.
  press('Escape'); slow(); const first = game.action('resume'); await settle(); expect(game.mode).toBe('driving');
  press('Escape'); await settle(); expect(game.mode).toBe('paused');
  const second = game.action('resume'); await settle(); ready(); await Promise.all([first, second]); expect(running(game)).toBe(true);
  // The same in the middle of a change of view.
  slow(); press('KeyV'); await settle(); press('Escape'); await settle(); const third = game.action('resume'); await settle(); ready(); await third; await settle(); expect(running(game)).toBe(true);
  expect(errors).toEqual([]); await game.dispose();
}, 60_000);

it('keeps stepping across both cameras and taking back the wheel in the seat', async () => {
  // Freeplay: a race refuses the autopilot, and its key would change nothing.
  const { game, errors } = await realGame();
  await game.action('new'); document.querySelector<HTMLSelectElement>('#start-mode')!.value = 'free-drive'; await game.action('begin');
  await placeAt(game, 60_000, {speed: 30});
  const warmed = game.renderer.warmup.mock.calls.length;
  let drives = false;
  for (const [key, view] of [['KeyV', 'cockpit'], ['KeyV', 'chase'], ['KeyV', 'cockpit'], ['KeyO', 'watch'], ['KeyV', 'cockpit'], ['KeyV', 'watch'], ['KeyO', 'cockpit']] as const) {
    const before = game.campaign.elapsedS;
    press(key);
    expect(running(game)).toBe(true);
    if (key === 'KeyO') drives = !drives;
    expect(game.autopilotOn).toBe(drives); expect(game.renderer.setCamera).toHaveBeenLastCalledWith(view);
    await drive(game, 12);
    expect(game.campaign.elapsedS).toBeGreaterThan(before);
    expect(game.renderer.warmup).toHaveBeenCalledTimes(warmed);
  }
  expect(game.autopilotOn).toBe(false);
  expect(game.renderer.setCamera).toHaveBeenLastCalledWith('cockpit');
  expect(errors).toEqual([]); await game.dispose();
}, 60_000);
