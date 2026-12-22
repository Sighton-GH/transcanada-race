import {describe,it,expect} from 'vitest';
import {FixedClock} from '../src/app/timing';
import {defaultSettings,validateSettings} from '../src/app/settings';
import {AdaptiveQuality,QUALITY} from '../src/render/quality';
describe('real-time fixed simulation',()=>{
  it('advances identical simulation at 30, 60, 120 and 144 rendered frames',()=>{
    for(const fps of [30,60,120,144]){let elapsed=0;const c=new FixedClock(dt=>{elapsed+=dt;});c.resume();for(let i=0;i<=fps*10;i++)c.advance(i*1000/fps);expect(c.totalSteps).toBe(1200);expect(elapsed).toBeCloseTo(10,8);}
  });
  it('pauses on suspension and cannot produce a catch-up teleport',()=>{let steps=0,stalls=0;const c=new FixedClock(()=>{steps++;},()=>stalls++);c.resume();c.advance(0);c.advance(16);c.advance(60000);expect(c.paused).toBe(true);expect(stalls).toBe(1);const before=steps;c.resume();c.advance(60001);expect(steps).toBe(before);c.advance(60017);expect(steps-before).toBe(1);});
  it('does not advance while paused',()=>{const c=new FixedClock(()=>{throw new Error('advanced');});c.advance(0);c.advance(10000);expect(c.totalSteps).toBe(0);});
  it('records the exact offending clock interval independently of rendered-frame metrics',()=>{const c=new FixedClock(()=>undefined);c.resume();c.advance(100);c.advance(116);c.advance(467);expect(c.lastStall).toEqual({elapsedMs:351,previousMs:116,nowMs:467,source:'simulation-clock'});expect(c.paused).toBe(true);expect(c.totalSteps).toBe(1);});
  it('accounts for every elapsed fixed step when yielding between catch-up slices',()=>{
    let simulatedS=0;
    const clock=new FixedClock(dt=>{simulatedS+=dt;});
    clock.resume();
    clock.advance(0);
    const drain=(timeMs:number)=>{
      const start=clock.totalSteps;
      return clock.advance(timeMs,()=>clock.totalSteps-start===4);
    };
    expect(drain(175)).toBeCloseTo(17,8);
    expect(clock.totalSteps).toBe(4);
    for(let time=200;time<=600;time+=25)drain(time);
    expect(clock.totalSteps).toBe(72);
    expect(simulatedS).toBeCloseTo(.6,8);
    expect(clock.stalls).toBe(0);
  });
  it('pauses when the accumulated work falls more than 250ms behind despite fresh timer callbacks',()=>{
    const clock=new FixedClock(()=>{});
    clock.resume();
    clock.advance(0);
    clock.advance(150,()=>true);
    clock.advance(275,()=>true);
    expect(clock.paused).toBe(true);
    expect(clock.totalSteps).toBe(1);
    expect(clock.lastStall).toMatchObject({source:'simulation-backlog',nowMs:275});
    expect(clock.lastStall?.elapsedMs).toBeCloseTo(275-1000/120,8);
  });
  it('does not count a fixed tick refused by the collision gate', () => {
    let blocked = true;
    const clock = new FixedClock(() => { if (blocked) return false; });
    clock.resume(); clock.advance(0); clock.advance(25);
    expect(clock.paused).toBe(true); expect(clock.totalSteps).toBe(0); expect(clock.stalls).toBe(0);
    blocked = false; clock.resume(); clock.advance(25); clock.advance(34);
    expect(clock.totalSteps).toBe(1);
  });
});
describe('independent settings',()=>{
  it('rejects NaN, unknown version and duplicate controls',()=>{expect(validateSettings({version:7,master:0}).master).toBe(defaultSettings().master);expect(validateSettings({version:1,fov:NaN}).fov).toBe(65);const s=defaultSettings();s.bindings.brake=s.bindings.throttle;expect(validateSettings(s).bindings.brake).toBe('KeyS');});
  it('clamps bounded settings and preserves real options',()=>{const s=validateSettings({...defaultSettings(),master:20,fov:30,musicEnabled:false});expect(s.master).toBe(1);expect(s.fov).toBe(45);expect(s.musicEnabled).toBe(false);});
});
describe('graphics never modifies physics',()=>{
  it('all six profiles only contain cosmetic fields',()=>{expect(Object.keys(QUALITY)).toHaveLength(6);for(const p of Object.values(QUALITY))expect(Object.keys(p).sort()).toEqual(['clouds','farTerrainStep','farView','particles','post','reflectionSize','scale','shadows','trees','viewDistance']);});
  it('adapts conservatively and respects hard lower bound',()=>{const q=new AdaptiveQuality();for(let i=0;i<20000;i++)q.sample(45,i/60);expect(q.scale).toBeGreaterThanOrEqual(0.55);expect(q.scale).toBeLessThan(0.9);});
  it('retains slow rendered frames instead of excluding devices above the clock stall threshold',()=>{const q=new AdaptiveQuality();for(let i=0;i<120;i++)q.sample(350,i*.35);expect(q.scale).toBeCloseTo(.8);const before=q.scale;for(const time of [NaN,Infinity,-1,0,60000])q.sample(time,60);expect(q.scale).toBe(before);});
});
