import {describe,it,expect} from 'vitest';
import {FixedClock,MAX_UNSEEN_MS,slowFramesOnly} from '../src/app/timing';
/** A display that draws slower than one frame a second is still a running page: it must drive on in slow motion, not pause for a suspension that never happened. */
describe('a slow display is not a suspended page',()=>{
  it('tells slow frames from a suspension by the two frames before the gap',()=>{
    expect(slowFramesOnly(5000,3000,'visible')).toBe(true);
    expect(slowFramesOnly(5000,16,'visible')).toBe(false);
    expect(slowFramesOnly(16,16,'visible')).toBe(false);
    expect(slowFramesOnly(5000,3000,'hidden')).toBe(false);
    expect(slowFramesOnly(MAX_UNSEEN_MS+1,MAX_UNSEEN_MS+1,undefined)).toBe(true);
  });
  it('keeps stepping when every frame takes seconds',()=>{
    const clock=new FixedClock(()=>{});clock.resume();clock.advance(0);clock.slowFrames=true;
    for(let t=5000;t<=30000;t+=5000)clock.advance(t);
    expect(clock.paused).toBe(false);expect(clock.stalls).toBe(0);expect(clock.totalSteps).toBeGreaterThan(0);
  });
  it('still pauses for a real suspension',()=>{
    let stalls=0;const clock=new FixedClock(()=>{},()=>stalls++);clock.resume();clock.advance(0);clock.advance(16);
    clock.advance(16+60000);
    expect(clock.paused).toBe(true);expect(stalls).toBe(1);expect(clock.lastStall?.source).toBe('simulation-clock');
  });
  it('does not hold the clock while the display is only slow',()=>{
    // The 60 Hz timer holds on every tick when no frame has been drawn for a second; that hold is what stopped the drive dead.
    const clock=new FixedClock(()=>{});clock.resume();clock.advance(0);clock.slowFrames=true;
    for(let t=16;t<10000;t+=16)clock.hold(t);
    expect(clock.paused).toBe(false);expect(clock.stalls).toBe(0);
  });
  it('drives in slow motion through a whole stretch of frames slower than a second',()=>{
    // The deadlock the weekly levels check hit: a 60 Hz timer holding every tick, and one frame every five seconds.
    let stalls=0,steps=0;const clock=new FixedClock(()=>{steps++;},()=>stalls++);clock.resume();clock.advance(0);clock.slowFrames=true;
    for(let t=16;t<=20000;t+=16){if(t%5000<16)clock.advance(t);else clock.hold(t);}
    expect(stalls).toBe(0);expect(clock.paused).toBe(false);expect(clock.totalSteps).toBeGreaterThan(0);expect(steps).toBe(clock.totalSteps);
  });
  it('leaves the pause in place when the page is hidden',()=>{
    const clock=new FixedClock(()=>{});clock.resume();clock.advance(0);clock.slowFrames=slowFramesOnly(5000,4000,'hidden');
    clock.advance(5000);
    expect(clock.paused).toBe(true);expect(clock.stalls).toBe(1);
  });
});
