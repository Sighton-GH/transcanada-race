/** Bounded web downloads, independent of world and route loaders. */
/** Longest silence from the server, before its answer or in the middle of it. */
export const STALL_MS = 20_000;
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

