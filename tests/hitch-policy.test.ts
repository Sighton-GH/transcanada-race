import {describe,expect,it} from 'vitest';
import {HitchPolicy} from '../src/app/hitch-policy';

describe('hitch policy', () => {
  it('drives on through an occasional short hitch on a visible page', () => {
    const p = new HitchPolicy();
    expect(p.decide(300, 0, true)).toBe('continue');
    expect(p.decide(400, 20_000, true)).toBe('continue');
    expect(p.decide(260, 40_000, true)).toBe('continue');
    expect(p.skipped).toBe(3);
  });
  it('still pauses for a hidden or unfocused page and for a long suspension', () => {
    const p = new HitchPolicy();
    expect(p.decide(300, 0, false)).toBe('pause');
    expect(p.decide(2500, 0, true)).toBe('pause');
    expect(p.decide(Number.POSITIVE_INFINITY, 0, true)).toBe('pause');
    expect(p.decide(-5, 0, true)).toBe('pause');
  });
  it('pauses with slow-device advice when hitches keep coming', () => {
    const p = new HitchPolicy();
    expect(p.decide(300, 0, true)).toBe('continue');
    expect(p.decide(300, 3000, true)).toBe('continue');
    expect(p.decide(300, 6000, true)).toBe('pause-slow');
    expect(p.decide(300, 7000, true)).toBe('continue');
  });
});
