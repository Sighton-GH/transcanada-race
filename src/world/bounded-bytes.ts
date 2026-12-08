function positiveInteger(value: unknown): value is number { return typeof value === 'number' && Number.isSafeInteger(value) && value > 0; }
function cancelled(signal?: AbortSignal): void { if (signal?.aborted) throw new DOMException('Package load cancelled', 'AbortError'); }
/** Bounded at the stream boundary, before JSON parsing or gzip expansion can retain excess bytes. */
export async function readBoundedBytes(stream: ReadableStream<Uint8Array>, expectedBytes: number, signal?: AbortSignal): Promise<Uint8Array<ArrayBuffer>> {
  if (!positiveInteger(expectedBytes)) throw new Error('Invalid stream byte bound');
  cancelled(signal);
  const reader = stream.getReader(), output = new Uint8Array(expectedBytes);
  const abort = () => { void reader.cancel('Package load cancelled').catch(() => undefined); };
  signal?.addEventListener('abort', abort, { once: true });
  let offset = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      cancelled(signal);
      if (done) break;
      if (offset + value.byteLength > expectedBytes) throw new Error('Package exceeds declared bytes (byte bound exceeded)');
      output.set(value, offset); offset += value.byteLength;
    }
    if (offset === 0) throw new Error('Package response body is empty (byte count mismatch)');
    if (offset !== expectedBytes) throw new Error('Package truncated (byte count mismatch)');
    return output;
  } catch (error) {
    void reader.cancel(error).catch(() => undefined);
    throw error;
  } finally {
    signal?.removeEventListener('abort', abort); reader.releaseLock();
  }
}
