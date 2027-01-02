import {describe,it,expect} from 'vitest';
import {waitForWebGLCompletion} from '../src/render/webgl-completion';
/**
 * The one-pixel readback nudge in the completion wait exists for command streams whose fence never signals.
 * On a software renderer it makes the page wait out the whole drain inside a single call: measured at 16.4 s
 * on SwiftShader at Medium, at drive start. A caller that has already seen a slow card must be able to say no.
 */
function fakeGl(neverSignals: boolean, signalAfterMs = 300) {
  const calls: string[] = []; const t0 = performance.now();
  const gl = {
    SYNC_GPU_COMMANDS_COMPLETE: 1, ALREADY_SIGNALED: 2, CONDITION_SATISFIED: 3, TIMEOUT_EXPIRED: 4, WAIT_FAILED: 5,
    RGBA: 6, UNSIGNED_BYTE: 7, PIXEL_PACK_BUFFER_BINDING: 8, READ_FRAMEBUFFER_BINDING: 9,
    drawingBufferWidth: 640, drawingBufferHeight: 360,
    fenceSync: () => ({ sync: true }), deleteSync: () => {}, flush: () => {},
    clientWaitSync: () => { calls.push('clientWaitSync'); return neverSignals || performance.now() - t0 < signalAfterMs ? 4 : 3; },
    isContextLost: () => false,
    getParameter: () => null,
    readPixels: () => { calls.push('readPixels'); },
  };
  return { gl: gl as unknown as WebGL2RenderingContext, calls };
}
describe('completion fence nudge',()=>{
  it('waits for the fence without ever reading back, which is what held the page for seconds',async()=>{
    const { gl, calls } = fakeGl(false);
    const out = await waitForWebGLCompletion(gl, () => {}, 5000);
    expect(out.signal).toBe('condition-satisfied');
    expect(calls.filter(c => c === 'readPixels').length).toBe(0);
  });
  it('still nudges when a diagnostic action asks for it',async()=>{
    const { gl, calls } = fakeGl(false);
    const out = await waitForWebGLCompletion(gl, () => {}, 5000, { nudge: true });
    expect(out.signal).toBe('condition-satisfied');
    expect(calls.filter(c => c === 'readPixels').length).toBe(1);
  });
  it('gives up rather than hanging when the fence never signals',async()=>{
    const { gl } = fakeGl(true);
    await expect(waitForWebGLCompletion(gl, () => {}, 60)).rejects.toThrow(/timed out/);
  });
  it('lets a caller that can carry on take the timeout instead of an error',async()=>{
    const { gl } = fakeGl(true);
    const out = await waitForWebGLCompletion(gl, () => {}, 60, { throwOnTimeout: false });
    expect(out.signal).toBe('timed-out');
    expect(out.waitMs).toBeGreaterThanOrEqual(60);
  });
});
