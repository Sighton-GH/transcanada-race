import { expect, it } from 'vitest';
import { WaterSheets, immersion } from '../src/app/water-contact';
import { riverProfile } from '../src/world/water-profile';

it('holds a downstream low through a rise and leaves gaps open', () => {
  expect(riverProfile([[0,8,0],[1,4,0],[2,5,0],[3,null,null],[4,7,1]]).map(r=>r[1])).toEqual([8,4,4,null,7]);
});
it('samples inside a triangle until streamed out', () => {
  const sheets = new WaterSheets(), p = {x:11,y:2,z:21};
  const drop = sheets.add({positions:Float32Array.of(0,0,0,4,0,0,0,2,4),indices:Uint32Array.of(0,1,2)}, {x:10,y:3,z:20});
  expect(sheets.depth(p)).toBe(1.5);
  expect(sheets.depth({...p,x:14})).toBe(0);
  drop(); expect(sheets.depth(p)).toBe(0);
});
it('resists entry and loses lift as the cabin floods', () => {
  for (const kmh of [30,60,120]) for (const depth of [.12,1]) {
    let speed = kmh/3.6;
    for (let i=0;i<120;i++) speed *= 1-immersion(depth,speed,i/120).drag/120;
    console.log(kmh,depth,speed*3.6);
    expect(speed).toBeLessThan(kmh/3.6);
  }
  expect(immersion(1,0,0).buoyancy).toBeGreaterThan(1);
  expect(immersion(1,0,4).buoyancy).toBe(0);
});

it('keeps the current from the highest overlapping sheet regardless of load order', () => {
  const sheets = new WaterSheets();
  const add = (y:number, speed:number) => sheets.add({
    positions:Float32Array.of(0,0,0,4,0,0,0,0,4), indices:Uint32Array.of(0,1,2),
    flow:Float32Array.of(speed,0,speed,4,speed,0),
  }, {x:10,y,z:20});
  const remove = add(4,3);
  add(2,1);
  const point = {x:11,y:1,z:21};
  expect(sheets.depth(point)).toBe(3);
  expect([sheets.vx,sheets.vz]).toEqual([3,1]);
  remove();
  expect(sheets.depth(point)).toBe(1);
  expect(sheets.vx).toBe(1);
});
