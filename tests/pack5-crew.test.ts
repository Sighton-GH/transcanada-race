import {expect,it} from 'vitest';
import {excursion,springPose,threatened} from '../src/ai/crew-motion';
it('leaves, works and returns',()=>expect([0,12,44].map(t=>excursion(t,8))).toEqual([0,1,0]));
it('cannot overshoot',()=>expect(springPose(0,1,1)).toBeLessThanOrEqual(1));
it.each([-30,30])('clears either direction',speedMps=>expect(threatened(0,speedMps,[{x:0,z:0,speedMps,heading:0,halfLengthM:2,halfWidthM:1}])).toBe(true));
import {doorSwing,stretcherSlide} from '../src/ai/crew-motion';
it('opens only for departure and return',()=>{
 expect(doorSwing(1,8)).toBe(1);expect(doorSwing(10,8)).toBe(0);
 expect(doorSwing(2*8/1.22+19,8)).toBe(1);
});
it('loads before reboarding',()=>expect(stretcherSlide(25,8)).toBe(1));
import {assignment,crewWalk,emptyWalk} from '../src/ai/crew-motion';
it('collects and loads the patient before boarding',()=>{
 const job=assignment(1,1,24,0,2.4,7),p=emptyWalk();
 const end=crewWalk(p,job,0,2.4,7);
 let carried=false;
 for(let t=1;t<end;t+=.2){
  crewWalk(p,job,t,2.4,7);
  expect(p.x).toBeLessThan(-1.6);carried||=p.patient;
 }
 expect(carried).toBe(true);expect(p.load).toBe(1);
});
import {clearanceTime} from '../src/ai/crew-motion';
it.each([-24,24])('keeps recovery clear of a stretcher at %d metres',dz=>{
 const path=assignment(-2,.2,dz,0,2.4,7),leg=emptyWalk();
 const release=clearanceTime(path,2.4,7,'b');
 expect(clearanceTime(path,2.4,7,'a')).toBeLessThan(release);
 crewWalk(leg,path,release-.1,2.4,7);
 expect(leg.patient).toBe(true);
 crewWalk(leg,path,release+.1,2.4,7);
 expect(leg.load).toBe(1);
});
