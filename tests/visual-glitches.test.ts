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
import { ThingBuilder, FACE } from '../src/world/land-things';
import { floating, type Floating } from './support/floating';
import { drawnTiles, raceWorld } from './support/ground-tiles';

const FILE = 'tests/fixtures/fixed-views.json', stored: Record<string, string[]> = existsSync(FILE) ? JSON.parse(readFileSync(FILE, 'utf8')) as Record<string, string[]> : {};
/** The start with its houses, signs between the roadways, a railway bridge on a slope. */
const PLACES = [300, 55_900, 734_100] as const;
const VIEWS: readonly Omit<View, 'km'>[] = [{ offM: 1.8, upM: 1.2, turnDeg: 0 }, { offM: 1.8, upM: 3, turnDeg: 90 }, { offM: 1.8, upM: 3, turnDeg: 180 }, { offM: 1.8, upM: 3, turnDeg: 270 }, { offM: 14, upM: 25, turnDeg: 40 }];
/** This much of a picture may change with other work before somebody has to look. */
const MAY_CHANGE = .04;

/** What the check of the whole route found and stays for now (docs/KNOWN-ISSUES.md): the kind and the chainage in kilometres. */
const KNOWN: readonly (readonly [string, number])[] = [];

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
  it('keeps the corrected Herrling Island sign supported by its own terrain', async () => {
    const faults = await hanging(145_153,145_154);
    expect(faults.filter(f=>f.startsWith('sign-metal'))).toEqual([]);
  }, 180_000);
  it('keeps the modelled retail awning at km 117.38 grounded', async () => {
    expect((await hanging(117_381,117_382)).filter(f=>f.startsWith('things'))).toEqual([]);
  }, 180_000);
  it('keeps the mapped street bridge pier at km 280.06 grounded across its width', async () => {
    expect((await hanging(280_063,280_064)).filter(f=>f.startsWith('things'))).toEqual([]);
  }, 180_000);
  it.each([465_484,551_209])('keeps the real bridge or water tower supported at %i m', async at => {
    expect((await hanging(at,at+1)).filter(f=>f.startsWith('things')||f.startsWith('overhang'))).toEqual([]);
  }, 180_000);
  it.each([106_288,194_791])('grounds mapped building walls after final terrain grading at %i m', async at => {
    expect((await hanging(at,at+1)).filter(f=>f.startsWith('building'))).toEqual([]);
  }, 180_000);
  it('keeps the former floating scenery site at km 3.56 grounded', async () => {
    expect((await hanging(3_560,3_561)).filter(f=>f.startsWith('things')||f.startsWith('overhang'))).toEqual([]);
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
  it('distinguishes grounded structural overhangs from unsupported pieces',async()=>{
    const terrain={kind:'terrain',positions:Float32Array.from([-50,0,-50,50,0,-50,50,0,50,-50,0,50]),indices:Uint32Array.from([0,2,1,0,3,2])};
    const deck=new ThingBuilder();deck.begin(0,0,false,true);deck.box(0,4,0,12,12,3,0,[150,150,150],[150,150,150],FACE.plain,0,0,0);
    const top=deck.finish().map(p=>({...p,overhangs:[{start:0,end:p.positions.length}]}));
    const support=new ThingBuilder();support.begin(0,0,false,true);support.box(0,0,0,3,3,4,0,[150,150,150],[150,150,150],FACE.plain,0,0,.5);
    const tile=(supported:boolean)=>({id:'support-fixture',interval:[0,1] as const,anchor:{x:0,y:0,z:0},prepareMs:0,surfaces:[terrain],ground:{positions:terrain.positions,indices:terrain.indices,things:{parts:[...(supported?support.finish():[]),...top],solids:new Float32Array(),lamps:new Float32Array(),rails:[],animals:new Float32Array()}}});
    expect(await floating([tile(true)])).toEqual([]);
    expect((await floating([tile(false)])).map(f=>[f.kind,f.rule])).toEqual([['overhang','floats']]);
    // The declared deck must never hide its own ordinary unsupported pier.
    const slope={...terrain,positions:Float32Array.from([-50,-10,-50,50,10,-50,50,10,50,-50,-10,50])};
    const pier=new ThingBuilder();pier.begin(0,0,false,true);pier.box(0,0,0,6,3,4,0,[150,150,150],[150,150,150],FACE.plain,0,0,.1);
    const broken={...tile(true),surfaces:[slope],ground:{...tile(true).ground,things:{...tile(true).ground.things,parts:[...pier.finish(),...top]}}};
    expect((await floating([broken])).some(f=>f.kind==='things'&&f.rule==='hangs')).toBe(true);

  });
  it('lets every ramp and side road end on the road it meets', async () => {
    const race = await raceWorld(), broken: string[] = []; let ends = 0;
    for (const { offsetM, world: { route } } of race.sections) for (const plan of linkPlans(route)) for (const link of plan.links) {
      if (link.spec.kind === 'rail' || link.spec.kind === 'path') continue;
      for (const [a, b, joined] of [[link.rows[0], link.rows[1], link.leaves], [link.rows.at(-1), link.rows.at(-2), link.joins]] as const) {
        if (!a || !b || joined) continue;
        const l = Math.hypot(a.x - b.x, a.z - b.z) || 1; let step: number | undefined;
        // Pavement within 3 m of it, along its line or beside its corners.
        for (const o of [a.left, (a.left + a.right) / 2, a.right]) for (const m of [-2, 0, 2]) for (const { plan: other, row, y } of linkPavementAt(route, a.x + a.nx * o + (a.x - b.x) / l * m, a.z + a.nz * o + (a.z - b.z) / l * m, a.s, 1)) {
          if (other === link) continue; const up = a.y + a.tilt * o - y;
          // It ends under a bridge there.
          if (row.bridge && up < -4.5) continue;
          if (Math.abs(up) < Math.abs(step ?? Infinity)) step = up;
        }
        if (step === undefined) continue; ends++;
        if (Math.abs(step) > 1) broken.push(`${link.spec.name ?? link.spec.id} at km ${((a.s + offsetM) / 1000).toFixed(2)} ends ${step.toFixed(1)} m ${step > 0 ? 'over' : 'under'} the road it meets`);
      }
    }
    expect(ends).toBeGreaterThan(300); expect(broken).toEqual([]);
  }, 60_000);
  it('gives a lane beside a highway bridge a deck of its own', async () => {
    const race = await raceWorld(), bare: string[] = []; let decks = 0;
    for (const { offsetM, world: { route } } of race.sections) for (const plan of linkPlans(route)) for (const { spec, rows } of plan.links) {
      const over = rows.filter(row => row.beside && !row.hideAll && row.right - row.left > .5 && route.sample(row.s).structure === 'bridge'); decks += over.length;
      const none = over.filter(row => !row.bridge); if (none.length) bare.push(`${spec.name ?? spec.id} at km ${((none[0]!.s + offsetM) / 1000).toFixed(2)}`);
    }
    expect(decks).toBeGreaterThan(400); expect(bare).toEqual([]);
  }, 60_000);
  /** The ends of two bridges that cross their street at an angle, and of one with a slip lane beside it. */
  it.each([540_030, 778_180, 902_210])('leaves no road without an underside where the ground falls away below it, %i m along the route', { timeout: 120_000 }, async at => {
    const walk = await CameraWalk.at([[at, at + 1]]), { route } = await raceWorld(), sheets: string[] = [], down = { x: 0, y: -1, z: 0 }; let seen = 0;
    try {
      for (let s = at - 90; s < at + 90; s += 3) for (let off = -27; off <= 12; off += 1.5) {
        const p = route.sample(s), from = { x: p.x + Math.cos(p.heading) * off, y: p.y + 3, z: p.z - Math.sin(p.heading) * off };
        // Pavement, whatever lies right on it or under it, and the first thing below that is none. A deck is 1.8 m deep; verges and kerbs take up to 3 m.
        let look = walk.see(from, down, 8), depth = 0; if (!look || !/^(road|shoulder)/.test(look.kind)) continue; const top = look.m; seen++;
        do { depth += look.m + .02; look = walk.see({ ...from, y: from.y - depth }, down, 40); } while (look && /^(road|shoulder)/.test(look.kind) && depth - top < 1.5);
        if (look?.kind === 'terrain' && depth + look.m - top > 3) sheets.push(`${s} m, ${off} m beside: ${(depth + look.m - top).toFixed(1)} m of air`);
      }
    } finally { walk.dispose(); }
    expect(seen).toBeGreaterThan(400); expect(sheets).toEqual([]);
  });
  it('lets the grass between two ramps go down with them', async () => {
    // At 202 Street two ramps leave the highway side by side: the strip between them stood up to 6 m over both.
    const walk = await CameraWalk.at([[58_990, 58_991]]), { route } = await raceWorld(), high: string[] = [];
    try {
      for (let s = 58_984; s < 58_996; s++) for (let off = -22; off <= -19; off += .5) {
        const p = route.sample(s), look = walk.see({ x: p.x + Math.cos(p.heading) * off, y: p.y + 3, z: p.z - Math.sin(p.heading) * off }, { x: 0, y: -1, z: 0 }, 30);
        if (look && look.m < 3 + 5) high.push(`${s} m, ${off} m beside: ${(3 - look.m).toFixed(1)} m`);
      }
    } finally { walk.dispose(); }
    expect(high).toEqual([]);
  }, 120_000);
  const span = process.env.TCR_FLOATING;
  it.skipIf(!span)('leaves nothing in the air along the route', { timeout: 3 * 3600_000 }, async () => {
    const [from, to] = span!.split(':').map(Number) as [number, number], { route } = await raceWorld(), bad = new Set<string>();
    for (let at = from; at < Math.min(to, route.length); at += 1_500) for (const f of await hanging(at, at + 1)) bad.add(f);
    expect([...bad]).toEqual([]);
  });
});
