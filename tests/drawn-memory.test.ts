// @vitest-environment happy-dom
/* eslint-disable @typescript-eslint/no-explicit-any -- drives private parts of the game */
import { beforeEach, expect, it, vi } from 'vitest';
import { drawnGame } from './support/drawn-game';
import { driver, placeAt } from './support/real-game';

// G16/G22: hours of play must not use up the graphics card's memory. The real picture code makes and gives back what it
// needs (tests/support/drawn-game.ts keeps the books); doing the same thing again may not leave more behind.
vi.mock('../src/audio/engine', () => ({ GameAudio: class { nodeCount = 0; unlock = async () => undefined; pause = async () => undefined; setPlaybackHold() {} update() {} playUI() {} playImpact() { return false; } diagnostics() { return {}; } updateSettings() {} async dispose() {} } }));
let made: Awaited<ReturnType<typeof drawnGame>>, game: any;
beforeEach(async () => {
  vi.spyOn(globalThis.crypto, 'getRandomValues').mockImplementation((into: any) => into.fill(20261226));
  if (!game) { localStorage.clear(); made = await drawnGame({ quality: 'High' }); game = made.game; }
}, 90_000);
async function begin() {
  if (game.mode === 'driving') await game.action('pause'); if (game.mode !== 'menu') await game.action('home');
  await game.action('new'); document.querySelector<HTMLSelectElement>('#start-mode')!.value = 'free-drive'; await game.action('begin'); game.settings.cornerAssist = false;
}
async function at(m: number) { await placeAt(game, m, { speed: 25, rivalGapM: 9000 }); game.campaign.traffic.agents = []; game.campaign.traffic.nextSpawnS = 1e9; driver(game, 25, () => 1.8); }
/** What is on the graphics card, and what the picture code itself still holds: every car that is drawn has one frame of its own. */
const held = () => { const { scene } = game.renderer; return { ...made.books.live, cars: scene.skeletons.length, materials: scene.materials.length, pictures: scene.textures.length }; };
/** Far hills arrive a few at a time while it is drawn: as many frames as it takes until nothing more is made. */
async function settled() { let was = '', same = 0; for (let i = 0; i < 60 && same < 3; i++) { await made.draw(4, 0); const now = JSON.stringify(held()); same = now === was ? same + 1 : 0; was = now; } return held(); }
/** What is held now beyond what was held the last time. Shapes come and go with the traffic, by a few in the hundred; pictures and shaders do not. */
const more = (now: Record<string, number>, was: Record<string, number>) => Object.keys(was).filter(kind => now[kind]! > (/Buffer$|VertexArray/.test(kind) && !/^(Frame|Render)/.test(kind) ? was[kind]! * 1.05 + 5 : was[kind]!)).map(kind => `${kind}: ${was[kind]} then ${now[kind]}`);
/** Does the same thing over and over, until it leaves nothing more behind than the last time. A leak leaves more every time; road that is still arriving does not. */
async function leavesNothing(again: () => Promise<Record<string, number>>) {
  let was = await again(), left: string[] = []; for (let i = 0; i < 4; i++) { const now = await again(); left = more(now, was); if (!left.length) break; was = now; }
  expect(left).toEqual([]); expect(made.errors).toEqual([]); return was;
}

it('holds no more after another trip along the same road', async () => {
  await begin(); const trip = async () => { for (const m of [171_500, 100_000]) {
    // Through the cars on the road there, which are then gone.
    await at(m); const { traffic } = game.campaign; traffic.serial = 0; game.promoteGrid(); await made.draw(6); expect(game.renderer.npc.size, `at ${m} m`).toBeGreaterThan(3); traffic.agents = []; await made.draw(4);
  } return settled(); };
  expect((await leavesNothing(trip)).Buffer).toBeGreaterThan(1000);
}, 120_000);

it('holds no more after going through the graphics levels again', async () => {
  const levels = async () => { for (const quality of ['Minimum', 'Extreme', 'Medium', 'High']) { game.settings.quality = quality; game.applySettings(); await made.draw(6, 0); } return settled(); };
  await leavesNothing(levels);
}, 120_000);

it('holds no more after going to the driver\'s seat and back again', async () => {
  const seats = async () => { for (let i = 0; i < 3; i++) for (const view of ['cockpit', 'chase'] as const) { game.renderer.setCamera(view); await made.draw(2, 0); } return settled(); };
  await leavesNothing(seats);
}, 60_000);

it('holds no more after another drive, and starts afresh on a new canvas when the graphics card was lost', async () => {
  const drives = async () => { for (let i = 0; i < 2; i++) { await begin(); await made.draw(8, 0); } return settled(); };
  await leavesNothing(drives);
  // The browser takes the card away in the menu, and gives it back.
  await game.action('pause'); await game.action('home'); const canvas = game.ui.canvas, first = game.renderer; await made.draw(3, 0); const before = await settled(); game.graphicsLost();
  await vi.waitFor(() => { expect(game.renderer).not.toBe(first); expect(game.ready).toBe(true); }, { timeout: 30_000 }); expect(game.ui.canvas).not.toBe(canvas); await made.draw(5, 0); expect(more(await settled(), before)).toEqual([]);
  await begin(); await made.draw(10); expect(made.errors).toEqual([]); expect(made.books.missing).toEqual([]);
  await game.dispose(); expect(Object.entries(made.books.live).filter(([, n]) => n > 0)).toEqual([]);
}, 120_000);
