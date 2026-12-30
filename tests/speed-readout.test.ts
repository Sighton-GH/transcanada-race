import { afterEach, describe, expect, it, vi } from 'vitest';
import { Window } from 'happy-dom';
import { keepFrames, KEPT_FRAMES, showSpeedReadout, speedLines, summariseSpeed, type FrameSample, type SpeedDiagnostics } from '../src/ui/speed-readout';

const run = (count: number, gapMs: number, parts: Partial<FrameSample> = {}, from = 0): FrameSample[] => Array.from({ length: count }, (_, i) => ({ atMs: from + i * gapMs, mode: 'driving', clockMs: 2, updateMs: .5, audioMs: .3, drawMs: 4, hudMs: .2, totalMs: 5, ...parts }));
const diagnostics = (frameTrace: readonly FrameSample[]): SpeedDiagnostics => ({ mode: 'driving', frameTrace, physicalRivals: ['a', 'b'], traffic: 4, render: { api: 'WebGPU', width: 1920, height: 1080, scale: .67, drawCalls: 570, activeMeshes: 380, autoTier: 0, upscaling: true } });

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('G16 speed readout', () => {
  it('tells a busy processor from a busy graphics card', () => {
    expect(summariseSpeed(run(120, 16.6))!.limit).toBe('none');
    expect(summariseSpeed(run(120, 33))!.limit).toBe('graphics card');
    const busy = summariseSpeed(run(120, 33, { clockMs: 10, drawMs: 16 }))!;
    expect(busy.limit).toBe('processor');
    expect([busy.drivingMs, busy.pictureMs, busy.otherMs]).toEqual([10, 16.5, .5]);
    expect(busy.fps).toBeCloseTo(30.3, 1);
  });
  it('names the frame rate limit when that is what holds the frames back', () => {
    const limited = summariseSpeed(run(120, 1000 / 55), { fps: 55, limited: true })!;
    expect(limited.limit).toBe('frame rate limit');
    expect(speedLines(limited, diagnostics([]))[1]).toBe('Held back by: the frame rate limit in Settings');
    expect(summariseSpeed(run(120, 33), { fps: 55, limited: true })!.limit).toBe('graphics card');
    expect(summariseSpeed(run(120, 13.3), { fps: 60, limited: false })!.limit).toBe('none');
  });
  it('adds callbacks that drew nothing to the next frame, and ignores pauses', () => {
    // A 120 Hz screen drawing at 60: every other callback only runs the driving.
    const frames = run(240, 8.3).map((frame, i) => i % 2 ? { ...frame, drawMs: 0 } : frame), summary = summariseSpeed(frames)!;
    expect(summary.frameMs).toBeCloseTo(16.6, 5);
    expect(summary.drivingMs).toBe(4);
    const paused = summariseSpeed([...run(60, 16.6), ...run(60, 16.6, {}, 20_000)])!;
    expect(paused.slowFrameMs).toBeCloseTo(16.6, 5);
    expect(summariseSpeed(run(10, 16.6))).toBeNull();
  });
  it('keeps each frame once, driving only, and no more than it needs', () => {
    let kept = keepFrames([], run(64, 16));
    kept = keepFrames(kept, run(64, 16, {}, 32 * 16));
    expect(kept.map(frame => frame.atMs)).toEqual(run(96, 16).map(frame => frame.atMs));
    expect(keepFrames([], run(20, 16, { mode: 'menu' }))).toEqual([]);
    expect(keepFrames(kept, run(2000, 16, {}, 1e6))).toHaveLength(KEPT_FRAMES);
  });
  it('writes what a player can read out', () => {
    const lines = speedLines(summariseSpeed(run(120, 33)), diagnostics([]));
    expect(lines).toEqual(['30 frames a second (33.0 ms, slowest 1 in 100: 33.0 ms)', 'Held back by: the graphics card', 'Processor: driving 2.0 ms, picture 4.5 ms, other 0.5 ms',
      'Picture: 1920 x 1080, scale 0.67 with FSR, Auto step 0', 'WebGPU, 570 draws, 380 meshes in view', 'Cars near you: 2 rivals, 4 in traffic']);
    expect(speedLines(null, diagnostics([]))).toEqual(['Start driving to measure speed.']);
  });
  it('covers no menu or dialog: it moves to a free corner, and hides when there is none', () => {
    vi.useFakeTimers(); const window = new Window(); vi.stubGlobal('document', window.document);
    const rect = (left: number, top: number, right: number, bottom: number) => ({ left, top, right, bottom, width: right - left, height: bottom - top }) as never;
    const dialog = window.document.createElement('div'); dialog.className = 'dialog'; let wide = 700; dialog.getBoundingClientRect = () => rect(0, 0, wide, 900);
    const close = showSpeedReadout(() => diagnostics(run(64, 33))), box = window.document.querySelector('#speed-readout') as unknown as HTMLElement;
    box.getBoundingClientRect = () => { const x = box.style.left === 'auto' ? 1600 - 12 - 400 : 12, y = box.style.top === 'auto' ? 900 - 12 - 120 : 12; return rect(x, y, x + 400, y + 120); };
    vi.advanceTimersByTime(500); expect([box.style.left, box.style.top, box.style.visibility]).toEqual(['12px', '12px', 'visible']);
    window.document.body.append(dialog); vi.advanceTimersByTime(500); expect([box.style.left, box.style.right, box.style.visibility]).toEqual(['auto', '12px', 'visible']);
    wide = 1500; vi.advanceTimersByTime(500); expect(box.style.visibility).toBe('hidden');
    dialog.remove(); vi.advanceTimersByTime(500); expect([box.style.left, box.style.visibility]).toEqual(['12px', 'visible']); close();
  });
  it('appears, follows the game and goes away', () => {
    vi.useFakeTimers();
    const window = new Window(); vi.stubGlobal('document', window.document);
    const game: { trace?: FrameSample[] } = {};
    const close = showSpeedReadout(() => game.trace && diagnostics(game.trace)), box = () => window.document.querySelector('#speed-readout');
    expect(box()!.querySelector('pre')!.textContent).toBe('');
    game.trace = run(64, 33); vi.advanceTimersByTime(500);
    expect(box()!.querySelector('pre')!.textContent).toContain('30 frames a second');
    close(); expect(box()).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });
});
