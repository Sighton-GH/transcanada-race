import { describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { MAX_WORLD_PACKAGE_BYTES, fetchVerifiedJson } from '../src/world/route';

const encode=(value:string)=>new TextEncoder().encode(value);
const digest=(bytes:Uint8Array)=>createHash('sha256').update(bytes).digest('hex');
function streamResponse(chunks:Uint8Array[],headers:HeadersInit={},onCancel?:()=>void):Response{
 return new Response(new ReadableStream<Uint8Array>({
  start(controller){for(const chunk of chunks)controller.enqueue(chunk);controller.close();},
  cancel(){onCancel?.();}
 }),{headers});
}
function descriptor(payload:Uint8Array){return{url:'/world/a.json',sha256:digest(payload),bytes:payload.byteLength};}

describe('G02/G03 runtime world package transport',()=>{
 it('reads verified JSON incrementally across multiple chunks',async()=>{
  const payload=encode('{"route":"synthetic-test-only","ok":true}'),chunks=[payload.slice(0,2),payload.slice(2,17),payload.slice(17)];
  const fetcher=vi.fn(async()=>streamResponse(chunks)) as unknown as typeof fetch;
  await expect(fetchVerifiedJson(descriptor(payload),fetcher)).resolves.toEqual({route:'synthetic-test-only',ok:true});
  expect(fetcher).toHaveBeenCalledWith('/world/a.json');
 });
 it('cancels the stream when delivered bytes exceed the declared ceiling',async()=>{
  const payload=encode('{"ok":1}');let cancelCount=0;
  const response=()=>new Response(new ReadableStream<Uint8Array>({
   start(controller){controller.enqueue(payload);controller.enqueue(payload.slice(0,1));},
   cancel(){cancelCount++;}
  }));
  const fetcher=(async()=>response()) as typeof fetch;
  await expect(fetchVerifiedJson(descriptor(payload),fetcher)).rejects.toThrow('Package exceeds declared bytes (byte bound exceeded)');
  expect(cancelCount).toBe(1);
 });
 it('uses the descriptor snapshot taken before the fetcher mutates declared bytes and hash',async()=>{
  const payload=encode('{"ok":1}'),largerReplacement=encode('{"ok":22}'),largerUntrusted=descriptor(payload);
  const largerFetcher=(async()=>{
   largerUntrusted.bytes=largerReplacement.byteLength;largerUntrusted.sha256=digest(largerReplacement);
   return streamResponse([largerReplacement]);
  }) as typeof fetch;
  await expect(fetchVerifiedJson(largerUntrusted,largerFetcher)).rejects.toThrow('Package exceeds declared bytes (byte bound exceeded)');

  const sameLengthReplacement=encode('{"ok":2}'),sameLengthUntrusted=descriptor(payload);
  const sameLengthFetcher=(async()=>{
   sameLengthUntrusted.bytes=sameLengthReplacement.byteLength;sameLengthUntrusted.sha256=digest(sameLengthReplacement);
   return streamResponse([sameLengthReplacement]);
  }) as typeof fetch;
  await expect(fetchVerifiedJson(sameLengthUntrusted,sameLengthFetcher)).rejects.toThrow(/checksum mismatch/);
 });
 it('rejects truncated and empty bodies before accepting content',async()=>{
  const payload=encode('{"ok":1}'),truncated=(async()=>streamResponse([payload.slice(0,3)])) as typeof fetch,empty=(async()=>streamResponse([])) as typeof fetch;
  await expect(fetchVerifiedJson(descriptor(payload),truncated)).rejects.toThrow('Package truncated (byte count mismatch)');
  await expect(fetchVerifiedJson(descriptor(payload),empty)).rejects.toThrow('Package response body is empty (byte count mismatch)');
 });
 it('rejects corrupt same-length bytes with the SHA-256 mismatch',async()=>{
  const payload=encode('{"ok":1}'),corrupt=encode('{"ok":2}'),fetcher=(async()=>streamResponse([corrupt])) as typeof fetch;
  await expect(fetchVerifiedJson(descriptor(payload),fetcher)).rejects.toThrow(/checksum mismatch/);
 });
 it('rejects invalid descriptors before any fetch',async()=>{
  const payload=encode('{}'),base=descriptor(payload),fetcher=vi.fn(async()=>streamResponse([payload])) as unknown as typeof fetch;
  for(const invalid of [
   {...base,bytes:0},{...base,bytes:-1},{...base,bytes:1.5},{...base,bytes:Number.MAX_SAFE_INTEGER+1},{...base,bytes:MAX_WORLD_PACKAGE_BYTES+1},
   {...base,sha256:'0'.repeat(63)},{...base,url:'https://example.test/world/a.json'},{...base,url:'/world/../a.json'}
  ])await expect(fetchVerifiedJson(invalid,fetcher)).rejects.toThrow(/descriptor|URL/);
  expect(fetcher).not.toHaveBeenCalled();
 });
 it('accepts valid transparently compressed delivery metadata using decoded bytes',async()=>{
  const padding='x'.repeat(1000),json=JSON.stringify({padding}),payload=encode(json),encodedLength=gzipSync(payload).byteLength;
  expect(encodedLength).toBeLessThan(payload.byteLength);
  const headers={'content-encoding':'gzip','content-length':String(encodedLength)},chunks=[payload.slice(0,113),payload.slice(113,709),payload.slice(709)];
  const fetcher=vi.fn(async()=>streamResponse(chunks,headers)) as unknown as typeof fetch;
  await expect(fetchVerifiedJson(descriptor(payload),fetcher)).resolves.toEqual({padding});
 });
 it('rejects a missing response body before reading',async()=>{
  const payload=encode('{}'),fetcher=(async()=>new Response(null)) as typeof fetch;
  await expect(fetchVerifiedJson(descriptor(payload),fetcher)).rejects.toThrow(/body unavailable/);
 });
});
