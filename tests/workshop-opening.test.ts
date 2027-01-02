import { expect, it, vi } from 'vitest';
import { TileWorkshop, type WorkshopPort, type WorkshopReply } from '../src/app/tile-workshop';

const fakePort = () => ({ postMessage: vi.fn(), terminate: vi.fn(), onmessage: null, onerror: null }) as unknown as WorkshopPort;

it('releases a hung opening worker instead of keeping a second road world indefinitely', async () => {
  vi.useFakeTimers();
  const port = fakePort(), workshop = new TileWorkshop(port, 1000);
  try {
    workshop.stand('one');
    await vi.advanceTimersByTimeAsync(95_000);
    expect(port.terminate).toHaveBeenCalledOnce();
    expect(workshop.diagnostics.state).toBe('broken');
    const sent = vi.mocked(port.postMessage).mock.calls.length;
    workshop.stand('two');
    expect(vi.mocked(port.postMessage).mock.calls.length).toBe(sent);
    expect(await workshop.prepare('two', new AbortController().signal)).toBeNull();
  } finally { workshop.dispose(); vi.useRealTimers(); }
});

it('cancels the opening deadline after ready or disposal', async () => {
  vi.useFakeTimers();
  const port = fakePort(), workshop = new TileWorkshop(port, 1000), other = fakePort(), discarded = new TileWorkshop(other, 1000);
  try {
    port.onmessage!({ data: { type: 'ready' } } as MessageEvent<WorkshopReply>);
    discarded.dispose();
    await vi.advanceTimersByTimeAsync(95_000);
    expect(workshop.ready).toBe(true);
    expect(port.terminate).not.toHaveBeenCalled();
    expect(other.terminate).toHaveBeenCalledOnce();
  } finally { workshop.dispose(); discarded.dispose(); vi.useRealTimers(); }
});

it('terminates a worker whose initial message throws synchronously', async () => {
  vi.useFakeTimers();
  const port = fakePort();
  vi.mocked(port.postMessage).mockImplementationOnce(() => { throw new Error('Worker transport failed'); });
  const workshop = new TileWorkshop(port, 1000);
  try {
    expect(workshop.diagnostics.state).toBe('broken');
    expect(port.terminate).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(95_000);
    expect(port.terminate).toHaveBeenCalledOnce();
  } finally { workshop.dispose(); vi.useRealTimers(); }
});

it('cleans up a failed tile send immediately rather than timing out a dead request later', async () => {
  vi.useFakeTimers();
  const port = fakePort(), workshop = new TileWorkshop(port, 1000);
  try {
    port.onmessage!({ data: { type: 'ready' } } as MessageEvent<WorkshopReply>);
    vi.mocked(port.postMessage).mockImplementationOnce(() => { throw new Error('Tile message could not be cloned'); });
    expect(await workshop.prepare('bad', new AbortController().signal)).toBeNull();
    expect(workshop.diagnostics.waiting).toBe(0);
    await vi.advanceTimersByTimeAsync(31_000);
    expect(workshop.ready).toBe(true);
    expect(port.terminate).not.toHaveBeenCalled();
  } finally { workshop.dispose(); vi.useRealTimers(); }
});

it('falls back safely when the optional geometry worker cannot accept a standing tile', async () => {
  const port = fakePort(), workshop = new TileWorkshop(port, 1000);
  try {
    vi.mocked(port.postMessage).mockImplementationOnce(() => { throw new Error('Worker transport unavailable'); });
    expect(() => workshop.stand('launch')).not.toThrow();
    expect(workshop.diagnostics.state).toBe('broken');
    expect(port.terminate).toHaveBeenCalledOnce();
    expect(await workshop.prepare('next', new AbortController().signal)).toBeNull();
  } finally { workshop.dispose(); }
});

it('does not let a failed optional release poison live collision retirement', async () => {
  const port = fakePort(), workshop = new TileWorkshop(port, 1000);
  try {
    port.onmessage!({ data: { type: 'ready' } } as MessageEvent<WorkshopReply>);
    const preparing = workshop.prepare('old', new AbortController().signal);
    port.onmessage!(new MessageEvent<WorkshopReply>('message', { data: { type: 'done', id: 1, tile: { surfaces: [], trunks: [] } } }));
    const made = await preparing;
    vi.mocked(port.postMessage).mockImplementationOnce(() => { throw new Error('Worker transport unavailable'); });
    expect(() => made!.release()).not.toThrow();
    expect(workshop.diagnostics.state).toBe('broken');
    expect(port.terminate).toHaveBeenCalledOnce();
  } finally { workshop.dispose(); }
});

it('does not leave a cancelled tile request pending when its release message throws', async () => {
  const port = fakePort(), workshop = new TileWorkshop(port, 1000);
  try {
    port.onmessage!({ data: { type: 'ready' } } as MessageEvent<WorkshopReply>);
    const controller = new AbortController(), pending = workshop.prepare('cancelled', controller.signal);
    vi.mocked(port.postMessage).mockImplementationOnce(() => { throw new Error('Worker transport unavailable'); });
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    expect(workshop.diagnostics).toMatchObject({ state: 'broken', waiting: 0 });
  } finally { workshop.dispose(); }
});


it('lets a page-prepared tile depart even if the worker cannot receive its release', async () => {
  const port = fakePort(), workshop = new TileWorkshop(port, 1000);
  try {
    workshop.stand('old');
    vi.mocked(port.postMessage).mockImplementationOnce(() => { throw new Error('Worker transport unavailable'); });
    expect(() => workshop.leave('old')).not.toThrow();
    expect(workshop.diagnostics.state).toBe('broken');
    expect(port.terminate).toHaveBeenCalledOnce();
  } finally { workshop.dispose(); }
});

function say(port: WorkshopPort, data: WorkshopReply): void {
  port.onmessage!(new MessageEvent<WorkshopReply>('message', { data }));
}
function parcel(surface = 0): WorkshopReply {
  return { type: 'part', id: 1, parcel: { surface, bare: { kind: 'road', mesh: { positions: new Float32Array(), indices: new Uint32Array() }, uvs: [], anchor: { x: 0, y: 0, z: 0 }, solid: true } } };
}

it('keeps an active partial tile transfer alive beyond its initial silence deadline', async () => {
  vi.useFakeTimers();
  const port = fakePort(), workshop = new TileWorkshop(port, 1000);
  try {
    say(port, { type: 'ready' });
    const preparing = workshop.prepare('large', new AbortController().signal);
    await vi.advanceTimersByTimeAsync(29_000);
    say(port, parcel());
    await vi.advanceTimersByTimeAsync(2_000);
    expect(workshop.ready).toBe(true);
    expect(port.terminate).not.toHaveBeenCalled();
    say(port, { type: 'done', id: 1, tile: { surfaces: [], trunks: [] } });
    expect((await preparing)?.surfaces).toHaveLength(1);
    expect(workshop.diagnostics.waiting).toBe(0);
  } finally { workshop.dispose(); vi.useRealTimers(); }
});

it('caps a tile transfer even if the worker keeps sending partial parcels', async () => {
  vi.useFakeTimers();
  const port = fakePort(), workshop = new TileWorkshop(port, 1000);
  try {
    say(port, { type: 'ready' });
    const preparing = workshop.prepare('never done', new AbortController().signal);
    for (let index = 0; index < 3; index++) {
      await vi.advanceTimersByTimeAsync(29_000);
      expect(workshop.ready).toBe(true);
      say(port, parcel(index));
    }
    await vi.advanceTimersByTimeAsync(3_001);
    expect(await preparing).toBeNull();
    expect(workshop.diagnostics).toMatchObject({ state: 'broken', waiting: 0 });
    expect(port.terminate).toHaveBeenCalledOnce();
  } finally { workshop.dispose(); vi.useRealTimers(); }
});


it('still stops a worker that goes silent after a partial tile response', async () => {
  vi.useFakeTimers();
  const port = fakePort(), workshop = new TileWorkshop(port, 1000);
  try {
    say(port, { type: 'ready' });
    const preparing = workshop.prepare('stalled after part', new AbortController().signal);
    await vi.advanceTimersByTimeAsync(10_000);
    say(port, parcel());
    await vi.advanceTimersByTimeAsync(29_000);
    expect(workshop.ready).toBe(true);
    await vi.advanceTimersByTimeAsync(1_001);
    expect(await preparing).toBeNull();
    expect(workshop.diagnostics.state).toBe('broken');
  } finally { workshop.dispose(); vi.useRealTimers(); }
});

it('falls back to page reading when the worker transport cannot send a simple read request',async()=>{
 const port=fakePort(),workshop=new TileWorkshop(port,1000);
 try{say(port,{type:'ready'});const preparing=workshop.prepare('other',new AbortController().signal);vi.mocked(port.postMessage).mockImplementationOnce(()=>{throw new DOMException('Worker stopped','InvalidStateError');});
  await expect(workshop.read('road',new AbortController().signal)).resolves.toBeNull();expect(await preparing).toBeNull();expect(port.terminate).toHaveBeenCalledOnce();expect(workshop.diagnostics).toMatchObject({state:'broken',waiting:0});
  const sent=vi.mocked(port.postMessage).mock.calls.length;expect(await workshop.read('next',new AbortController().signal)).toBeNull();expect(vi.mocked(port.postMessage).mock.calls).toHaveLength(sent);}
 finally{workshop.dispose();}
});

it('releases all pending tile operations even if terminating a broken worker itself throws',async()=>{
 const port=fakePort(),workshop=new TileWorkshop(port,1000);
 try{say(port,{type:'ready'});const read=workshop.read('road',new AbortController().signal),prepare=workshop.prepare('next',new AbortController().signal);vi.mocked(port.terminate).mockImplementationOnce(()=>{throw new Error('already gone');});
  expect(()=>port.onerror!({message:'Device lost'} as ErrorEvent)).not.toThrow();expect(await read).toBeNull();expect(await prepare).toBeNull();expect(workshop.diagnostics).toMatchObject({state:'broken',waiting:0});}
 finally{workshop.dispose();}
});

it('keeps a healthy worker after ordinary supersession of a read but retires it after its caller deadline',async()=>{
 const port=fakePort(),workshop=new TileWorkshop(port,1000);
 try{say(port,{type:'ready'});const old=new AbortController(),first=workshop.read('old',old.signal);old.abort();await expect(first).rejects.toMatchObject({name:'AbortError'});expect(workshop.ready).toBe(true);
  const time=new AbortController(),late=workshop.read('late',time.signal);time.abort(new DOMException('Road download timed out','TimeoutError'));await expect(late).rejects.toMatchObject({name:'AbortError'});expect(workshop.ready).toBe(false);expect(port.terminate).toHaveBeenCalledOnce();expect(await workshop.read('next',new AbortController().signal)).toBeNull();}
 finally{workshop.dispose();}
});
