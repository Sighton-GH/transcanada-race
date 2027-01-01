import { expect,it,vi } from 'vitest';

type RequestFixture={onblocked?:()=>void;onsuccess?:()=>void;result?:{close():void}};
it.each(['blocked','silent'] as const)('keeps diagnostics usable in memory when storage opening is %s',async kind=>{
  vi.resetModules();vi.useFakeTimers();
  const request:RequestFixture={},output:unknown[]=[];
  vi.stubGlobal('self',{});vi.stubGlobal('indexedDB',{open:()=>request});vi.stubGlobal('postMessage',(data:unknown)=>output.push(data));
  try{
    await import('../src/diagnostics/journal.worker');
    const send=(data:unknown)=>self.onmessage!({data} as MessageEvent);
    let recorded=false;void Promise.resolve(send({at:1,event:'start'})).then(()=>{recorded=true;});
    if(kind==='blocked'){request.onblocked?.();await vi.advanceTimersByTimeAsync(1);}else await vi.advanceTimersByTimeAsync(5000);
    expect(output).toContain('volatile');
    expect(recorded).toBe(true);
    await send('save');const blob=output.find(x=>x instanceof Blob) as Blob;
    expect(JSON.parse(await blob.text()).entries).toEqual([{at:1,event:'start'}]);
    // A database that answers after fallback must not overwrite the new in-memory record.
    const close=vi.fn();request.result={close};request.onsuccess?.();expect(close).toHaveBeenCalledOnce();
    await send({at:2,event:'mark',image:'picture'});await send('save');
    const latest=output.filter(x=>x instanceof Blob).at(-1) as Blob;
    expect(JSON.parse(await latest.text()).entries).toHaveLength(2);
  }finally{vi.clearAllTimers();vi.useRealTimers();vi.unstubAllGlobals();vi.resetModules();}
});
it('also releases recording if opening the existing journal cursor never finishes',async()=>{
  vi.resetModules();vi.useFakeTimers();const request:{onsuccess?:()=>void;result?:unknown}={},read:{onsuccess?:()=>void;result?:unknown}={},output:unknown[]=[];
  const close=vi.fn();request.result={close,transaction:()=>({objectStore:()=>({openCursor:()=>read})})};
  vi.stubGlobal('self',{});vi.stubGlobal('indexedDB',{open:()=>request});vi.stubGlobal('postMessage',(data:unknown)=>output.push(data));
  try{
    await import('../src/diagnostics/journal.worker');request.onsuccess?.();
    const send=(data:unknown)=>self.onmessage!({data} as MessageEvent);
    let recorded=false;void Promise.resolve(send({at:10,event:'start'})).then(()=>{recorded=true;});
    await vi.advanceTimersByTimeAsync(5000);expect(recorded).toBe(true);expect(close).toHaveBeenCalledOnce();expect(output).toContain('volatile');
    read.result={key:1,value:{at:1,event:'old'},continue:vi.fn()};read.onsuccess?.();
    await send('save');const blob=output.find(x=>x instanceof Blob) as Blob;
    expect(JSON.parse(await blob.text()).entries).toEqual([{at:10,event:'start'}]);
  }finally{vi.clearAllTimers();vi.useRealTimers();vi.unstubAllGlobals();vi.resetModules();}
});
it.each(['abort','throw'] as const)('switches to memory after a persistent journal write %s instead of retrying every event',async kind=>{
  vi.resetModules();vi.useFakeTimers();const request:{onsuccess?:()=>void;result?:unknown}={},read:{onsuccess?:()=>void;result?:unknown}={},output:unknown[]=[];
  const close=vi.fn(),write:{onabort?:()=>void;objectStore?:()=>unknown}={objectStore:()=>({put:vi.fn(),delete:vi.fn()})};
  const transaction=vi.fn((_name:string,mode?:string)=>{
    if(mode!=='readwrite')return {objectStore:()=>({openCursor:()=>read})};
    if(kind==='throw')throw new Error('Storage unavailable');
    return write;
  });
  request.result={close,transaction};
  vi.stubGlobal('self',{});vi.stubGlobal('indexedDB',{open:()=>request});vi.stubGlobal('postMessage',(data:unknown)=>output.push(data));
  try{
    await import('../src/diagnostics/journal.worker');request.onsuccess?.();read.result=null;read.onsuccess?.();
    const send=(data:unknown)=>self.onmessage!({data} as MessageEvent);
    await send({at:1,event:'start'});
    if(kind==='abort'){write.onabort?.();write.onabort?.();}
    await send({at:2,event:'next'});await send({at:3,event:'next again'});await send('save');
    expect(transaction.mock.calls.filter(([,mode])=>mode==='readwrite')).toHaveLength(1);
    expect(close).toHaveBeenCalledOnce();
    expect(output.filter(x=>x==='volatile')).toHaveLength(1);
    const blob=output.find(x=>x instanceof Blob) as Blob;
    expect(JSON.parse(await blob.text()).entries.map((entry:{at:number})=>entry.at)).toEqual([1,2,3]);
  }finally{vi.clearAllTimers();vi.useRealTimers();vi.unstubAllGlobals();vi.resetModules();}
});
