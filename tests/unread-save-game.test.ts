// @vitest-environment happy-dom
/* eslint-disable @typescript-eslint/no-explicit-any -- drives private parts of the game */
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { beforeEach, expect, it, vi } from 'vitest';
import { BrowserSaveStore } from '../src/storage';
import { FakeIDB } from './support/fake-storage';
import { realGame, rendererStub } from './support/real-game';

/** G16: a drive that could not be read when the game started is not lost to a new one, and a new one can still be saved. */
const mocks = vi.hoisted(() => ({ create: vi.fn() }));
vi.mock('../src/render/renderer', () => ({ GameRenderer: { create: mocks.create } }));
vi.mock('../src/audio/engine', () => ({ GameAudio: class { nodeCount = 0; unlock = async () => undefined; pause = async () => undefined; setPlaybackHold() {} update() {} playUI() {} playImpact() { return false; } diagnostics() { return {}; } updateSettings() {} async dispose() {} } }));
const old = gunzipSync(readFileSync('tests/fixtures/old-saves/f7cb7c7-canyon.json.gz')).toString();
/** The stored save whenever the page asks for it; `down` is a storage that does not answer. */
async function start(stored: string | null, down: boolean) {
  mocks.create.mockImplementation(async (_canvas: unknown, route: unknown) => rendererStub(route)); localStorage.clear();
  const idb = new FakeIDB(), open = idb.open.bind(idb), at = { down };
  idb.open = () => { if (!at.down) return open(); const r: any = { error: new DOMException('no', 'UnknownError') }; queueMicrotask(() => r.onerror?.()); return r; };
  vi.stubGlobal('indexedDB', idb); if (stored) idb.data.set('current', stored);
  const made = await realGame(new BrowserSaveStore('a') as any); return { ...made, game: made.game as any, idb, at };
}
const begin = async (game: any) => { await game.action('new'); await game.action('begin'); };
beforeEach(() => { vi.unstubAllGlobals(); });

it('asks before a new drive takes the place of one that could not be read at the start', async () => {
  const { game, idb, at } = await start(old, true); expect(game.saved).toBeNull();
  await game.action('new'); at.down = false; await game.action('begin');
  expect(game.mode).toBe('driving'); expect(idb.data.get('current')).toBe(old); expect(game.otherSave).toBe(true);
  // The pause menu offers both: keep this drive, or go on with the old one.
  await game.action('pause'); await game.action('save-here'); expect(idb.data.get('current')).not.toBe(old); expect(idb.data.get('backup')).toBe(old); expect(game.otherSave).toBe(false);
  await game.action('resume'); await game.persist(); await game.dispose();
}, 60_000);

it('finds the old drive again when the start menu opens after the storage has come back', async () => {
  const { game, at } = await start(old, true); at.down = false;
  await game.action('new'); expect(game.saved).not.toBeNull(); await game.action('begin'); expect(game.otherSave).toBe(false); await game.persist(); await game.dispose();
}, 60_000);

it.each([['broken', '{"not":"a save"}'], ['none', null]])('starts and saves a new drive over a stored save that is %s', async (_name, stored) => {
  for (const down of [false, true]) {
    const { game, idb, at } = await start(stored, down); at.down = false; await begin(game);
    expect(game.mode).toBe('driving'); expect(game.otherSave).toBe(false); await game.persist(); expect(idb.data.get('current')).toContain('"snapshot"');
    if (stored) expect(idb.data.get('unreadable')).toBe(stored); await game.dispose();
  }
}, 90_000);
