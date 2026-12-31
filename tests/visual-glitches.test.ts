/**
 * Rules and small pictures for glitches that a player sees and no crash or number shows. At a few places of the real
 * route on every run; the weekly check goes along all of it:
 *   TCR_FLOATING=0:959000 npx vitest run tests/visual-glitches.test.ts
 * A change of the world that is meant changes the pictures too. Look at the places, then store the new ones:
 *   TCR_VIEWS=write npx vitest run tests/visual-glitches.test.ts
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { linkPavementAt, linkPlans } from '../src/world/road-links';
import { CameraWalk } from './support/camera-walk';
import { changed, take, type View } from './support/fixed-views';
import { floating, type Floating } from './support/floating';
import { drawnTiles, raceWorld } from './support/ground-tiles';

const FILE = 'tests/fixtures/fixed-views.json', stored: Record<string, string[]> = existsSync(FILE) ? JSON.parse(readFileSync(FILE, 'utf8')) as Record<string, string[]> : {};
/** The start with its houses, signs between the roadways, a railway bridge on a slope. */
const PLACES = [300, 55_900, 734_100] as const;
const VIEWS: readonly Omit<View, 'km'>[] = [{ offM: 1.8, upM: 1.2, turnDeg: 0 }, { offM: 1.8, upM: 3, turnDeg: 90 }, { offM: 1.8, upM: 3, turnDeg: 180 }, { offM: 1.8, upM: 3, turnDeg: 270 }, { offM: 14, upM: 25, turnDeg: 40 }];
/** This much of a picture may change with other work before somebody has to look. */
const MAY_CHANGE = .04;

/** What the check of the whole route found and stays for now (docs/KNOWN-ISSUES.md): the kind and the chainage in kilometres. */
const KNOWN: readonly (readonly [string, number])[] = [['things', 3.56], ['sign-metal', 145.15], ['sign-metal', 58.96], ['things', 117.38], ['building', 106.29], ['building', 194.79], ['things', 551.21], ['things', 280.06], ['things', 465.48]];
/** Side roads and ramps whose end lies more than a metre above or below the road they meet, by section and name. */
const BROKEN_ENDS: readonly string[] = ['0:c268:end', '0:c372:end', '0:c724:start', '0:r310:end', '0:r327:end', '0:r350:start', '0:r351:end', '0:c248:end', '0:c297:start', '2:c61.1:start', '2:c135.0:end', '2:c135.1:start', '2:c20:start', '3:c69.0:end', '3:c69.1:start', '3:c195:start', '3:c195:end', '4:c203.0:end', '4:c203.1:start', '5:c35.0:end', '5:c35.1:start', '5:c82.0:end', '5:c82.1:start', '5:c138:start', '6:c28:start', '6:c76:start'];

async function hanging(from: number, to: number): Promise<string[]> {
  const { race, tiles } = await drawnTiles([[from, to]]), mine = tiles.filter(t => t.interval[0] <= to && t.interval[1] > from);
  const words = (f: Floating) => { const p = race.route.project(f.x, f.z, (from + to) / 2, 3000); return `${f.kind} of ${f.sizeM.join(' x ')} m at km ${(p.chainage / 1000).toFixed(2)}, ${p.lateral.toFixed(0)} m beside the road, ${f.rule === 'floats' ? 'hangs' : 'has a side'} ${f.gapM} m in the air`; };
  return (await floating(tiles, mine)).filter(f => { const km = race.route.project(f.x, f.z, (from + to) / 2, 3000).chainage / 1000; return !KNOWN.some(([kind, at]) => kind === f.kind && Math.abs(at - km) < .05); }).map(words);
}

describe('what a player would call a glitch', () => {
  it.each(PLACES)('leaves nothing in the air, and shows the stored pictures, %i m along the route', async at => {
    expect(await hanging(at, at + 1)).toEqual([]);
    const walk = await CameraWalk.at([[at, at + 1]]), { route } = await raceWorld(), p = route.sample(at), told: string[] = [];
    try {
      for (const { offM, upM, turnDeg } of VIEWS) {
        const x = p.x + Math.cos(p.heading) * offM, z = p.z - Math.sin(p.heading) * offM, name = `${at} m, ${offM} m right, ${upM} m up, turned ${turnDeg}`;
        const is = take(walk, { x, y: p.y + upM, z, heading: p.heading + turnDeg * Math.PI / 180 });
        if (process.env.TCR_VIEWS === 'write') { stored[name] = is; continue; }
        const was = stored[name]; if (!was) { told.push(`${name}: no stored picture`); continue; }
        const share = changed(was, is); if (share > MAY_CHANGE) told.push(`${name}: ${(share * 100).toFixed(0)}% of it changed\nwas\n${was.join('\n')}\nis\n${is.join('\n')}`);
      }
    } finally { walk.dispose(); }
    if (process.env.TCR_VIEWS === 'write') writeFileSync(FILE, JSON.stringify(stored, null, 1) + '\n');
    expect(told.join('\n\n')).toBe('');
  }, 180_000);
  it('finds a thing that was lifted, a house on a slope with one side in the air, and a view that lost its house', async () => {
    const box = (x: number, y: number, z: number, l: number, h: number, w: number) => { const p: number[] = []; for (const Y of [y, y + h]) for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) p.push(x + a * l / 2, Y, z + b * w / 2); return { positions: Float32Array.from(p), indices: Uint32Array.from([0, 1, 5, 0, 5, 4, 1, 2, 6, 1, 6, 5, 2, 3, 7, 2, 7, 6, 3, 0, 4, 3, 4, 7, 4, 5, 6, 4, 6, 7]) }; };
    const slope = { kind: 'terrain', positions: Float32Array.from([-60, -12, -60, 60, 12, -60, 60, 12, 60, -60, -12, 60]), indices: Uint32Array.from([0, 2, 1, 0, 3, 2]) };
    const tile = (...things: ReturnType<typeof box>[]) => ({ id: 't', interval: [0, 1] as const, anchor: { x: 0, y: 0, z: 0 }, prepareMs: 0, surfaces: [slope, ...things.map(t => ({ kind: 'building', ...t }))] });
    expect(await floating([tile(box(0, -2, 0, 8, 6, 6))])).toEqual([]);
    expect(await floating([tile(box(0, -2, 0, 8, 6, 6), box(0, 4.05, 0, 9, 1, 7))])).toEqual([]);
    expect((await floating([tile(box(0, 3, 0, 1, 1, 1))])).map(f => [f.rule, f.gapM])).toEqual([['floats', 2.76]]);
    expect((await floating([tile(box(0, .3, 0, 8, 6, 6))])).map(f => f.rule)).toEqual(['hangs']);
    expect(changed(['b3b3..'], ['b3b4..'])).toBe(0); expect(changed(['b3b3..'], ['t5b3..'])).toBeCloseTo(1 / 3);
  });
  it('lets every ramp and side road end on the road it meets, but for those on the list', async () => {
    const race = await raceWorld(), found = new Map<string, string>();
    race.sections.forEach((section, i) => { const { route } = section.world; for (const plan of linkPlans(route)) for (const link of plan.links) {
      if (link.spec.kind === 'rail' || link.spec.kind === 'path') continue;
      for (const [end, a, b] of [['start', link.rows[0], link.rows[1]], ['end', link.rows.at(-1), link.rows.at(-2)]] as const) {
        if (!a || !b || (end === 'start' ? link.leaves : link.joins)) continue;
        const l = Math.hypot(a.x - b.x, a.z - b.z) || 1, middle = (a.left + a.right) / 2; let step: number | undefined;
        for (const m of [-2, 2, 5, 8]) for (const h of linkPavementAt(route, a.x + a.nx * middle + (a.x - b.x) / l * m, a.z + a.nz * middle + (a.z - b.z) / l * m, a.s, 3)) if (h.plan !== link && Math.abs(a.y - h.row.y) < Math.abs(step ?? Infinity)) step = a.y - h.row.y;
        if (step !== undefined && Math.abs(step) > 1) found.set(`${i}:${link.spec.id}:${end}`, `${link.spec.name ?? link.spec.id} at km ${((a.s + section.offsetM) / 1000).toFixed(2)}, ${step.toFixed(1)} m`);
      }
    } });
    if (process.env.TCR_VIEWS === 'write') console.log(JSON.stringify([...found.keys()]));
    expect([...found].filter(([id]) => !BROKEN_ENDS.includes(id))).toEqual([]);
    // One that is mended leaves the list.
    expect(BROKEN_ENDS.filter(id => !found.has(id))).toEqual([]);
  }, 60_000);
  const span = process.env.TCR_FLOATING;
  it.skipIf(!span)('leaves nothing in the air along the route', { timeout: 3 * 3600_000 }, async () => {
    const [from, to] = span!.split(':').map(Number) as [number, number], { route } = await raceWorld(), bad = new Set<string>();
    for (let at = from; at < Math.min(to, route.length); at += 1_500) for (const f of await hanging(at, at + 1)) bad.add(f);
    expect([...bad]).toEqual([]);
  });
});
