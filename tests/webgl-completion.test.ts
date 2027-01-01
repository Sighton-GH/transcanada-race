// Protocol/lifecycle tests with an explicit mock command stream; no GPU timing evidence.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { waitForWebGLCompletion } from '../src/render/webgl-completion';
beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'performance'] }));
afterEach(() => vi.useRealTimers());
function fixture() {
  const sync = {}, gl = {
    SYNC_GPU_COMMANDS_COMPLETE: 1, ALREADY_SIGNALED: 2, CONDITION_SATISFIED: 3, TIMEOUT_EXPIRED: 4, WAIT_FAILED: 5,
    RGBA: 0x1908, UNSIGNED_BYTE: 0x1401, PIXEL_PACK_BUFFER_BINDING: 0x88ed, READ_FRAMEBUFFER_BINDING: 0x8caa,
    drawingBufferWidth: 640, drawingBufferHeight: 360,
    isContextLost: vi.fn(() => false), fenceSync: vi.fn<() => object | null>(() => sync), flush: vi.fn(), deleteSync: vi.fn(), clientWaitSync: vi.fn(() => 2),
    getParameter: vi.fn<(parameter: number) => unknown>(() => null), readPixels: vi.fn<(...args: unknown[]) => void>(), bindBuffer: vi.fn(), bindFramebuffer: vi.fn(),
  };
  return { gl, sync, context: gl as unknown as WebGL2RenderingContext };
}
describe('paused WebGL command-stream completion', () => {
  it('yields a browser task before polling and waits through actual unsignaled responses', async () => {
    const h = fixture(); h.gl.clientWaitSync.mockReturnValueOnce(4).mockReturnValueOnce(4).mockReturnValueOnce(3);
    const pending = waitForWebGLCompletion(h.context);
    expect(h.gl.clientWaitSync).not.toHaveBeenCalled(); expect(h.gl.flush).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(8); expect(h.gl.clientWaitSync).toHaveBeenCalledTimes(2); expect(h.gl.deleteSync).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(4);
    expect(await pending).toEqual({ waitMs: 12, polls: 3, signal: 'condition-satisfied' });
    expect(h.gl.clientWaitSync).toHaveBeenLastCalledWith(h.sync, 0, 0); expect(h.gl.deleteSync).toHaveBeenCalledWith(h.sync);
    expect(h.gl.getParameter).not.toHaveBeenCalled(); expect(h.gl.readPixels).not.toHaveBeenCalled();
  });
  it.each(['failed', 'unknown', 'lost', 'lock', 'timeout'] as const)('cleans the fence and rejects a %s completion', async failure => {
    const h = fixture(); let valid = true;
    const pending = waitForWebGLCompletion(h.context, () => { if (!valid) throw new Error('lock lost'); }, 10);
    const observed = expect(pending).rejects.toThrow();
    if (failure === 'failed') h.gl.clientWaitSync.mockReturnValue(5);
    if (failure === 'unknown') h.gl.clientWaitSync.mockReturnValue(100);
    if (failure === 'lost') h.gl.isContextLost.mockReturnValue(true);
    if (failure === 'lock') valid = false;
    if (failure === 'timeout') h.gl.clientWaitSync.mockReturnValue(4);
    await vi.runAllTimersAsync(); await observed;
    expect(h.gl.deleteSync).toHaveBeenCalledExactlyOnceWith(h.sync);
    if (failure === 'timeout') expect(h.gl.readPixels).not.toHaveBeenCalled();
  });
  // The fallback readback is a diagnostic-only path now (nudge: true); these three tests keep proving its
  // mechanics for the profile action that asks for it. The default-off contract is covered in webgl-completion-nudge.test.ts.
  it('uses exactly one fallback readback after 250 ms yet still times out when never signaled', async () => {
    const h = fixture(); h.gl.clientWaitSync.mockReturnValue(4);
    const pending = waitForWebGLCompletion(h.context, () => {}, 300, { nudge: true });
    const observed = expect(pending).rejects.toThrow(/timed out/);
    await vi.runAllTimersAsync(); await observed;
    expect(h.gl.readPixels).toHaveBeenCalledExactlyOnceWith(0, 0, 1, 1, h.gl.RGBA, h.gl.UNSIGNED_BYTE, expect.any(Uint8Array));
    expect(h.gl.clientWaitSync.mock.calls.length).toBeGreaterThan(63);
    expect(h.gl.deleteSync).toHaveBeenCalledExactlyOnceWith(h.sync);
  });
  it('accepts a real fence signal only after the fallback readback', async () => {
    const h = fixture(), events: string[] = [];
    h.gl.clientWaitSync.mockImplementation(() => {
      events.push('poll');
      return h.gl.readPixels.mock.calls.length === 0 ? 4 : 3;
    });
    h.gl.readPixels.mockImplementation(() => { events.push('readback'); });
    const pending = waitForWebGLCompletion(h.context, () => {}, 1000, { nudge: true });
    await vi.runAllTimersAsync();
    expect(await pending).toEqual({ waitMs: 256, polls: 64, signal: 'condition-satisfied' });
    expect(events.filter(event => event === 'readback')).toHaveLength(1);
    expect(events[events.length - 2]).toBe('readback'); expect(events[events.length - 1]).toBe('poll');
    expect(h.gl.deleteSync).toHaveBeenCalledExactlyOnceWith(h.sync);
  });
  it('takes drawing that was finished during a readback longer than the limit as finished', async () => {
    const h = fixture(); let now = 0; vi.spyOn(performance, 'now').mockImplementation(() => now);
    h.gl.clientWaitSync.mockImplementation(() => { now += 300; return h.gl.readPixels.mock.calls.length ? 3 : 4; });
    // The page stands still in the readback until a slow graphics card has drawn everything.
    h.gl.readPixels.mockImplementation(() => { now += 14_000; });
    const pending = waitForWebGLCompletion(h.context, () => {}, 10000, { nudge: true }); await vi.runAllTimersAsync();
    expect(await pending).toMatchObject({ polls: 2, signal: 'condition-satisfied' }); expect(h.gl.deleteSync).toHaveBeenCalledExactlyOnceWith(h.sync);
  });
  it.each(['pack buffer', 'read framebuffer'] as const)('leaves a bound %s untouched and does not read back', async binding => {
    const h = fixture(), bound = {}; h.gl.clientWaitSync.mockReturnValue(4);
    h.gl.getParameter.mockImplementation(parameter =>
      (binding === 'pack buffer' && parameter === h.gl.PIXEL_PACK_BUFFER_BINDING) ||
      (binding === 'read framebuffer' && parameter === h.gl.READ_FRAMEBUFFER_BINDING) ? bound : null);
    const pending = waitForWebGLCompletion(h.context, () => {}, 300);
    const observed = expect(pending).rejects.toThrow(/timed out/);
    await vi.runAllTimersAsync(); await observed;
    expect(h.gl.readPixels).not.toHaveBeenCalled();
    expect(h.gl.bindBuffer).not.toHaveBeenCalled(); expect(h.gl.bindFramebuffer).not.toHaveBeenCalled();
    expect(h.gl.deleteSync).toHaveBeenCalledExactlyOnceWith(h.sync);
  });
  it('does not use the fallback for an empty drawing buffer', async () => {
    const h = fixture(); h.gl.drawingBufferWidth = 0; h.gl.clientWaitSync.mockReturnValue(4);
    const pending = waitForWebGLCompletion(h.context, () => {}, 300);
    const observed = expect(pending).rejects.toThrow(/timed out/);
    await vi.runAllTimersAsync(); await observed;
    expect(h.gl.readPixels).not.toHaveBeenCalled();
    expect(h.gl.deleteSync).toHaveBeenCalledExactlyOnceWith(h.sync);
  });
  it('does not accept a missing fence or an already lost context', async () => {
    const h = fixture(); h.gl.fenceSync.mockReturnValue(null);
    await expect(waitForWebGLCompletion(h.context)).rejects.toThrow(/create/); expect(h.gl.deleteSync).not.toHaveBeenCalled();
    h.gl.isContextLost.mockReturnValue(true);
    await expect(waitForWebGLCompletion(h.context)).rejects.toThrow(/lost/); expect(h.gl.fenceSync).toHaveBeenCalledOnce();
  });
});
