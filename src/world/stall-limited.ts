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
      const rejectLate = (response: Response) => {
        if (!controller.signal.aborted) return response;
        // The fetcher may deliver headers after the caller has already moved on.
        void response.body?.cancel(controller.signal.reason).catch(() => undefined);
        throw controller.signal.reason;
      };
      const fetched = fetcher(input, { ...init, signal: controller.signal }).then(rejectLate);
      const response = rejectLate(await Promise.race([fetched, silent]));
      if (!response.body) { stop(); return response; }
      alive();
      const reader = response.body.getReader();
      let finished = false;
      let abortReader: () => void;
      const finish = () => {
        finished = true; stop();
        controller.signal.removeEventListener('abort', abortReader);
      };
      const body = new ReadableStream<Uint8Array<ArrayBuffer>>({
        start(out) {
          abortReader = () => {
            if (finished) return;
            finish();
            // A buffered response may have no active pull when the deadline or
            // caller cancellation fires. Dispose it without waiting on a read.
            const reason = controller.signal.reason;
            void reader.cancel(reason).catch(() => undefined);
            out.error(reason);
          };
          controller.signal.addEventListener('abort', abortReader, { once: true });
        },
        async pull(out) {
          try {
            const { done, value } = await Promise.race([reader.read(), silent]);
            if (finished) return;
            if (done) { finish(); out.close(); return; }
            alive(); out.enqueue(value as Uint8Array<ArrayBuffer>);
          } catch (error) {
            if (finished) return;
            finish(); void reader.cancel(error).catch(() => undefined); out.error(error);
          }
        },
        cancel(reason) {
          if (finished) return;
          finish(); return reader.cancel(reason);
        },
      });
      return new Response(body, { status: response.status, statusText: response.statusText, headers: response.headers });
    } catch (error) { stop(); throw error; }
  };
}

