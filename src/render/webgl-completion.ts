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
  let polls = 0;
  try {
    gl.flush();
    for (;;) {
      // A WebGL sync cannot become signaled in the task that created it. A
      // microtask-only loop would therefore never observe completion.
      await new Promise<void>(resolve => setTimeout(resolve, 4));
      assertValid();
      if (gl.isContextLost()) throw new Error('WebGL context was lost while awaiting rendering completion.');
      if (performance.now() - start > timeoutMs) throw new Error('WebGL rendering completion timed out.');
      const status = gl.clientWaitSync(sync, 0, 0); polls++;
      if (status === gl.ALREADY_SIGNALED || status === gl.CONDITION_SATISFIED) {
        return { waitMs: performance.now() - start, polls, signal: status === gl.ALREADY_SIGNALED ? 'already-signaled' : 'condition-satisfied' };
      }
      if (status === gl.WAIT_FAILED) throw new Error('WebGL rendering completion fence failed.');
      if (status !== gl.TIMEOUT_EXPIRED) throw new Error('WebGL returned an unknown completion fence status.');
    }
  } finally { gl.deleteSync(sync); }
}
