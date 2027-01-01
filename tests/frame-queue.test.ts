// Explicit mock command stream: these are protocol checks, not GPU benchmarks.
import { describe, expect, it, vi } from 'vitest';
import { MAX_FRAMES_IN_FLIGHT, WebGLFrameQueue } from '../src/render/frame-queue';
function fixture(depth = 1) {
  let now = 0;
  const sync = {}, gl = { SYNC_GPU_COMMANDS_COMPLETE: 1, ALREADY_SIGNALED: 2, CONDITION_SATISFIED: 3, TIMEOUT_EXPIRED: 4, WAIT_FAILED: 5,
    isContextLost: vi.fn(() => false), fenceSync: vi.fn<() => object | null>(() => sync), flush: vi.fn(), deleteSync: vi.fn(), clientWaitSync: vi.fn(() => 4) };
  return { gl, sync, queue: new WebGLFrameQueue(gl as unknown as WebGL2RenderingContext, () => now, depth), time: (value: number) => { now = value; } };
}
describe('bounded cosmetic frame submission', () => {
  it('defers obsolete draws without blocking, then permits a fresh frame after a signaled fence', () => {
    const f = fixture(); expect(f.queue.canSubmit()).toBe(true); f.queue.submittedFrame();
    expect(f.gl.clientWaitSync).not.toHaveBeenCalled();
    for (let i = 1; i <= 6; i++) { f.time(i * 16); expect(f.queue.canSubmit()).toBe(false); }
    expect(f.gl.fenceSync).toHaveBeenCalledOnce(); expect(f.gl.clientWaitSync).toHaveBeenLastCalledWith(f.sync, 0, 0);
    expect(f.queue.diagnostics()).toMatchObject({ inFlight: 1, submitted: 1, deferred: 6 });
    f.time(112); f.gl.clientWaitSync.mockReturnValue(3); expect(f.queue.canSubmit()).toBe(true);
    expect(f.gl.deleteSync).toHaveBeenCalledExactlyOnceWith(f.sync); expect(f.queue.diagnostics().completedMs).toEqual([112]);
    f.queue.submittedFrame(); expect(f.queue.diagnostics().inFlight).toBe(1); expect(f.gl.flush).toHaveBeenCalledTimes(2);
  });
  it('rejects a second outstanding submission instead of growing the queue', () => {
    const f = fixture(); f.queue.submittedFrame(); expect(() => f.queue.submittedFrame()).toThrow(/before completion/);
    expect(f.gl.fenceSync).toHaveBeenCalledOnce(); f.queue.clear(); f.queue.clear(); expect(f.gl.deleteSync).toHaveBeenCalledOnce();
  });
  it.each(['lost', 'failed', 'unknown', 'timeout'] as const)('cleans up and reports %s completion', failure => {
    const f = fixture(); f.queue.submittedFrame();
    if (failure === 'lost') f.gl.isContextLost.mockReturnValue(true);
    if (failure === 'failed') f.gl.clientWaitSync.mockReturnValue(5);
    if (failure === 'unknown') f.gl.clientWaitSync.mockReturnValue(99);
    if (failure === 'timeout') f.time(10001);
    expect(() => f.queue.canSubmit()).toThrow(); expect(f.gl.deleteSync).toHaveBeenCalledExactlyOnceWith(f.sync); expect(f.queue.diagnostics().inFlight).toBe(0);
  });
  it('keeps two frames in flight by default, so the next frame is prepared while the GPU draws the last', () => {
    expect(MAX_FRAMES_IN_FLIGHT).toBe(2);
    let now = 0; const syncs: object[] = [];
    const gl = { SYNC_GPU_COMMANDS_COMPLETE: 1, ALREADY_SIGNALED: 2, CONDITION_SATISFIED: 3, TIMEOUT_EXPIRED: 4, WAIT_FAILED: 5,
      isContextLost: vi.fn(() => false), fenceSync: vi.fn(() => { const s = {}; syncs.push(s); return s; }), flush: vi.fn(), deleteSync: vi.fn(), clientWaitSync: vi.fn((_s: object) => 4) };
    const queue = new WebGLFrameQueue(gl as unknown as WebGL2RenderingContext, () => now);
    expect(queue.canSubmit()).toBe(true); queue.submittedFrame();
    now = 16; expect(queue.canSubmit()).toBe(true); queue.submittedFrame();
    now = 32; expect(queue.canSubmit()).toBe(false); expect(() => queue.submittedFrame()).toThrow(/before completion/);
    expect(queue.diagnostics()).toMatchObject({ inFlight: 2, depth: 2, submitted: 2, deferred: 1 });
    // Only the oldest has finished: it is retired and one new frame may go.
    gl.clientWaitSync.mockImplementation(s => s === syncs[0] ? 3 : 4);
    now = 40; expect(queue.canSubmit()).toBe(true); expect(gl.deleteSync).toHaveBeenCalledExactlyOnceWith(syncs[0]);
    expect(queue.diagnostics().completedMs).toEqual([40]); queue.submittedFrame();
    expect(queue.canSubmit()).toBe(false);
    // Both finish: both retire in order, and clearing afterwards releases nothing twice.
    gl.clientWaitSync.mockReturnValue(2); now = 60; expect(queue.canSubmit()).toBe(true);
    expect(queue.diagnostics()).toMatchObject({ inFlight: 0, completedMs: [40, 44, 20] });
    queue.clear(); expect(gl.deleteSync).toHaveBeenCalledTimes(3);
  });
  it('retires silent older fences immediately when a later fence has already signalled',()=>{
    let now=0;const syncs:object[]=[];
    const gl={SYNC_GPU_COMMANDS_COMPLETE:1,ALREADY_SIGNALED:2,CONDITION_SATISFIED:3,TIMEOUT_EXPIRED:4,WAIT_FAILED:5,isContextLost:()=>false,fenceSync:()=>{const s={};syncs.push(s);return s;},flush:vi.fn(),deleteSync:vi.fn(),clientWaitSync:vi.fn((s:object)=>s===syncs[1]?3:4)};
    const queue=new WebGLFrameQueue(gl as unknown as WebGL2RenderingContext,()=>now,2);
    queue.submittedFrame();now=16;queue.submittedFrame();
    now=32;expect(queue.canSubmit()).toBe(true);
    expect(queue.diagnostics()).toMatchObject({inFlight:0,overdue:0,completedMs:[32,16]});
    expect(gl.deleteSync.mock.calls.map(([s])=>s)).toEqual(syncs);
    expect(gl.clientWaitSync).toHaveBeenCalledExactlyOnceWith(syncs[1],0,0);
  });
  it('draws on after a fence that never signals, and reports the device lost only when nothing ever finishes', () => {
    let now = 0; const syncs: object[] = [], signalled = new Set<object>();
    const gl = { SYNC_GPU_COMMANDS_COMPLETE: 1, ALREADY_SIGNALED: 2, CONDITION_SATISFIED: 3, TIMEOUT_EXPIRED: 4, WAIT_FAILED: 5,
      isContextLost: () => false, fenceSync: () => { const s = {}; syncs.push(s); return s; }, flush: vi.fn(), deleteSync: vi.fn(), clientWaitSync: (s: object) => signalled.has(s) ? 3 : 4 };
    const queue = new WebGLFrameQueue(gl as unknown as WebGL2RenderingContext, () => now, 2);
    const draw = (at: number) => { now = at; if (!queue.canSubmit()) return false; queue.submittedFrame(); return true; };
    expect(draw(0)).toBe(true); expect(draw(16)).toBe(true); expect(draw(900)).toBe(false);
    // One second without a signal: one more frame goes, and only one.
    expect(draw(1020)).toBe(true); expect(draw(1036)).toBe(false); expect(draw(2500)).toBe(false);
    expect(queue.diagnostics()).toMatchObject({ overdue: 1, inFlight: 3 });
    // Its fence signals: the two silent frames before it are finished as well, and drawing is back to normal.
    signalled.add(syncs[2]!); expect(draw(2516)).toBe(true); expect(gl.deleteSync).toHaveBeenCalledTimes(3);
    expect(queue.diagnostics()).toMatchObject({ inFlight: 1, completedMs: [2516, 2500, 1496] });
    // Later silence starts its own count.
    let at = 2516; expect(() => { while (at < 30_000) { at += 500; draw(at); } }).toThrow(/did not complete/);
    expect(at).toBeGreaterThan(12_500); expect(at).toBeLessThan(13_100);
  });
  it.each([300, 700, 1600, 4500])('never hands a graphics card that needs %i ms a frame more than it can finish', frameMs => {
    // The card draws one frame after the other; a fence signals when its frame and all before it are drawn.
    let now = 0, busyUntil = 0; const doneAt = new Map<object, number>();
    const gl = { SYNC_GPU_COMMANDS_COMPLETE: 1, ALREADY_SIGNALED: 2, CONDITION_SATISFIED: 3, TIMEOUT_EXPIRED: 4, WAIT_FAILED: 5, isContextLost: () => false, flush: () => {}, deleteSync: () => {},
      fenceSync: () => { const s = {}; busyUntil = Math.max(busyUntil, now) + frameMs; doneAt.set(s, busyUntil); return s; }, clientWaitSync: (s: object) => now >= doneAt.get(s)! ? 3 : 4 };
    const queue = new WebGLFrameQueue(gl as unknown as WebGL2RenderingContext, () => now);
    let behindMs = 0;
    for (; now < 120_000; now += 16) { if (queue.canSubmit()) queue.submittedFrame(); behindMs = Math.max(behindMs, busyUntil - now); }
    expect(behindMs).toBeLessThanOrEqual(frameMs * 3); expect(queue.diagnostics().submitted).toBeGreaterThan(Math.floor(120_000 / (frameMs + 16)) - 2);
  });
  it('does not pretend a missing fence completed and bounds retained timings', () => {
    const f = fixture(); f.gl.fenceSync.mockReturnValueOnce(null); expect(() => f.queue.submittedFrame()).toThrow(/track/);
    f.gl.clientWaitSync.mockReturnValue(2);
    for (let i = 0; i < 150; i++) { f.time(i * 20); f.queue.submittedFrame(); f.time(i * 20 + 16); expect(f.queue.canSubmit()).toBe(true); }
    expect(f.queue.diagnostics().completedMs).toHaveLength(120); expect(f.queue.diagnostics().completedMs.every(t => t === 16)).toBe(true);
    const copy = f.queue.diagnostics().completedMs; copy.push(1000); expect(f.queue.diagnostics().completedMs).toHaveLength(120);
  });
});
