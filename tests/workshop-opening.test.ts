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
