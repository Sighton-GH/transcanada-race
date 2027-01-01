import {describe,it,expect} from 'vitest';
import {FixedClock,MAX_RIDE_OUT_MS,pageOnScreen} from '../src/app/timing';
/**
 * A display that draws slower than one frame a second is a running page, not a suspended one: the drive
 * must go on in slow motion instead of pausing for a suspension that never happened. The weekly levels
 * check failed on exactly this (a software-rendered browser at Medium and up, 900 s, the car never moved).
 */
describe('a slow display is not a suspended page',()=>{
  it('rides out a slow display only while the page is on screen',()=>{
    expect(pageOnScreen('visible')).toBe(true);
    expect(pageOnScreen(undefined)).toBe(true);
    expect(pageOnScreen('hidden')).toBe(false);
  });
  it('keeps stepping when every frame takes seconds',()=>{
    const clock=new FixedClock(()=>{});clock.resume();clock.advance(0);clock.slowFrames=true;
    for(let t=5000;t<=30000;t+=5000)clock.advance(t);
    expect(clock.paused).toBe(false);expect(clock.stalls).toBe(0);expect(clock.totalSteps).toBeGreaterThan(0);
    expect(clock.riddenOut).toBeGreaterThan(0);
  });
  it('does not hold the clock while the display is only slow',()=>{
    // The 60 Hz timer holds on every tick when no frame has been drawn for a second; that hold is what stopped the drive dead.
    const clock=new FixedClock(()=>{});clock.resume();clock.advance(0);clock.slowFrames=true;
    for(let t=16;t<10000;t+=16)clock.hold(t);
    expect(clock.paused).toBe(false);expect(clock.stalls).toBe(0);
  });
  it('drives in slow motion through a whole stretch of frames slower than a second',()=>{
    // The deadlock the levels check hit: a 60 Hz timer holding every tick, and one frame every five seconds.
    let stalls=0;const clock=new FixedClock(()=>{},()=>stalls++);clock.resume();clock.advance(0);clock.slowFrames=true;
    for(let t=16;t<=20000;t+=16){if(t%5000<16)clock.advance(t);else clock.hold(t);}
    expect(stalls).toBe(0);expect(clock.paused).toBe(false);expect(clock.totalSteps).toBeGreaterThan(0);
  });
  it('still pauses for a real suspension',()=>{
    let stalls=0;const clock=new FixedClock(()=>{},()=>stalls++);clock.resume();clock.advance(0);clock.advance(16);
    clock.advance(16+60000);
    expect(clock.paused).toBe(true);expect(stalls).toBe(1);expect(clock.lastStall?.source).toBe('simulation-clock');
  });
  it('leaves the pause in place when the page is hidden',()=>{
    const clock=new FixedClock(()=>{});clock.resume();clock.advance(0);clock.slowFrames=pageOnScreen('hidden');
    clock.advance(5000);
    expect(clock.paused).toBe(true);expect(clock.stalls).toBe(1);
  });
  it('rides out a single long draw of tens of seconds while the page is on screen',()=>{
    // The WebKit case: frames every few hundred milliseconds, then one 39 s draw (a synchronous compile or upload).
    const clock=new FixedClock(()=>{});clock.resume();clock.slowFrames=pageOnScreen('visible');
    for(let t=0;t<=2000;t+=400)clock.advance(t);
    clock.advance(41000);
    expect(clock.paused).toBe(false);expect(clock.stalls).toBe(0);expect(clock.riddenOut).toBe(1);
    clock.advance(41400);
    expect(clock.totalSteps).toBeGreaterThan(0);
  });
  it('still counts an hour of nothing as a suspension, on screen or not',()=>{
    const clock=new FixedClock(()=>{});clock.resume();clock.advance(0);clock.slowFrames=true;
    clock.advance(MAX_RIDE_OUT_MS+1000);
    expect(clock.paused).toBe(true);expect(clock.stalls).toBe(1);
  });
  it('records a hitch that the guard rode out without pausing',()=>{
    // 20 s of one draw on a page that is on screen: the clock drops the time and keeps the record.
    const clock=new FixedClock(()=>{});clock.resume();clock.advance(0);clock.slowFrames=pageOnScreen('visible');
    clock.advance(20000);
    expect(clock.paused).toBe(false);expect(clock.stalls).toBe(0);expect(clock.riddenOut).toBe(1);
    expect(clock.lastStall?.elapsedMs).toBe(20000);
  });
  it('records a ridden-out gap as evidence without counting it as a pause',()=>{
    const clock=new FixedClock(()=>{});clock.resume();clock.advance(0);clock.slowFrames=true;clock.advance(7000);
    expect(clock.stalls).toBe(0);expect(clock.riddenOut).toBe(1);
    expect(clock.lastStall?.elapsedMs).toBe(7000);expect(clock.lastStall?.source).toBe('simulation-clock');
  });
});
