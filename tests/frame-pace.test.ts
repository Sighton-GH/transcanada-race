import { describe, expect, it } from 'vitest';
import { FramePace, refreshesPerFrame } from '../src/app/frame-pace';
import { AUTO_MEDIUM, AdaptiveQuality } from '../src/render/quality';

/** Plays animation callbacks of a screen for some seconds and returns the gaps between drawn frames once the pace has settled. */
function play(refreshHz: number, limitFps: number, options: { seconds?: number; stamp?: (ms: number) => number; pace?: FramePace; missed?: (i: number) => boolean; screenSize?: {width:number;height:number} } = {}) {
  const { seconds = 8, stamp = ms => ms, pace = new FramePace(), missed = () => false } = options, gaps: number[] = [];
  let last = 0, drawn = 0;
  for (let i = 1; i < seconds * refreshHz; i++) {
    if (missed(i)) continue;
    const now = stamp(1e5 + i * 1000 / refreshHz);
    if (last) pace.observe(now - last, options.screenSize); last = now;
    if (!pace.due(now - drawn, limitFps)) continue;
    if (drawn && i > 2 * refreshHz) gaps.push(now - drawn); drawn = now;
  }
  return { gaps, pace, fps: 1000 * gaps.length / gaps.reduce((sum, gap) => sum + gap, 0) };
}

describe('G16 frame rate limit', () => {
  it.each([
    // The default limit of 60 on common screens.
    [48, 60, 48], [50, 60, 50], [60, 60, 60], [72, 60, 72], [75, 60, 75], [85, 60, 85], [90, 60, 90], [100, 60, 100], [120, 60, 60], [144, 60, 72], [165, 60, 55], [180, 60, 60], [240, 60, 60], [360, 60, 60],
    [60, 30, 30], [75, 30, 37.5], [90, 30, 30], [120, 30, 30], [144, 30, 28.8],
    [60, 120, 60], [75, 120, 75], [120, 120, 120], [144, 120, 144], [165, 120, 165], [240, 120, 120],
    [60, 144, 60], [120, 144, 120], [144, 144, 144], [165, 144, 165], [240, 144, 120],
    [60, 0, 60], [75, 0, 75], [144, 0, 144], [240, 0, 240],
  ])('a %i Hz screen with a limit of %i draws %d evenly spaced frames a second', (refreshHz, limit, fps) => {
    const drive = play(refreshHz, limit);
    expect(drive.fps).toBeCloseTo(fps, 1);
    expect(Math.max(...drive.gaps) - Math.min(...drive.gaps)).toBeLessThan(.01);
  });
  it('never falls far below the limit or the screen on any refresh rate', () => {
    for (let hz = 48; hz <= 360; hz++) for (const limit of [30, 60, 120, 144]) {
      const fps = hz / refreshesPerFrame(hz, limit);
      expect(fps, `${hz} Hz, limit ${limit}`).toBeGreaterThanOrEqual(Math.min(hz, limit * .9, 100) - 1e-9);
      expect(fps, `${hz} Hz, limit ${limit}`).toBeLessThan(limit * 1.8);
    }
  });
  it('keeps its pace with times rounded to a millisecond and with refreshes missed now and then', () => {
    for (const [hz, limit, fps] of [[75, 60, 75], [144, 60, 72], [165, 60, 55], [120, 60, 60]] as const) {
      expect(play(hz, limit, { stamp: Math.round }).fps).toBeCloseTo(fps, 0);
      expect(play(hz, limit, { missed: i => i % 37 === 0 }).fps).toBeGreaterThan(fps * .96);
    }
  });
  it('follows the window to another screen', () => {
    const { pace } = play(144, 60);
    expect(play(75, 60, { pace }).fps).toBeCloseTo(75, 1);
    expect(play(120, 60, { pace }).fps).toBeCloseTo(60, 1);
  });
  it('re-measures a changed screen geometry but does not infer a screen change from slower callbacks alone', () => {
    const first={width:2560,height:1440},second={width:1920,height:1080};
    const {pace}=play(144,144,{screenSize:first});
    expect(pace.wantedFps(144)).toBeCloseTo(144,1);
    // A busy computer on the same screen must still try for the actual faster refresh.
    play(60,144,{pace,screenSize:first});expect(pace.wantedFps(144)).toBeCloseTo(144,1);
    // A measured change in display geometry allows a fresh estimate; no slower-callback heuristic.
    play(60,144,{pace,screenSize:second});expect(pace.wantedFps(144)).toBeCloseTo(60,1);
    play(144,144,{pace,screenSize:first});expect(pace.wantedFps(144)).toBeCloseTo(144,1);
  });
  it('says what holds the frame rate, and does not take a slow computer for a slow screen', () => {
    expect(play(75, 60).pace.limits(60)).toBe(false); expect(play(75, 60).pace.wantedFps(60)).toBe(60);
    expect(play(120, 60).pace.limits(60)).toBe(true); expect(play(165, 60).pace.wantedFps(60)).toBeCloseTo(55, 1);
    // A limit the screen cannot reach.
    expect(play(75, 144).pace.wantedFps(144)).toBeCloseTo(75, 1);
    // A fast screen whose computer then manages every third refresh, and one that was slow from the start.
    const { pace } = play(75, 60); play(25, 60, { pace });
    expect(pace.wantedFps(60)).toBe(60); expect(play(25, 60).pace.wantedFps(60)).toBe(50);
  });
});

describe('G16 Auto quality under a frame rate limit', () => {
  const settle = (refreshHz: number, limit: number) => {
    const { pace, gaps } = play(refreshHz, limit), auto = new AdaptiveQuality();
    let nowS = 0; for (let i = 0; i < 3000; i++) { const gap = gaps[i % gaps.length]!; nowS += gap / 1000; auto.sample(gap, nowS, pace.wantedFps(limit)); }
    return { scale: auto.scale, tier: auto.tier };
  };
  it('keeps the full picture on a computer that draws every frame the limit and the screen allow', () => {
    for (const hz of [50, 60, 72, 75, 90, 100, 120, 144, 165, 240]) for (const limit of [30, 60, 120, 144, 0]) expect(settle(hz, limit), `${hz} Hz, limit ${limit}`).toEqual({ scale: 1, tier: AUTO_MEDIUM });
  });
  it('still gives resolution up when the computer is slow', () => {
    const { pace } = play(75, 60), auto = new AdaptiveQuality();
    for (let nowS = 0; nowS < 6; nowS += .04) auto.sample(40, nowS, pace.wantedFps(60));
    expect(auto.scale).toBeLessThan(1);
  });
});
