import { describe, expect, it } from 'vitest';
import { defaultSettings, validateSettings } from '../src/app/settings';
import { FrameLoad } from '../src/render/frame-load';
import { ProcessorBusy } from '../src/app/timing';
import { AUTO_MEDIUM, AUTO_TIERS, AdaptiveQuality, LAST_STEP_SCALE, QUALITY, RENDER_DISTANCE_M, atRenderDistance, guessTier, recallAuto, type QualityProfile } from '../src/render/quality';

/** A computer of a given strength: each step's cost on it, and a screen that holds frames to 60 a second. */
const computer = (q: AdaptiveQuality, mediumMs: number, { measured = true } = {}) => {
  const heavier = [3.9, 2.7, 1.7, 1, .8, .55, .33];
  let t = 0;
  return (seconds: number) => {
    const seen: number[] = [];
    for (const end = t + seconds; t < end;) {
      const work = mediumMs * heavier[q.tier]! * q.scale ** 2, frame = Math.max(1000 / 60, work);
      t += frame / 1000; q.sample(frame, t, 60, measured ? work : null);
      if (seen.at(-1) !== q.tier) seen.push(q.tier);
    }
    return seen;
  };
};

describe('G16 graphics levels', () => {
  const levels = [QUALITY.Minimum, QUALITY.Low, QUALITY.Medium, QUALITY.High, QUALITY.Ultra, QUALITY.Extreme];
  it('makes every level a clear step up: farther, more trees, sharper, and none of it less', () => {
    for (let i = 1; i < levels.length; i++) {
      const below = levels[i - 1]!, level = levels[i]!;
      expect(level.viewDistance / below.viewDistance).toBeGreaterThan(1.3); expect(level.trees / below.trees).toBeGreaterThan(1.7);
      expect(level.mirrorSize).toBeGreaterThan(below.mirrorSize); expect(level.detail).toBe(i);
      for (const key of ['scale', 'shadows', 'reflectionSize', 'particles', 'farView', 'post', 'samples', 'anisotropy'] satisfies (keyof QualityProfile)[]) expect(level[key], key).toBeGreaterThanOrEqual(below[key]);
    }
  });
  it('draws to a render distance set by hand, with the trees to match, and leaves the level alone on automatic', () => {
    expect(atRenderDistance(QUALITY.Medium, 0)).toBe(QUALITY.Medium);
    const far = atRenderDistance(QUALITY.Medium, 7000), near = atRenderDistance(QUALITY.Extreme, 1000);
    expect(far).toEqual({ ...QUALITY.Medium, viewDistance: 7000, trees: 2 * QUALITY.Medium.trees });
    expect(near.viewDistance).toBe(1000); expect(near.trees).toBeLessThan(QUALITY.Extreme.trees); expect(near.shadows).toBe(QUALITY.Extreme.shadows);
    expect(atRenderDistance(QUALITY.Low, 1e9).viewDistance).toBe(RENDER_DISTANCE_M.max);
  });
  it('reads the render distance from settings: automatic for older ones and nonsense, within bounds by hand', () => {
    const { renderDistanceM: _, ...older } = defaultSettings();
    expect(validateSettings(older).renderDistanceM).toBe(0);
    for (const bad of [NaN, Infinity, -5, '5000', null]) expect(validateSettings({ ...older, renderDistanceM: bad }).renderDistanceM).toBe(0);
    expect(validateSettings({ ...older, renderDistanceM: 5000 }).renderDistanceM).toBe(5000);
    expect(validateSettings({ ...older, renderDistanceM: 50 }).renderDistanceM).toBe(1000); expect(validateSettings({ ...older, renderDistanceM: 5e6 }).renderDistanceM).toBe(10000);
  });
});

describe('G16 Auto quality finds what the computer can draw', () => {
  it('climbs to Extreme on a strong computer within seconds, though the screen holds its frame rate all the while', () => {
    const q = new AdaptiveQuality(), run = computer(q, 2.2);
    expect(run(20)).toEqual([3, 2, 1, 0]); expect(q.scale).toBe(1);
    expect(run(600)).toEqual([0]);
  });
  it('stops at the level a middling computer can hold, without trying the one above', () => {
    const q = new AdaptiveQuality(), run = computer(q, 6);
    expect(run(600)).toEqual([3, 2]);
  });
  it('does not climb past where it started on a computer whose work it cannot measure', () => {
    const q = new AdaptiveQuality(), run = computer(q, 2, { measured: false });
    expect(run(600)).toEqual([AUTO_MEDIUM]);
  });
  it('takes a first guess that was too high back within seconds, features before resolution', () => {
    const q = new AdaptiveQuality(); q.startAt({ startTier: 1, bestTier: 0 }); const run = computer(q, 9);
    const seen = run(30); expect(seen.at(-1)).toBeGreaterThanOrEqual(2); expect(seen.length).toBeLessThanOrEqual(3); expect(q.scale).toBeGreaterThanOrEqual(.9);
  });
  it('carries on where it had settled, and leaves alone for minutes what was too heavy then', () => {
    const q = new AdaptiveQuality(); q.resume({ tier: 2, scale: 1, tooHeavy: 1 }); const run = computer(q, 3.4);
    expect(run(240)).toEqual([2]); expect(run(300)).toEqual([2, 1]);
  });
  it('steps down on a weak computer until it is smooth, though its screen shows a frame only on a refresh', () => {
    // 30 ms of work and 20 both take two refreshes, so a step down often changes nothing that the frame time shows.
    const settle = (mediumMs: number, hz: number, measured: boolean) => {
      const q = new AdaptiveQuality(), heavier = [3.9, 2.7, 1.7, 1, .8, .55, .33], refresh = 1000 / hz; let ready = 0, shown = 0, frames = 0;
      while (shown < 240e3) {
        const work = mediumMs * heavier[q.tier]! * (.25 + .75 * q.scale ** 2); ready = Math.max(ready, shown - refresh) + work;
        const next = Math.max(shown + refresh, Math.ceil(ready / refresh) * refresh), frame = next - shown; shown = next;
        q.sample(frame, shown / 1000, hz, measured ? work : null); if (shown > 120e3) frames++;
      }
      return frames / 120;
    };
    for (const hz of [60, 75]) for (const mediumMs of [24, 32, 40]) for (const measured of [true, false]) expect(settle(mediumMs, hz, measured), `${mediumMs} ms at ${hz} Hz${measured ? ', measured' : ''}`).toBeGreaterThan(54);
  });
  it('guesses the first level from the graphics card', () => {
    const guess = (graphics: string, more = {}) => guessTier({ graphics, ...more });
    expect(guess('ANGLE (NVIDIA, NVIDIA GeForce RTX 5060 (0x00002D05) Direct3D11 vs_5_0 ps_5_0, D3D11)')).toBe(1); expect(guess('WebGPU nvidia blackwell')).toBe(1);
    expect(guess('ANGLE (NVIDIA, NVIDIA GeForce GTX 1660 Direct3D11)')).toBe(2); expect(guess('ANGLE (AMD, AMD Radeon RX 6600 Direct3D11)')).toBe(2); expect(guess('ANGLE (Apple, ANGLE Metal Renderer: Apple M2, Unspecified Version)')).toBe(2);
    expect(guess('ANGLE (AMD, AMD Radeon(TM) Graphics Direct3D11)')).toBe(AUTO_MEDIUM); expect(guess('ANGLE (Intel, Intel(R) Iris(R) Xe Graphics Direct3D11)')).toBe(AUTO_MEDIUM); expect(guess('')).toBe(AUTO_MEDIUM);
    expect(guess('ANGLE (Intel, Intel(R) UHD Graphics 620 Direct3D11)')).toBe(5); expect(guess('ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device))')).toBe(AUTO_TIERS.length - 1);
    expect(guess('WebGPU nvidia blackwell', { cores: 4 })).toBe(AUTO_MEDIUM); expect(guess('WebGPU nvidia blackwell', { pixels: 3840 * 2160 })).toBe(2);
  });
  it('remembers a level only for the graphics card it was found on, and ignores damaged notes', () => {
    const note = { device: 'a', tier: 1, scale: 1, tooHeavy: 0 };
    expect(recallAuto('a', () => JSON.stringify(note))).toEqual(note); expect(recallAuto('b', () => JSON.stringify(note))).toBeNull();
    for (const bad of [null, '', '{', '[]', JSON.stringify({ ...note, tier: 99 }), JSON.stringify({ ...note, scale: 'x' }), JSON.stringify({ ...note, tooHeavy: 1.5 })]) expect(recallAuto('a', () => bad)).toBeNull();
    expect(recallAuto('a', () => { throw new Error('storage is off'); })).toBeNull();
  });
  it('recovers WebGPU frame timing after a stalled completion and ignores late results',async()=>{
    let now=0;const ready:(()=>void)[]=[],timers:{task:()=>void;delay:number|undefined}[]=[];
    const load=new FrameLoad(()=>new Promise<void>(resolve=>ready.push(resolve)),null,()=>now,(task:()=>void,delay?:number)=>timers.push({task,delay}));
    const submit=()=>{for(let i=0;i<12;i++)load.submitted(now-3);};
    submit();expect(ready).toHaveLength(1);expect(timers[0]?.delay).toBe(120);
    now=121;timers.shift()!.task();expect(load.take()).toBe(121);
    submit();expect(ready).toHaveLength(2);
    ready[0]!();await Promise.resolve();expect(load.take()).toBeNull();
    now=129;ready[1]!();await Promise.resolve();expect(load.take()).toBe(8);
    now=250;timers.shift()!.task();expect(load.take()).toBeNull();
  });
  it('bounds unresolved GPU measurements when completion never returns',async()=>{
    let now=0;const ready:(()=>void)[]=[],timers:(()=>void)[]=[];
    const load=new FrameLoad(()=>new Promise<void>(resolve=>ready.push(resolve)),null,()=>now,task=>timers.push(task));
    const submit=()=>{for(let i=0;i<12;i++)load.submitted(now-3);};
    for(let i=0;i<20;i++){submit();now+=121;for(const run of timers.splice(0))run();load.take();}
    expect(ready).toHaveLength(2);
    ready[0]!();await Promise.resolve();expect(load.take()).toBeNull();
    submit();expect(ready).toHaveLength(3);
    now+=7;ready[2]!();await Promise.resolve();expect(load.take()).toBe(7);
  });
  it('does not break the frame loop if GPU completion is unavailable then recovers',async()=>{
    let now=0,calls=0;
    const load=new FrameLoad(()=>{calls++;if(calls===1)throw new Error('device lost');if(calls===2)return Promise.reject(new Error('unavailable'));return Promise.resolve();},null,()=>now,()=>{});
    for(let pass=0;pass<3;pass++){for(let i=0;i<12;i++)expect(()=>load.submitted(now-4)).not.toThrow();await Promise.resolve();now+=1;}
    expect(calls).toBe(3);expect(load.take()).toBe(4);
  });
  it('times the busier of processor and graphics card on one frame in a dozen', async () => {
    let now = 0, finish = () => {}; const load = new FrameLoad(() => new Promise<void>(resolve => { finish = resolve; }), null, () => now);
    const frame = async (cpuMs: number, gpuMs: number) => { const started = now; now += cpuMs; finish = () => {}; load.submitted(started); now += gpuMs; finish(); await Promise.resolve(); await Promise.resolve(); };
    for (let i = 0; i < 11; i++) await frame(4, 9);
    expect(load.take()).toBeNull(); await frame(4, 9); expect(load.take()).toBe(9); expect(load.take()).toBeNull();
    for (let i = 0; i < 12; i++) await frame(7, 2);
    expect(load.take()).toBe(7);
  });
});

describe('Automatic on a weak computer', () => {
  /** A processor that needs `cpuMs` a frame at Medium (less at the lighter steps) and a graphics card that needs `gpuMs` at Medium's full resolution. */
  const weak = (q: AdaptiveQuality, cpuMs: number, gpuMs: number, simulation = 1) => {
    const cpuShare = [1.6, 1.4, 1.2, 1, 1, .7, .45], gpuShare = [6, 4, 2, 1, .8, .5, .25]; let t = 100;
    return (seconds: number, until: () => boolean = () => false) => {
      const end = t + seconds, from = t;
      while (t < end && !until()) {
        const cpu = cpuMs * cpuShare[q.tier]!, gpu = gpuMs * gpuShare[q.tier]! * q.scale ** 2, frame = Math.max(1000 / 60, cpu, gpu);
        t += frame / 1000; q.sample(frame, t, 60, Math.max(cpu, gpu), { busy: Math.min(1, cpu / frame), rate: Math.min(1, simulation / cpuShare[q.tier]!) });
      }
      return t - from;
    };
  };
  const last = AUTO_TIERS.length - 1;
  it('drops to the step that fits within seconds when the processor is the slow part, without blurring the picture first', () => {
    const slow = new AdaptiveQuality(), took = weak(slow, 80, 5)(30, () => slow.tier === last);
    expect(slow.tier).toBe(last); expect(took).toBeLessThan(5); expect(slow.scale).toBe(1);
    // Half as slow: Low is enough, and it stays there rather than going up and down.
    const less = new AdaptiveQuality(), run = weak(less, 23, 5); run(8);
    expect(AUTO_TIERS[less.tier]!.trees).toBe(QUALITY.Low.trees); let changes = 0, before = less.tier;
    for (let i = 0; i < 300; i++) { run(1); if (less.tier !== before) { changes++; before = less.tier; } }
    expect(changes).toBeLessThanOrEqual(4); expect(less.scale).toBe(1);
  });
  it('keeps the picture of a computer that only falls short of a fast screen', () => {
    const q = new AdaptiveQuality(); let t = 0; for (let i = 0; i < 6000; i++) { t += .0125; q.sample(12.5, t, 144, 12, { busy: .95, rate: 1 }); }
    expect(q.tier).toBe(AUTO_MEDIUM);
  });
  /** Ten minutes on a 144 Hz screen that shows whole refreshes only. `card` is the graphics card's time at Extreme, `own` the page's. */
  const fastScreen = (own: number, card: number) => {
    const q = new AdaptiveQuality(), load = [5.2, 3.6, 2.3, 1.35, 1.1, .75, .45], refresh = 1000 / 144; q.startAt({ startTier: 1, bestTier: 0 });
    let t = 0, seed = 1, changes = 0, was = '', late = 0; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
    while (t < 600) {
      const c = own * (.75 + .25 * load[q.tier]! / 5.2) * (.9 + .2 * rnd()), g = card * load[q.tier]! / 5.2 * q.scale ** 2 * (.9 + .2 * rnd()), frame = Math.ceil(Math.max(c, g) / refresh) * refresh;
      t += frame / 1000; if (t > 300) late++; q.sample(frame, t, 144, Math.max(c, g), { busy: c / frame, rate: 1 });
      const now = `${q.tier}/${q.scale}`; if (now !== was) changes++; was = now;
    }
    return { fps: late / 300, changes: changes - 1, tier: q.tier };
  };
  it('holds one picture on a fast screen when the processor is too slow for its frame rate', () => {
    // It used to try another level or resolution every minute or so, and take it back.
    for (const own of [12, 14, 20]) expect(fastScreen(own, 5)).toMatchObject({ changes: 0, tier: 1 });
    expect(fastScreen(9, 5).changes).toBeLessThan(18);
  });
  it('still gives features up for a frame rate over sixty where the graphics card is what holds it back', () => {
    for (const card of [14, 24]) { const got = fastScreen(5, card); expect(got.fps).toBeGreaterThan(143); expect(got.changes).toBe(1); }
    expect(fastScreen(4, 4)).toMatchObject({ tier: 0 });
  });
  it('drops when the drive runs in slow motion though the pictures come fast enough, but not for one long frame', () => {
    const q = new AdaptiveQuality(); weak(q, 12, 5, .5)(25); expect(q.tier).toBe(last);
    const hitch = new AdaptiveQuality(); let t = 0;
    for (let i = 0; i < 60 * 60; i++) { t += 1 / 60; hitch.sample(16.7, t, 60, null, { busy: .5, rate: i % 900 < 180 ? .9 : 1 }); }
    expect(hitch.tier).toBe(AUTO_MEDIUM);
  });
  it('gives a graphics card that is far behind the lowest resolution at once, and half of it only at the lightest step', () => {
    const q = new AdaptiveQuality(), run = weak(q, 5, 60); run(6); expect(q.scale).toBeLessThanOrEqual(.75);
    const slowest = new AdaptiveQuality(), drive = weak(slowest, 5, 300); drive(40); expect(slowest.tier).toBe(last); expect(slowest.scale).toBe(LAST_STEP_SCALE);
    for (let i = 0; i < 600; i++) { drive(1); expect(slowest.scale).toBeGreaterThanOrEqual(slowest.tier === last ? LAST_STEP_SCALE : .75); }
  });
  it('gets everything back when the computer has room again', () => {
    const q = new AdaptiveQuality(); weak(q, 80, 60)(30); expect(q.tier).toBe(last);
    let t = 200; for (let i = 0; i < 60 * 900; i++) { t += 1 / 60; q.sample(16.7, t, 60, 3, { busy: .2, rate: 1 }); }
    expect(q.scale).toBe(1); expect(q.tier).toBeLessThanOrEqual(AUTO_MEDIUM);
  });
  it('starts lighter where the processor is small', () => {
    expect(guessTier({ graphics: 'AMD Radeon(TM) Graphics', cores: 4 })).toBe(5); expect(guessTier({ graphics: 'AMD Radeon(TM) Graphics', cores: 8 })).toBe(AUTO_MEDIUM);
    expect(guessTier({ graphics: 'NVIDIA GeForce RTX 3060', cores: 4 })).toBe(AUTO_MEDIUM);
  });
  it('measures how much of the time the page works', () => {
    const busy = new ProcessorBusy(); busy.add(50); expect(busy.take(1000)).toBe(0); busy.add(30); busy.add(30); expect(busy.take(1100)).toBeCloseTo(.6); expect(busy.take(1200)).toBe(0); busy.add(500); expect(busy.take(1300)).toBe(1);
  });
});
