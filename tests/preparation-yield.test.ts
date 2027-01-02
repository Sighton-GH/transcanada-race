// Unit test of the tile-preparation yield policy; no GPU, no tile data.
import { describe, expect, it } from 'vitest';
import { handBackFrame } from '../src/app/world-streaming-pilot';

describe('handing the frame back while a tile is prepared', () => {
  it('keeps the page drawing while a frame costs less than the work it interrupts', () => {
    expect(handBackFrame(16, 4000)).toBe(true);
    expect(handBackFrame(100, 1000)).toBe(true);
    expect(handBackFrame(250, 250)).toBe(true);
  });
  it('stops paying for frames slower than the work itself', () => {
    // The measured slow case: a 1.5 s frame against 20 ms of work, which turned 2 s of preparation into 36 s.
    expect(handBackFrame(1500, 20)).toBe(false);
    expect(handBackFrame(2072, 1934)).toBe(false);
  });
  it('gives a short preparation its floor of hand-back time', () => {
    expect(handBackFrame(0, 0)).toBe(true);
    expect(handBackFrame(250, 0)).toBe(true);
    expect(handBackFrame(251, 0)).toBe(false);
  });
});
