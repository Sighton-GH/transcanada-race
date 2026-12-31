export interface WebGLCompletion {
  waitMs: number;
  polls: number;
  signal: 'already-signaled' | 'condition-satisfied';
}

/**
 * Await a real command-stream fence while yielding to the browser event loop.
 * Chromium implements WebGL finish() as a flush, so that call is not a reliable
 * completion barrier. Use this only for paused preparation and diagnostics,
 * never to block or pace the normal simulation/render loop.
 */
export async function waitForWebGLCompletion(
  gl: WebGL2RenderingContext,
  assertValid: () => void = () => {},
  timeoutMs = 10000,
): Promise<WebGLCompletion> {
  assertValid();
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) throw new Error('WebGL completion timeout must be positive.');
  if (gl.isContextLost()) throw new Error('WebGL context was lost before completion could be checked.');
  const start = performance.now(), sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
  if (!sync) throw new Error('WebGL could not create a rendering completion fence.');
  let polls = 0, readbackChecked = false;
  try {
    gl.flush();
    for (;;) {
      // A WebGL sync cannot become signaled in the task that created it. A
      // microtask-only loop would therefore never observe completion.
      await new Promise<void>(resolve => setTimeout(resolve, 4));
      assertValid();
      if (gl.isContextLost()) throw new Error('WebGL context was lost while awaiting rendering completion.');
      const status = gl.clientWaitSync(sync, 0, 0); polls++;
      if (status === gl.ALREADY_SIGNALED || status === gl.CONDITION_SATISFIED) {
        return { waitMs: performance.now() - start, polls, signal: status === gl.ALREADY_SIGNALED ? 'already-signaled' : 'condition-satisfied' };
      }
      if (status === gl.WAIT_FAILED) throw new Error('WebGL rendering completion fence failed.');
      if (status !== gl.TIMEOUT_EXPIRED) throw new Error('WebGL returned an unknown completion fence status.');
      // Only after the fence was asked: the readback below can hold the page past the limit while a slow graphics card finishes everything.
      if (performance.now() - start > timeoutMs) throw new Error('WebGL rendering completion timed out.');
      const fallbackElapsed = performance.now() - start;
      if (!readbackChecked && fallbackElapsed >= 250 && fallbackElapsed < timeoutMs) {
        readbackChecked = true;
        // Some ANGLE GL command streams can leave an otherwise valid fence
        // unsignaled after flush/clientWaitSync even when the presented drawing
        // is already complete. This paused-only path may use one tiny synchronous
        // readback to make such a driver reconcile the current drawing. The
        // readback is not completion evidence and its pixel value is ignored:
        // a later real fence signal remains mandatory, with the same validity,
        // context-loss and absolute-timeout errors. Because the read can block,
        // it must never be copied into the active frame queue. No bindings or
        // other GL state are changed, and the fallback is skipped when doing so
        // would read a custom framebuffer, a pixel-pack destination or an empty
        // drawing buffer.
        if (
          gl.drawingBufferWidth > 0 && gl.drawingBufferHeight > 0 &&
          gl.getParameter(gl.PIXEL_PACK_BUFFER_BINDING) === null &&
          gl.getParameter(gl.READ_FRAMEBUFFER_BINDING) === null
        ) {
          gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
        }
      }
    }
  } finally { gl.deleteSync(sync); }
}
