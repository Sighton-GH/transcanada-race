// Exercise the actual release-mode script with a compact browser-state fixture.
import { expect, it } from 'vitest';
import snow from '../scripts/release-check/snow.mjs';

type Problem = 'none' | 'ignored-winter' | 'ignored-christmas' | 'missing-summer' | 'ignored-summer';
async function run(problem: Problem) {
  const campaign: { mode: string; season: string; scenery?: string; seasonNow?: string } = { mode: 'free-drive', season: 'summer' };
  let mode = 'menu', paused = false, autopilot = false;
  const pending = { mode: 'campaign', season: 'summer', scenery: 'season' };
  const choose = (field: string, value: string) => {
    if (field === 'start-mode') pending.mode = value;
    if (field === 'start-season') pending.season = problem === 'ignored-winter' ? 'summer' : value;
    if (field === 'start-scenery') pending.scenery = problem === 'ignored-christmas' ? 'season' : value;
    if (field === 'pause-season') {
      if (problem === 'missing-summer') throw Error('missing summer control');
      if (problem !== 'ignored-summer') campaign.seasonNow = value;
    }
  };
  const page = {
    getByRole: (_role: string, { name }: { name: RegExp }) => ({ click: async () => {
      if (name.test('Begin the drive')) {
        Object.assign(campaign, { mode: pending.mode, season: pending.season, scenery: pending.scenery === 'season' ? undefined : pending.scenery, seasonNow: undefined });
        mode = 'driving'; paused = false; autopilot = false;
      }
    } }),
    locator: (selector: string) => ({
      selectOption: async (value: string) => choose(selector.slice(1), value),
      click: async () => {
        if (selector.includes('[data-action=home]')) { mode = 'menu'; return; }
        const match = selector.match(/\[data-for=([^\]]+)\]\[data-choose=([^\]]+)\]/); if (match) choose(match[1]!, match[2]!);
      },
      count: async () => problem === 'missing-summer' ? 0 : 1,
      textContent: async () => 'Weather',
    }),
    keyboard: { press: async (key: string) => { if (key === 'Escape') { paused = true; mode = 'paused'; } if (key === 'KeyO') autopilot = !autopilot; } },
    waitForTimeout: async () => {}, evaluate: async () => ({ ...campaign }),
  };
  const t = async () => ({ mode, paused, autopilot, speedMps: autopilot ? 75 : 0 });
  await snow({ page, t, say: () => {}, until: async (fn: () => Promise<boolean>) => { if (!await fn()) throw Error('fixture condition did not pass'); },
    goOn: async () => { if (paused) { mode = 'driving'; paused = false; } }, driving: async () => { if (mode !== 'driving') throw Error('not driving'); }, shot: async () => {} });
}
it('winter and Christmas release check passes when choices actually apply', async () => { await expect(run('none')).resolves.toBeUndefined(); });
it.each(['ignored-winter', 'ignored-christmas', 'missing-summer', 'ignored-summer'] as const)('fails instead of taking screenshots with %s', async problem => { await expect(run(problem)).rejects.toThrow(); });
