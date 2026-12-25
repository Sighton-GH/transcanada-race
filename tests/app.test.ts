import {describe,it,expect} from 'vitest';
import {FixedClock,HITCH_KEPT_MS,MAX_HITCH_MS} from '../src/app/timing';
import {defaultSettings,validateSettings} from '../src/app/settings';
import {ADAPTIVE_MIN_SCALE,AUTO_MEDIUM,AUTO_TIERS,AdaptiveQuality,QUALITY,adaptiveFloor,autoProfile,hardwareScaling} from '../src/render/quality';
describe('real-time fixed simulation',()=>{
  it('advances identical simulation at 30, 60, 120 and 144 rendered frames',()=>{
    for(const fps of [30,60,120,144]){let elapsed=0;const c=new FixedClock(dt=>{elapsed+=dt;});c.resume();for(let i=0;i<=fps*10;i++)c.advance(i*1000/fps);expect(c.totalSteps).toBe(1200);expect(elapsed).toBeCloseTo(10,8);}
  });
  it('pauses on suspension and cannot produce a catch-up teleport',()=>{let steps=0,stalls=0;const c=new FixedClock(()=>{steps++;},()=>stalls++);c.resume();c.advance(0);c.advance(16);c.advance(60000);expect(c.paused).toBe(true);expect(stalls).toBe(1);const before=steps;c.resume();c.advance(60001);expect(steps).toBe(before);c.advance(60017);expect(steps-before).toBe(1);});
  it('does not advance while paused',()=>{const c=new FixedClock(()=>{throw new Error('advanced');});c.advance(0);c.advance(10000);expect(c.totalSteps).toBe(0);});
  it('records the exact offending clock interval independently of rendered-frame metrics',()=>{const c=new FixedClock(()=>undefined);c.resume();c.advance(100);c.advance(116);c.advance(2467);expect(c.lastStall).toEqual({elapsedMs:2351,previousMs:116,nowMs:2467,source:'simulation-clock'});expect(c.paused).toBe(true);expect(c.totalSteps).toBe(1);});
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
  it('rides out a short hitch: the lost time is dropped, never driven, and the drive goes on',()=>{
    let dropped=0;const clock=new FixedClock(()=>{},undefined,ms=>{dropped+=ms;});
    clock.resume();clock.advance(0);clock.advance(400);
    expect(clock.paused).toBe(false);expect(clock.totalSteps).toBe(12);expect(clock.stalls).toBe(0);expect(clock.hitches).toBe(1);expect(dropped).toBe(400-HITCH_KEPT_MS);
    clock.advance(500);expect(clock.totalSteps).toBe(24);
    clock.advance(500+MAX_HITCH_MS+1);expect(clock.paused).toBe(true);expect(clock.stalls).toBe(1);
  });
  it('keeps moving, in slow motion, when every single frame is slow',()=>{
    const clock=new FixedClock(()=>{});clock.resume();for(let t=0;t<=6000;t+=300)clock.advance(t);
    expect(clock.stalls).toBe(0);expect(clock.totalSteps).toBeGreaterThan(200);
  });
  it('runs slower than real time rather than stopping when the work falls more than 250ms behind',()=>{
    const clock=new FixedClock(()=>{});
    clock.resume();
    clock.advance(0);
    clock.advance(150,()=>true);
    clock.advance(275,()=>true);
    expect(clock.paused).toBe(false);
    expect(clock.totalSteps).toBe(2);
    expect(clock.stalls).toBe(0);
    expect(clock.droppedMs).toBeCloseTo(275-1000/120-HITCH_KEPT_MS,8);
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
  it('all six profiles only contain cosmetic fields',()=>{expect(Object.keys(QUALITY)).toHaveLength(6);for(const p of Object.values(QUALITY))expect(Object.keys(p).sort()).toEqual(['anisotropy','clouds','detail','farTerrainStep','farView','mirrorSize','particles','post','reflectionSize','samples','scale','shadows','trees','viewDistance']);});
  it('Auto starts at full resolution and gives it up only down to a hard lower bound, when that makes frames faster',()=>{
    const q=new AdaptiveQuality();expect(q.scale).toBe(1);
    // A graphics-limited computer: frame time follows the pixels drawn.
    let t=0;for(let i=0;i<4000;i++){const ms=60*q.scale**2;t+=ms/1000;q.sample(ms,t);expect(q.scale).toBeGreaterThanOrEqual(ADAPTIVE_MIN_SCALE);}
    expect(q.scale).toBe(ADAPTIVE_MIN_SCALE);
  });
  it('Auto keeps the picture sharp when a lower resolution is no faster',()=>{
    const q=new AdaptiveQuality();let t=0,blurred=0;for(let i=0;i<6000;i++){t+=.03;q.sample(30,t);if(q.scale<1)blurred++;}
    expect(q.scale).toBe(1);expect(blurred/6000).toBeLessThan(.1);
  });
  it('Auto gets its resolution back on a display that never runs faster than its target, and ignores single hitches',()=>{
    const q=new AdaptiveQuality();let t=0;for(let i=0;i<200;i++){const ms=40*q.scale**2;t+=ms/1000;q.sample(ms,t);}
    expect(q.scale).toBeLessThan(1);
    for(let i=0;i<60*120;i++){t+=1/60;q.sample(i%50?16.7:200,t);}
    expect(q.scale).toBe(1);
  });
  it('Auto steps features down below its lowest resolution, only while that buys frame time, and back up when there is room',()=>{
    // Frame time follows the pixels drawn and the feature step: each step saves a quarter.
    const q=new AdaptiveQuality();let t=0;const cost=()=>60*q.scale**2*.75**(q.tier-AUTO_MEDIUM);
    for(let i=0;i<20000&&q.tier<AUTO_TIERS.length-1;i++){const ms=cost();t+=ms/1000;q.sample(ms,t);}
    expect(q.scale).toBe(ADAPTIVE_MIN_SCALE);expect(q.tier).toBeGreaterThan(AUTO_MEDIUM);
    expect(autoProfile(q.tier).shadows).toBeLessThanOrEqual(QUALITY.Medium.shadows);
    // A much faster computer from then on: Auto climbs back to full resolution and Medium.
    for(let i=0;i<60*1200;i++){t+=1/60;q.sample(8,t);}
    expect(q.scale).toBe(1);expect(q.tier).toBe(AUTO_MEDIUM);
  });
  it('Auto keeps its features when a lower step is no faster',()=>{
    const q=new AdaptiveQuality();let t=0;let changes=0,last=AUTO_MEDIUM;
    for(let i=0;i<20000;i++){t+=.04;q.sample(40,t);if(q.tier!==last){changes++;last=q.tier;}}
    expect(q.tier).toBe(AUTO_MEDIUM);expect(changes).toBeLessThan(40);
  });
  it('Auto may draw a high-density screen down to one device pixel per CSS pixel',()=>{
    expect(adaptiveFloor(1)).toBe(ADAPTIVE_MIN_SCALE);expect(adaptiveFloor(undefined)).toBe(ADAPTIVE_MIN_SCALE);expect(adaptiveFloor(2)).toBe(.5);expect(adaptiveFloor(3)).toBe(.5);expect(adaptiveFloor(1.5)).toBeCloseTo(.67,2);
    const q=new AdaptiveQuality();q.floor=adaptiveFloor(2);let t=0;for(let i=0;i<8000;i++){const ms=60*q.scale**2;t+=ms/1000;q.sample(ms,t);}
    expect(q.scale).toBe(.5);
  });
  it('draws high-density screens at their own resolution up to a limit',()=>{expect(1/hardwareScaling(1,1)).toBe(1);expect(1/hardwareScaling(1.5,1)).toBeCloseTo(1.5);expect(1/hardwareScaling(3,1)).toBe(2);expect(1/hardwareScaling(undefined,1)).toBe(1);});
  it('retains slow rendered frames instead of excluding devices above the clock stall threshold',()=>{const q=new AdaptiveQuality();for(let i=0;i<60;i++)q.sample(350,i*.35);expect(q.scale).toBeCloseTo(.9);const before=q.scale;for(const time of [NaN,Infinity,-1,0,60000])q.sample(time,60);expect(q.scale).toBe(before);});
});
