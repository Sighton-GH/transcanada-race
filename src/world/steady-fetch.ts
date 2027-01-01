/**
 * Downloads that end: a connection that stops sending is given up after a while instead of being waited for,
 * and a passing failure (the network, the server, that limit) is tried again.
 */
import { isPassingFailure } from './national-streaming';

// Keep the bounded downloader usable from small workers without loading the national route stack.
export { STALL_MS, stallLimited } from './stall-limited';

/** Pauses before each further try. */
export const RETRY_DELAYS_MS: readonly number[] = [1000, 4000];

/** Runs a load again after a passing failure, a few times. */
export async function withRetries<T>(load: () => Promise<T>, delaysMs: readonly number[] = RETRY_DELAYS_MS): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try { return await load(); } catch (error) {
      if (attempt >= delaysMs.length || !isPassingFailure(error)) throw error;
      await new Promise(resolve => setTimeout(resolve, delaysMs[attempt]));
    }
  }
}

/** A stretch of scenery that the road does not wait for: null when it has not come after `ms` (or fails), and the road goes on without it. */
export async function withoutWaiting<T>(load: Promise<T>, ms: number): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try { return await Promise.race([load, new Promise<null>(resolve => { timer = setTimeout(() => resolve(null), ms); })]); }
  finally { clearTimeout(timer); }
}
