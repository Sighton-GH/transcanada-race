import { importReplay, MAX_REPLAY_BYTES, type ReplayData } from './replay';

// TCRR / container version1 / gzip codec1 / two lengths / SHA-256 / gzip data.
// All integer fields are big-endian. JSON replay schema version remains1.
const MAGIC = [84, 67, 82, 82] as const;
const HEADER_BYTES = 48;
export const MAX_REPLAY_FILE_BYTES = MAX_REPLAY_BYTES + HEADER_BYTES + 65536;

async function boundedBytes(stream: ReadableStream<Uint8Array>, limit: number): Promise<Uint8Array<ArrayBuffer>> {
  const reader = stream.getReader(), chunks: Uint8Array[] = []; let length = 0;
  try {
    for (;;) {
      const result = await reader.read(); if (result.done) break;
      if (length + result.value.byteLength > limit) { await reader.cancel('Replay size limit exceeded'); throw new Error('Replay expands beyond its supported size.'); }
      length += result.value.byteLength; chunks.push(result.value);
    }
  } finally { reader.releaseLock(); }
  const bytes = new Uint8Array(length); let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return bytes;
}

/** Uses the standard browser gzip stream; no service or paid dependency. */
export async function encodeReplayFile(data: ReplayData): Promise<Uint8Array<ArrayBuffer>> {
  const text = JSON.stringify(data);
  importReplay(text, data.datasetId, data.routeHash);
  if (typeof CompressionStream === 'undefined') throw new Error('This browser cannot create compressed replay files.');
  const raw = new TextEncoder().encode(text);
  const compressed = await boundedBytes(new Blob([raw]).stream().pipeThrough(new CompressionStream('gzip')), MAX_REPLAY_FILE_BYTES - HEADER_BYTES);
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', raw));
  const file = new Uint8Array(HEADER_BYTES + compressed.byteLength), header = new DataView(file.buffer);
  file.set(MAGIC); header.setUint16(4, 1); header.setUint16(6, 1); header.setUint32(8, raw.byteLength); header.setUint32(12, compressed.byteLength);
  file.set(digest, 16); file.set(compressed, HEADER_BYTES); return file;
}

/** Stop expansion at the declared bounded length before parsing any scene.
 * Legacy v1 JSON remains readable; compressed versions/codecs fail explicitly.
 */
export async function decodeReplayFile(input: ArrayBuffer | Uint8Array, datasetId: string, routeHash: string, olderHashes: readonly string[] = []): Promise<ReplayData> {
  if (input.byteLength > MAX_REPLAY_FILE_BYTES) throw new Error('Replay file exceeds the supported size.');
  const file = new Uint8Array(input instanceof Uint8Array ? input : new Uint8Array(input));
  const decoder = new TextDecoder('utf-8', { fatal: true });
  if (!MAGIC.every((value, index) => file[index] === value)) {
    if (file.byteLength > MAX_REPLAY_BYTES) throw new Error('Replay exceeds supported storage size');
    let text: string;
    try { text = decoder.decode(file); JSON.parse(text); } catch { throw new Error('This is not a supported replay file.'); }
    return importReplay(text, datasetId, routeHash, olderHashes);
  }
  if (file.byteLength < HEADER_BYTES) throw new Error('Replay file is truncated.');
  const header = new DataView(file.buffer);
  if (header.getUint16(4) !== 1) throw new Error('Unsupported replay container version.');
  if (header.getUint16(6) !== 1) throw new Error('Unsupported replay compression format.');
  const expandedLength = header.getUint32(8), compressedLength = header.getUint32(12);
  if (!expandedLength || expandedLength > MAX_REPLAY_BYTES) throw new Error('Replay expands beyond its supported size.');
  if (!compressedLength || compressedLength !== file.byteLength - HEADER_BYTES) throw new Error('Replay file is truncated or has unexpected trailing data.');
  if (typeof DecompressionStream === 'undefined') throw new Error('This browser cannot open compressed replay files. Import a JSON replay instead.');
  let raw: Uint8Array<ArrayBuffer>;
  try { raw = await boundedBytes(new Blob([file.subarray(HEADER_BYTES)]).stream().pipeThrough(new DecompressionStream('gzip')), expandedLength); }
  catch (error) { if (error instanceof Error && error.message.includes('supported size')) throw error; throw new Error('Replay compressed data is damaged.'); }
  if (raw.byteLength !== expandedLength) throw new Error('Replay length does not match its integrity header.');
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', raw));
  if (!digest.every((value, index) => value === file[index + 16])) throw new Error('Replay integrity check failed.');
  let text: string;
  try { text = decoder.decode(raw); } catch { throw new Error('Replay text is damaged.'); }
  return importReplay(text, datasetId, routeHash, olderHashes);
}
