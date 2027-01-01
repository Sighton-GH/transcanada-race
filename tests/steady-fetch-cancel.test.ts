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
