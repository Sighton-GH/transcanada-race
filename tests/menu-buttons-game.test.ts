// @vitest-environment happy-dom
/* eslint-disable @typescript-eslint/no-explicit-any -- drives private parts of the game */
import { beforeEach, expect, it, vi } from 'vitest';
import { loadSettings } from '../src/app/settings';
import { decodeSave } from '../src/storage';
import { drive, realGame, rendererStub } from './support/real-game';

// G24: every button of every screen is pressed in the real game, and something has to come of it. The test finds the
// buttons on the page itself, so a new one is tried too, and one whose name the game does not know is reported here.
const mocks = vi.hoisted(() => ({ create: vi.fn(), sound: vi.fn() }));
vi.mock('../src/render/renderer', () => ({ GameRenderer: { create: mocks.create } }));
vi.mock('../src/audio/engine', () => ({ GameAudio: class { nodeCount = 0; unlock = async () => undefined; pause = async () => undefined; update() {} playUI() {} playImpact() { return false; } diagnostics() { return {}; } updateSettings(s: unknown) { mocks.sound(structuredClone(s)); } async dispose() {} } }));
let made: Awaited<ReturnType<typeof realGame>>, game: any, stub: any; const files: string[] = [];
beforeEach(async () => {
  // happy-dom has no window.confirm, and the game asks before deleting every saved drive: without this the
  // press throws and the screen never settles, which on a slow machine times out every screen after it.
  window.confirm = () => false;
  mocks.create.mockImplementation(async (_canvas: unknown, route: unknown) => stub = rendererStub(route));
  // The drive's own number, which the game draws at random: the same traffic and weather every time.
  vi.spyOn(globalThis.crypto, 'getRandomValues').mockImplementation((into: any) => into.fill(20261226));
  if (!game) {
    localStorage.clear(); made = await realGame(); game = made.game;
    HTMLAnchorElement.prototype.click = function (this: HTMLAnchorElement) { if (this.download) files.push(this.download); else HTMLElement.prototype.click.call(this); };
    URL.createObjectURL = () => 'blob:file'; URL.revokeObjectURL = () => undefined;
  }
}, 60_000);
const idle = () => vi.waitFor(() => { expect(game.ready).toBe(true); expect(game.transitionBusy || !!game.resuming).toBe(false); }, { timeout: 20_000, interval: 5 });
async function menu() { await idle(); if (game.mode !== 'menu') { if (game.mode === 'driving') await game.action('pause'); if (game.mode !== 'paused') await game.action('close'); await game.action('home'); await idle(); } game.ui.closeModal(); if (game.ui.modal) game.ui.closeModal(); }
async function driving() {
  await idle(); if (game.mode === 'driving') return; if (game.mode === 'photo' || game.mode === 'replay') await game.action('close'); if (game.mode === 'paused') { if (game.ui.modal !== 'pause') await game.action('close'); await game.action('resume'); await idle(); if (game.mode === 'driving') return; }
  await menu(); await game.action('new'); document.querySelector<HTMLSelectElement>('#start-mode')!.value = 'free-drive'; await game.action('begin'); await idle(); await drive(game, 240); game.crash.reset();
}
const paused = async () => { if (game.mode !== 'paused' || game.ui.modal !== 'pause') { await driving(); await game.action('pause'); } };
const page = (name: string, from = menu) => async () => { if (game.ui.modal === name && from === menu && game.mode === 'menu') return; await from(); await game.action(name === 'start' ? 'new' : name); };
const SCREENS: Record<string, () => Promise<unknown>> = {
  'main menu': menu, 'new drive': page('start'), garage: async () => { await page('garage')(); document.querySelector<HTMLElement>('.tabs [data-tab="cars"]:not([aria-current])')?.click(); }, settings: async () => { await page('settings')(); document.querySelector<HTMLElement>('.tabs [data-tab="graphics"]:not([aria-current])')?.click(); if (game.settings.fov === 65) game.settings.fov = 80; }, controls: page('controls'), 'saved drive': page('saves'), credits: page('credits'),
  driving, 'pause menu': paused, 'photo mode': async () => { if (game.mode !== 'photo') { await driving(); await game.action('photo'); } }, replay: async () => { if (game.mode !== 'replay') { await paused(); await game.action('replay'); } },
};
/** The buttons a player can press now. One that is already chosen, or that has to be held, is left out. */
function buttons(): HTMLElement[] {
  const dialog = document.querySelector<HTMLElement>('.dialog'), root: ParentNode = dialog && !dialog.closest('[hidden]') ? dialog : document;
  return [...root.querySelectorAll<HTMLElement>('button,[data-action]')].filter(b => !(b as HTMLButtonElement).disabled && !b.closest('[hidden],[inert]') && b.id !== 'hold-brake' && !b.closest('.touch-controls,.touch-top,.touch-more')
    && b.getAttribute('aria-current') !== 'true' && !(b.getAttribute('aria-pressed') === 'true' && (b.dataset.choose || b.dataset.action === 'select-car')));
}
const label = (b: HTMLElement) => `${b.dataset.action ?? b.dataset.choose ?? b.dataset.tab ?? b.id}${b.dataset.value ? ` ${b.dataset.value}` : ''}: ${(b.getAttribute('aria-label') ?? b.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 40)}`;
/** Everything a press could change. */
const now = () => JSON.stringify([document.querySelector('#app')!.innerHTML, document.activeElement?.id, game.mode, game.ui.modal, game.settings, game.vehicle.tuning, game.vehicle.cosmetics, game.vehicle.service.phase, game.remapping, game.replayPlaying, game.autopilotOn, game.drivingCamera, game.campaign.runId, made.toasts.length, files.length, made.store.saves, stub.capturePhoto.mock.calls.length, stub.setCamera.mock.calls.length]);

it.each(Object.keys(SCREENS))('does something on every button: %s', async screen => {
  await SCREENS[screen]!(); const names = buttons().map(label), dead: string[] = [], gone: string[] = []; expect(names.length).toBeGreaterThan(screen === 'credits' ? 0 : 2);
  // Any number of keys and cars behave alike; two of each are enough.
  const some = names.filter((name, i) => !/^(remap|select-car)/.test(name) || names.findIndex(other => other.split(' ')[0] === name.split(' ')[0]) >= i - 1);
  for (const name of some) {
    await SCREENS[screen]!(); await idle(); let button = buttons().find(b => label(b) === name);
    if (!button) { await menu(); await SCREENS[screen]!(); await idle(); button = buttons().find(b => label(b) === name); } if (!button) { gone.push(name); continue; }
    const before = now(); button.click();
    try { await vi.waitFor(() => expect(now()).not.toBe(before), { timeout: 2000, interval: 5 }); } catch { dead.push(name); }
    await idle(); expect(made.errors, name).toEqual([]);
  }
  expect(dead).toEqual([]); expect(gone, 'no longer on the page when its turn came').toEqual([]);
}, 120_000);

it('keeps every setting that is changed, applies it, and shows it again after a reload', async () => {
  await SCREENS.settings!(); const keys = [...document.querySelectorAll<HTMLElement>('[data-setting]')].map(field => field.dataset.setting!); expect(keys.length).toBeGreaterThan(20);
  for (const key of keys) {
    await SCREENS.settings!(); const field = document.querySelector<HTMLElement>(`[data-setting="${key}"]`) as any, was = game.settings[key]; let want: unknown;
    if (field.type === 'checkbox') field.checked = want = !was;
    else if (field.tagName === 'SELECT') { const other = [...field.options].map((o: HTMLOptionElement) => o.value).find((v: string) => v !== String(was))!; field.value = other; want = typeof was === 'number' ? Number(other) : other; }
    else { const low = Number(field.min), high = Number(field.max), step = Number(field.step) || 1; want = Number((low + Math.round((high - low) * (Number(was) > (low + high) / 2 ? .25 : .75) / step) * step).toFixed(4)); field.value = String(want); }
    const drawn = stub.setQuality.mock.calls.length, heard = mocks.sound.mock.calls.length; field.dispatchEvent(new Event('change', { bubbles: true }));
    if (key === 'renderDistanceM') { expect(game.settings[key], key).not.toBe(was); } else expect(game.settings[key], key).toEqual(want);
    expect(loadSettings()[key as 'fov'], key).toEqual(game.settings[key]); expect(stub.setQuality.mock.calls.length, key).toBeGreaterThan(drawn); expect(mocks.sound.mock.calls.length, key).toBeGreaterThan(heard);
  }
  await SCREENS.settings!(); document.querySelector<HTMLElement>('.dialog [data-action="reset-settings"]')!.click(); await idle(); expect(loadSettings().fov).toBe(65); expect(made.errors).toEqual([]);
}, 60_000);

it('changes a key by pressing it, drives with it, and gives the usual keys back', async () => {
  await SCREENS.controls!(); document.querySelector<HTMLElement>('[data-action="remap"][data-value="throttle"]')!.click(); await vi.waitFor(() => expect(game.remapping).toBe('throttle'));
  window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyI', bubbles: true, cancelable: true })); document.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyI', bubbles: true, cancelable: true }));
  expect(game.settings.bindings.throttle).toBe('KeyI'); expect(loadSettings().bindings.throttle).toBe('KeyI');
  await driving(); game.vehicle.limiterEnabled = false; window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW', bubbles: true })); await drive(game, 30); expect(game.input.sample(0).throttle).toBe(0); window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyW', bubbles: true }));
  window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyI', bubbles: true })); expect(game.input.sample(0).throttle).toBe(1); window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyI', bubbles: true }));
  await SCREENS.controls!(); document.querySelector<HTMLElement>('[data-action="reset-controls"]')!.click(); await vi.waitFor(() => expect(loadSettings().bindings.throttle).toBe('KeyW'));
}, 60_000);

it('puts every change made in the garage on the car that then drives and is saved', async () => {
  const change = (field: HTMLInputElement | HTMLSelectElement) => field.dispatchEvent(new Event('change', { bubbles: true }));
  await SCREENS.garage!(); const want: Record<string, unknown> = {};
  for (const field of document.querySelectorAll<HTMLInputElement>('.dialog [data-tune],.dialog [data-cosmetic]')) {
    const key = field.dataset.tune ?? field.dataset.cosmetic!;
    if (field.type === 'checkbox') want[key] = field.checked = !field.checked; else if (field.type === 'color') want[key] = field.value = '#1a2b3c'; else if (field.tagName === 'SELECT') want[key] = field.value = [...(field as unknown as HTMLSelectElement).options].map(o => o.value).find(v => v !== field.value)!;
    else { field.value = String(Number(field.min) + (Number(field.max) - Number(field.min)) * .25); want[key] = Number(field.value); }
    change(field);
  }
  expect(Object.keys(want).length).toBeGreaterThanOrEqual(10); expect({ ...game.vehicle.tuning, ...game.vehicle.cosmetics }).toMatchObject(want);
  await game.action('close'); await driving(); await game.action('pause'); await game.action('save'); const saved = await decodeSave<any>(made.store.current!); expect({ ...saved.vehicle.tuning, ...saved.vehicle.cosmetics }).toMatchObject(want);
  // A ready-made setup, and the car as it left the factory.
  await SCREENS.garage!(); const preset = document.querySelector<HTMLSelectElement>('#tuning-preset')!, set = (value: string) => { const list = document.querySelector<HTMLSelectElement>('#tuning-preset')!; list.value = value; change(list); return JSON.stringify(game.vehicle.tuning); };
  const setups = [...preset.options].map(o => o.value).filter(v => v !== 'custom').map(set); expect(new Set(setups).size).toBe(setups.length); expect(setups.length).toBeGreaterThan(1);
  document.querySelector<HTMLElement>('.dialog [data-action="reset-tuning"]')!.click(); await idle(); expect(game.vehicle.tuning.power).toBe(1); await game.dispose(); expect(made.errors).toEqual([]);
}, 60_000);
