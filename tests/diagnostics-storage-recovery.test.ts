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

function journalWrites(){
 const request:{onsuccess?:()=>void;result?:unknown}={},read:{onsuccess?:()=>void;result?:unknown}={},output:unknown[]=[];
 const close=vi.fn(),writes:{oncomplete?:()=>void;onabort?:()=>void;abort:ReturnType<typeof vi.fn>;put:ReturnType<typeof vi.fn>;delete:ReturnType<typeof vi.fn>}[]=[];
 const transaction=vi.fn((_name:string,mode?:string)=>{
  if(mode!=='readwrite')return {objectStore:()=>({openCursor:()=>read})};
  const write={abort:vi.fn(),put:vi.fn(),delete:vi.fn()};writes.push(write);return Object.assign(write,{objectStore:()=>write});
 });request.result={close,transaction};vi.stubGlobal('self',{});vi.stubGlobal('indexedDB',{open:()=>request});vi.stubGlobal('postMessage',(data:unknown)=>output.push(data));
 const open=()=>{request.onsuccess?.();read.result=null;read.onsuccess?.();};
 const send=(data:unknown)=>self.onmessage!({data} as MessageEvent);
 return {open,send,writes,close,output};
}
it('bounds native journal write transactions while storage is silent and keeps the whole journal downloadable',async()=>{
 vi.resetModules();vi.useFakeTimers();const f=journalWrites();
 try{await import('../src/diagnostics/journal.worker');f.open();for(let at=1;at<=100;at++)await f.send({at,event:'drive'});
  expect(f.writes).toHaveLength(1);await f.send('save');expect(JSON.parse(await (f.output.find(value=>value instanceof Blob) as Blob).text()).entries).toHaveLength(100);
  await vi.advanceTimersByTimeAsync(5000);expect(f.writes[0]!.abort).toHaveBeenCalledOnce();expect(f.close).toHaveBeenCalledOnce();expect(f.output.filter(value=>value==='volatile')).toHaveLength(1);
  f.writes[0]!.oncomplete?.();await f.send({at:101,event:'drive'});expect(f.writes).toHaveLength(1);await f.send('save');expect(JSON.parse(await (f.output.filter(value=>value instanceof Blob).at(-1) as Blob).text()).entries).toHaveLength(101);
 }finally{vi.clearAllTimers();vi.useRealTimers();vi.unstubAllGlobals();vi.resetModules();}
});
it('batches healthy queued journal writes in order instead of opening a transaction for every event',async()=>{
 vi.resetModules();vi.useFakeTimers();const f=journalWrites();
 try{await import('../src/diagnostics/journal.worker');f.open();await f.send({at:1,event:'one'});await f.send({at:2,event:'two'});await f.send({at:3,event:'three'});
  expect(f.writes).toHaveLength(1);expect(f.writes[0]!.put).toHaveBeenCalledWith({at:1,event:'one'},1);
  f.writes[0]!.oncomplete?.();expect(f.writes).toHaveLength(2);expect(f.writes[1]!.put.mock.calls).toEqual([[{at:2,event:'two'},2],[{at:3,event:'three'},3]]);
  f.writes[1]!.oncomplete?.();await vi.advanceTimersByTimeAsync(5000);expect(f.close).not.toHaveBeenCalled();expect(f.output).not.toContain('volatile');
 }finally{vi.clearAllTimers();vi.useRealTimers();vi.unstubAllGlobals();vi.resetModules();}
});
it('falls back to memory without approaching an unlimited write backlog during a dense event burst',async()=>{
 vi.resetModules();vi.useFakeTimers();const f=journalWrites();
 try{await import('../src/diagnostics/journal.worker');f.open();for(let at=1;at<=1100;at++)await f.send({at,event:'transfer'});
  expect(f.writes).toHaveLength(1);expect(f.writes[0]!.abort).toHaveBeenCalledOnce();expect(f.close).toHaveBeenCalledOnce();expect(f.output.filter(value=>value==='volatile')).toHaveLength(1);await f.send('save');expect(JSON.parse(await (f.output.find(value=>value instanceof Blob) as Blob).text()).entries).toHaveLength(1100);
 }finally{vi.clearAllTimers();vi.useRealTimers();vi.unstubAllGlobals();vi.resetModules();}
});
it('coalesces old detail and mark retirement into the healthy batch instead of preserving evicted rows',async()=>{
 vi.resetModules();vi.useFakeTimers();const f=journalWrites();
 try{const {stride}=await import('../src/diagnostics/journal');await import('../src/diagnostics/journal.worker');f.open();
  for(let at=1;at<=241;at++){const rows=new Float64Array(stride);rows[0]=at;rows[1]=16;await f.send({rows,used:stride});}
  for(let at=242;at<=246;at++)await f.send({at,event:'mark',image:'picture'});
  expect(f.writes).toHaveLength(1);f.writes[0]!.oncomplete?.();const batch=f.writes[1]!;
  const byKey=new Map(batch.put.mock.calls.map(([entry,key])=>[key,entry]));expect(byKey.get(1)).toMatchObject({at:1,summary:expect.any(Object)});expect(byKey.get(1)).not.toHaveProperty('rows');
  expect(byKey.get(242)).not.toHaveProperty('image');expect(byKey.get(242)).not.toHaveProperty('rows');expect(byKey.get(246)).toMatchObject({image:'picture',rows:expect.any(Float64Array)});
  batch.oncomplete?.();await vi.advanceTimersByTimeAsync(5000);expect(f.output).not.toContain('volatile');
 }finally{vi.clearAllTimers();vi.useRealTimers();vi.unstubAllGlobals();vi.resetModules();}
});
