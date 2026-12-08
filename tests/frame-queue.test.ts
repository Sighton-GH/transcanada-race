// Explicit mock command stream: these are protocol checks, not GPU benchmarks.
import { describe, expect, it, vi } from 'vitest';
import { WebGLFrameQueue } from '../src/render/frame-queue';
function fixture() {
  let now = 0;
  const sync = {}, gl = { SYNC_GPU_COMMANDS_COMPLETE: 1, ALREADY_SIGNALED: 2, CONDITION_SATISFIED: 3, TIMEOUT_EXPIRED: 4, WAIT_FAILED: 5,
    isContextLost: vi.fn(() => false), fenceSync: vi.fn<() => object | null>(() => sync), flush: vi.fn(), deleteSync: vi.fn(), clientWaitSync: vi.fn(() => 4) };
  return { gl, sync, queue: new WebGLFrameQueue(gl as unknown as WebGL2RenderingContext, () => now), time: (value: number) => { now = value; } };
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
  it('does not pretend a missing fence completed and bounds retained timings', () => {
    const f = fixture(); f.gl.fenceSync.mockReturnValueOnce(null); expect(() => f.queue.submittedFrame()).toThrow(/track/);
    f.gl.clientWaitSync.mockReturnValue(2);
    for (let i = 0; i < 150; i++) { f.time(i * 20); f.queue.submittedFrame(); f.time(i * 20 + 16); expect(f.queue.canSubmit()).toBe(true); }
    expect(f.queue.diagnostics().completedMs).toHaveLength(120); expect(f.queue.diagnostics().completedMs.every(t => t === 16)).toBe(true);
    const copy = f.queue.diagnostics().completedMs; copy.push(1000); expect(f.queue.diagnostics().completedMs).toHaveLength(120);
  });
});
