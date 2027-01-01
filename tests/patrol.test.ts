import { pullOver } from '../src/ai/speed-check';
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

it('only brakes a speeding driver to rest once clear of the lane',()=>{
  const car={id:'driver',progressM:300,speedMps:30,laneOffsetM:1.8,widthM:2,lengthM:5,direction:1 as const};
  expect(pullOver(car,5,3.6,[car])).toEqual({offset:5,speedMps:14});
  expect(pullOver({...car,laneOffsetM:5},5,3.6,[car])?.speedMps).toBe(0);
  expect(pullOver({...car,laneOffsetM:-2},5,3.6,[car])).toBeUndefined();
  expect(pullOver(car,5,3.6,[car,{...car,id:'blocked',laneOffsetM:5,progressM:330}])).toBeUndefined();
});

it('ignores a legal overtake, a brief close gap and a follower moving into the player’s lane',()=>{
  const p={id:'player',progressM:0,speedMps:30,laneOffsetM:0,widthM:2,lengthM:5,direction:1 as const};
  const a={...p,id:'other',progressM:10};
  const events=new DrivingEvents();
  expect(events.sample(0,[p,a],false,false)).toBeUndefined();
  expect(events.sample(2.8,[p,a],false,false)).toBeUndefined();
  expect(events.sample(3.1,[{...p,progressM:12},{...a,laneOffsetM:3,speedMps:21}],false,false)).toBeUndefined();
  expect(events.sample(3.4,[{...p,progressM:21},{...a,progressM:15,laneOffsetM:1,speedMps:19}],false,false)).toBeUndefined();
  expect(events.sample(4,[{...p,speedMps:0}],true,false)).toBeUndefined();
});

it('does not issue unwitnessed driving or collision reports, or penalise being rammed by police',()=>{
  for(const drivingEvent of ['cut-off','closed-lane','dangerous-pass','tailgating'] as const){
    const state=createPursuit('balanced');
    stepPursuit(state,.01,1,{progressM:10,speedMps:30,witness:'none',drivingEvent},true);
    expect(state.wanted?.offences).toBe(0);
    stepPursuit(state,.01,2,{progressM:20,speedMps:30,witness:'police',drivingEvent},true);
    expect(state.wanted?.lastEvent).toBe(drivingEvent);
  }
  for(const impactAtFault of [false,true]){
    const state=createPursuit('balanced');
    stepPursuit(state,.01,1,{progressM:10,speedMps:30,witness:'police',impactAtFault,collisionWith:'police',collisionSeverity:.8},true);
    expect(state.wanted!.offences>0).toBe(impactAtFault);
  }
});

it('counts driving in a closure after a slow entry, once per visit', () => {
  const car={id:'player',progressM:0,speedMps:0,laneOffsetM:0,widthM:2,lengthM:5,direction:1 as const};
  const moving={...car,speedMps:8};
  const events=new DrivingEvents();
  expect(events.sample(0,[car],true,false)).toBeUndefined();
  expect(events.sample(1,[moving],true,false)).toBe('closed-lane');
  expect(events.sample(2,[moving],false,false)).toBeUndefined();
  expect(events.sample(5,[moving],true,false)).toBeUndefined();
  expect(events.sample(6,[moving],false,false)).toBeUndefined();
  expect(events.sample(17,[moving],true,false)).toBe('closed-lane');
});

it('does not lose a closure offence during another event’s cooldown', () => {
  const car={id:'player',progressM:0,speedMps:30,laneOffsetM:0,widthM:2,lengthM:5,direction:1 as const};
  const other={...car,id:'other',progressM:12};
  const events=new DrivingEvents();
  events.sample(0,[car,other],false,false);
  expect(events.sample(3,[car,other],false,false)).toBe('tailgating');
  expect(events.sample(4,[car],true,false)).toBeUndefined();
  expect(events.sample(6,[car],true,false)).toBe('closed-lane');
  expect(events.sample(9,[car],true,false)).toBeUndefined();
});
