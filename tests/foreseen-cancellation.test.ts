import { expect, it, vi } from 'vitest';
import { Foreseen } from '../src/app/world-streaming-pilot';

function pending() {
  const release = vi.fn(), made = { surfaces: [], trunks: [], release };
  let workerSignal!: AbortSignal, finish!: (tile: typeof made) => void;
  const prefetch = new Foreseen((_tile, signal) => {
    workerSignal = signal;
    // Model a worker that can finish a stale request even after cancellation was sent.
    return new Promise(resolve => { finish = resolve; });
  });
  prefetch.keep([{ id: 'ahead', startChainage: 1000, endChainage: 2000 }]);
  return { prefetch, workerSignal, finish: () => finish(made), release, made };
}

it('cancels an adopted speculative tile promptly when collision demand supersedes it', async () => {
  const f = pending(), demand = new AbortController();
  const result = f.prefetch.take('ahead', demand.signal)!;
  const outcome = result.then(() => 'resolved', error => (error as Error).name);
  demand.abort();
  expect(f.workerSignal.aborted).toBe(true);
  await expect(outcome).resolves.toBe('AbortError');
  f.finish();
  await vi.waitFor(() => expect(f.release).toHaveBeenCalledOnce());
  expect(f.prefetch.take('ahead')).toBeUndefined();
});

it('does not cancel or release tile ownership after successful adoption', async () => {
  const f = pending(), demand = new AbortController();
  const result = f.prefetch.take('ahead', demand.signal)!;
  f.finish();
  await expect(result).resolves.toBe(f.made);
  demand.abort();
  expect(f.workerSignal.aborted).toBe(false);
  expect(f.release).not.toHaveBeenCalled();
  f.made.release();
  expect(f.release).toHaveBeenCalledOnce();
});


it('releases a speculative result when the adopting demand was already cancelled', async () => {
  const f = pending(), demand = new AbortController();
  demand.abort();
  await expect(f.prefetch.take('ahead', demand.signal)).rejects.toMatchObject({ name: 'AbortError' });
  expect(f.workerSignal.aborted).toBe(true);
  f.finish();
  await vi.waitFor(() => expect(f.release).toHaveBeenCalledOnce());
});
