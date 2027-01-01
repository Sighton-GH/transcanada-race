/**
 * Downloads that end: a connection that stops sending is given up after a while instead of being waited for,
 * and a passing failure (the network, the server, that limit) is tried again.
 */
import { isPassingFailure } from './national-streaming';

/** Longest silence from the server, before its answer or in the middle of it. */
export const STALL_MS = 20_000;
/** Pauses before each further try. */
export const RETRY_DELAYS_MS: readonly number[] = [1000, 4000];

/** `fetcher`, given up with a TimeoutError once nothing has arrived for `stallMs`. A slow download that keeps coming is left alone. */
export function stallLimited(fetcher: typeof fetch, stallMs = STALL_MS): typeof fetch {
  return async (input, init) => {
    // A Request carries its own signal unless the caller supplied an override.
    const outer = init?.signal !== undefined ? init.signal : input instanceof Request ? input.signal : undefined;
    outer?.throwIfAborted();
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const stop = () => { clearTimeout(timer); outer?.removeEventListener('abort', cancelled); };
    const cancelled = () => { stop(); controller.abort(outer?.reason); };
    const alive = () => { clearTimeout(timer); timer = setTimeout(() => { stop(); controller.abort(new DOMException('The server stopped sending', 'TimeoutError')); }, stallMs); };
    outer?.addEventListener('abort', cancelled, { once: true });
    alive();
    try {
      // The race also covers a fetcher that does not listen to the signal.
      const silent = new Promise<never>((_, reject) => controller.signal.addEventListener('abort', () => reject(controller.signal.reason as Error), { once: true }));
      silent.catch(() => undefined);
      const response = await Promise.race([fetcher(input, { ...init, signal: controller.signal }), silent]);
      if (!response.body) { stop(); return response; }
      alive();
      const reader = response.body.getReader();
      const body = new ReadableStream<Uint8Array<ArrayBuffer>>({
        async pull(out) {
          try {
            const { done, value } = await Promise.race([reader.read(), silent]);
            if (done) { stop(); out.close(); return; }
            alive(); out.enqueue(value as Uint8Array<ArrayBuffer>);
          } catch (error) { stop(); void reader.cancel(error).catch(() => undefined); out.error(error); }
        },
        cancel(reason) { stop(); return reader.cancel(reason); },
      });
      return new Response(body, { status: response.status, statusText: response.statusText, headers: response.headers });
    } catch (error) { stop(); throw error; }
  };
}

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
