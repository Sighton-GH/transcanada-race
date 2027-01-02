import { expect, it, vi } from 'vitest';
import { stallLimited } from '../src/world/steady-fetch';

it('rejects an already cancelled request before a fetcher that ignores its signal can start', async()=>{
  const controller=new AbortController();controller.abort(new Error('Already cancelled'));
  const load=vi.fn(()=>new Promise<Response>(()=>undefined));
  const request=stallLimited(load,25);
  vi.useFakeTimers();
  try{
    const result=request('/route',{signal:controller.signal}).then(()=> 'unexpected result',error=>error.message);
    await vi.advanceTimersByTimeAsync(30);
    expect(await Promise.race([result,Promise.resolve('still waiting')])).toBe('Already cancelled');
    expect(load).not.toHaveBeenCalled();
  }finally{vi.useRealTimers();}
});
it('inherits the signal of a Request input when no override is given',async()=>{
  const controller=new AbortController(),input=new Request('https://game.test/route',{signal:controller.signal});
  const load=vi.fn(()=>new Promise<Response>(()=>undefined));
  vi.useFakeTimers();
  try{
    const result=stallLimited(load,20_000)(input).then(()=> 'unexpected result',error=>error.message);
    controller.abort(new Error('Request cancelled'));
    await vi.advanceTimersByTimeAsync(1);
    expect(await Promise.race([result,Promise.resolve('still waiting')])).toBe('Request cancelled');
    expect(load).toHaveBeenCalledOnce();
    expect(load.mock.calls).toHaveLength(1);
  }finally{vi.clearAllTimers();vi.useRealTimers();}
});

it('cancels the body of a signal-ignoring response that arrives after timeout',async()=>{
 const cancel=vi.fn(),body=new ReadableStream<Uint8Array>({cancel});
 let deliver!:(r:Response)=>void;
 const request=stallLimited(()=>new Promise(resolve=>{deliver=resolve;}),25);
 vi.useFakeTimers();
 try{
  const result=request('/late').catch(error=>error.name);
  await vi.advanceTimersByTimeAsync(26);expect(await result).toBe('TimeoutError');
  deliver(new Response(body));await vi.advanceTimersByTimeAsync(1);
  expect(cancel).toHaveBeenCalledTimes(1);
 }finally{vi.useRealTimers();}
});
it('cancels an upstream buffer that was abandoned after a response arrived',async()=>{
 const cancel=vi.fn(),body=new ReadableStream<Uint8Array>({
  start(out){out.enqueue(new Uint8Array([1]));},cancel,
 });
 vi.useFakeTimers();
 try{
  const answer=await stallLimited(async()=>new Response(body,{status:503}),25)('/abandoned');
  expect(answer.status).toBe(503);await vi.advanceTimersByTimeAsync(26);
  expect(cancel).toHaveBeenCalledTimes(1);
 }finally{vi.useRealTimers();}
});
it('cancels the upstream buffer promptly when the caller aborts after headers',async()=>{
 const controller=new AbortController(),cancel=vi.fn(),body=new ReadableStream<Uint8Array>({
  start(out){out.enqueue(new Uint8Array([1]));},cancel,
 });
 vi.useFakeTimers();
 try{
  const answer=await stallLimited(async()=>new Response(body),25)('/cancel-after-headers',{signal:controller.signal});
  await vi.advanceTimersByTimeAsync(1);controller.abort(new Error('drive gone'));await vi.advanceTimersByTimeAsync(1);
  expect(cancel).toHaveBeenCalledTimes(1);
  await expect(answer.arrayBuffer()).rejects.toThrow('drive gone');
 }finally{vi.useRealTimers();}
});
