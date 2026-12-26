import { it, expect } from 'vitest';
import { beginChase, giveUp, patrolIntervalM } from '../src/ai/patrol';
import { createPursuit, stepPursuit } from '../src/ai/pursuit';
import { DrivingEvents } from '../src/ai/driving-events';

it('keeps independent deadlines through a save even in continuous sight', () => {
  for (const level of ['relaxed','balanced','relentless'] as const) {
    const units = structuredClone(Array.from({ length: 20 }, (_, i) => beginChase('police-'+i,level,0,'speeding')));
    expect(new Set(units.map(u => u.untilS)).size).toBe(20);
    for (const u of units) {
      expect(giveUp(u,level,u.untilS-.01,true,20,0)).toBe(false);
      expect(giveUp(u,level,u.untilS,true,20,0)).toBe(true);
    }
  }
  expect(patrolIntervalM(20000)).toBeCloseTo(3000);
  expect(patrolIntervalM(100000)).toBeCloseTo(8000);
  expect(patrolIntervalM(200000)).toBeCloseTo(32000);
});

it('requires a witnessed at-fault impact and counts leaving a serious crash separately', () => {
  for (const witness of ['none','police'] as const) for (const impactAtFault of [true,false]) {
    const pursuit=createPursuit('balanced');
    stepPursuit(pursuit,.01,0,{witness,impactAtFault,collisionWith:'vehicle',collisionSeverity:.8,progressM:0,speedMps:30},true);
    const liable=witness==='police'&&impactAtFault;
    expect(pursuit.wanted?.lastEvent).toBe(liable?'ramming':null);
    for(let i=1;i<=500;i++)stepPursuit(pursuit,.01,i/100,{witness,progressM:i*.3,speedMps:30},true);
    expect(pursuit.wanted?.lastEvent).toBe(liable?'hit-run':null);
  }
});

it('distinguishes following from passing, cutting off and entering a closure',()=>{
  const car={id:'player',progressM:0,speedMps:30,laneOffsetM:0,widthM:2,lengthM:5,direction:1 as const};
  const other={...car,id:'other',progressM:12};
  const events=new DrivingEvents();
  expect(events.sample(0,[car,other],false,false)).toBeUndefined();
  expect(events.sample(3,[car,other],false,false)).toBe('tailgating');
  expect(events.sample(7,[car,other],true,false)).toBe('closed-lane');
  expect(events.sample(11,[{...car,progressM:13},{...other,speedMps:20}],false,true)).toBe('dangerous-pass');
  const cut=new DrivingEvents();
  cut.sample(0,[{...car,progressM:20,laneOffsetM:3},other],false,false);
  expect(cut.sample(.2,[{...car,progressM:25},{...other,progressM:17,speedMps:28}],false,false)).toBe('cut-off');
});
