// Protocol/lifecycle tests with an explicit mock command stream; no GPU timing evidence.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { waitForWebGLCompletion } from '../src/render/webgl-completion';
beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'performance'] }));
afterEach(() => vi.useRealTimers());
function fixture() {
  const sync = {}, gl = {
    SYNC_GPU_COMMANDS_COMPLETE: 1, ALREADY_SIGNALED: 2, CONDITION_SATISFIED: 3, TIMEOUT_EXPIRED: 4, WAIT_FAILED: 5,
    isContextLost: vi.fn(() => false), fenceSync: vi.fn<() => object | null>(() => sync), flush: vi.fn(), deleteSync: vi.fn(), clientWaitSync: vi.fn(() => 2),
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
  });
  it('does not accept a missing fence or an already lost context', async () => {
    const h = fixture(); h.gl.fenceSync.mockReturnValue(null);
    await expect(waitForWebGLCompletion(h.context)).rejects.toThrow(/create/); expect(h.gl.deleteSync).not.toHaveBeenCalled();
    h.gl.isContextLost.mockReturnValue(true);
    await expect(waitForWebGLCompletion(h.context)).rejects.toThrow(/lost/); expect(h.gl.fenceSync).toHaveBeenCalledOnce();
  });
});
