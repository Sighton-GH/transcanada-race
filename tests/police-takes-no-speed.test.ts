// @vitest-environment happy-dom
/* eslint-disable @typescript-eslint/no-explicit-any -- drives private parts of the game */
import { expect, it, vi } from 'vitest';
import { routeFollowingControl } from '../src/ai/physical-agents';
import { createPursuit } from '../src/ai/pursuit';
import { createTraffic } from '../src/ai/traffic';
import { createWorldActors } from '../src/ai/world-actors';
import { crossSection } from '../src/world/carriageway';
import { durabilityPercent } from '../src/vehicles';
import { drive, placeAt, realGame, rendererStub } from './support/real-game';

/**
 * G06/G11: a police response by itself takes no speed from the player. Units may block the road and slow down in front, but until one
 * is ahead or touches the car, full gas gives what it gives without police. The whole game on streamed road, the same drive each time.
 */
const mocks = vi.hoisted(() => ({ create: vi.fn() }));
vi.mock('../src/render/renderer', () => ({ GameRenderer: { create: mocks.create } }));
vi.mock('../src/audio/engine', () => ({ GameAudio: class { nodeCount = 0; unlock = async () => undefined; pause = async () => undefined; setPlaybackHold() {} update() {} playUI() {} playImpact() { return false; } diagnostics() { return {}; } updateSettings() {} dispose = async () => undefined; } }));
/** A straight of the freeway in the Fraser Valley. */
const AT = 64_000, SECONDS = 9;
it('full gas is as fast with the police after the car as without, while the road ahead is clear', async () => {
  mocks.create.mockImplementation(async (_canvas: unknown, route: unknown) => rendererStub(route)); vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  localStorage.clear(); const made = await realGame(), game = made.game as any;
  game.ui.startOptions(game.vehicle);
  for (const [id, value] of [['#start-mode', 'free-drive'], ['#start-rivals', 'off']] as const) { const select = document.querySelector<HTMLSelectElement>(id)!; select.value = value; select.dispatchEvent(new Event('change', { bubbles: true })); }
  await game.action('begin'); expect(game.mode).toBe('driving'); game.settings.cornerAssist = false; const initial = game.snapshot(), lane = crossSection(game.route.sample(AT).width).laneCentresM.at(-1)!;
  async function run(kmh: number, units: number) {
    const start = structuredClone(initial); start.campaign.traffic = Object.assign(createTraffic(77), { density: 0 }); if (units) start.campaign.police = true; else delete start.campaign.police;
    Object.assign(start.campaign.weather, { kind: 'clear', target: 'clear', intensity: 0, wetness: 0, fog: .03 });
    const snap = vi.spyOn(game, 'snapshot').mockImplementationOnce(() => start); await placeAt(game, AT, { speed: kmh / 3.6, lane }); snap.mockRestore();
    const g = game.campaign; g.weather.nextChangeS = 1e9; g.pursuit = createPursuit('relentless'); (g.worldActors ??= createWorldActors(77, g.elapsedS)).patrolDueM = AT + 1e6;
    if (units) g.pursuit.wanted.offences = g.pursuit.wanted.total = 2 + (units - 1) * 2;
    let at = g.progressM; game.input.sample = () => { const v = game.vehicle, p = game.route.project(v.position.x, v.position.z, at, 200); at = p.chainage;
      return { throttle: 1, brake: 0, nitro: false, steer: routeFollowingControl(v, game.route, { progressM: at, laneOffsetM: lane, laneLimitsM: [-12, 12], targetSpeedMps: 200, endM: game.route.length }).input.steer }; };
    const speeds: number[] = [], hits = game.physics.impactCount; let chasing = 0, clear = Infinity;
    await drive(game, 120 * SECONDS, i => { speeds.push(game.vehicle.speedMps); const police = (g.worldActors?.ground ?? []).filter((a: any) => a.kind === 'police');
      chasing = Math.max(chasing, police.filter((a: any) => a.status === 'responding').length);
      if (clear === Infinity && (game.physics.impactCount > hits || police.some((a: any) => a.progressM > g.progressM && a.progressM < g.progressM + 400))) clear = i; });
    return { speeds, chasing, clear: Math.min(clear, speeds.length), heat: g.pursuit.heat, health: durabilityPercent(game.vehicle) };
  }
  for (const kmh of [120, 330]) {
    const alone = await run(kmh, 0); expect(alone.chasing).toBe(0);
    for (const units of [1, 12]) {
      const chased = await run(kmh, units), what = `${kmh} km/h, ${units} units`; expect(chased.heat, what).toBeGreaterThanOrEqual(25); expect(chased.chasing, what).toBeGreaterThan(0);
      expect(chased.clear, what).toBeGreaterThan(120 * 6); let most = 0; for (let i = 0; i < chased.clear; i++) most = Math.max(most, alone.speeds[i]! - chased.speeds[i]!);
      expect(most * 3.6, what).toBeLessThan(1); expect(document.querySelector<HTMLElement>('#slow-status')!.hidden, what).toBe(true);
    }
  }
  expect(made.errors).toEqual([]);
}, 240_000);
