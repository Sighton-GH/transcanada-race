import { expect, it, vi } from 'vitest';
import {TREE_COLLIDER_RADIUS_M,TREE_COLLIDER_REFRESH_M} from '../src/world/tree-fall';
import { VegetationSelection, PLANTED_RESERVE_M, PLANTED_WHOLE, VEGETATION_REFRESH_M, PLANTED_CAMERA_MARGIN_M, plantedReach } from '../src/render/vegetation-selection';

it('G16 skips distance ranking while all the trees fit, including after crossing a refresh boundary', () => {
  const points = Array.from({ length: 9000 }, (_, i) => ({ x: i, z: i % 3 }));
  const selected = new VegetationSelection(points), distance = vi.spyOn(Math, 'hypot');
  try {
    const first = selected.update({ x: 0, z: 0 }, 9000);
    const second = selected.update({ x: 40, z: 0 }, 9000);
    const calls = distance.mock.calls.length;
    expect(calls).toBe(1); // only the movement of the eye
    expect(first).toHaveLength(9000);
    expect(first![8999]).toBe(8999);
    expect(second).toBeNull();
  } finally { distance.mockRestore(); }
});

it('G15/G16 keeps the same nearest trees by source order, including ties and changing budgets', () => {
  const points = Array.from({ length: 800 }, (_, i) => ({ x: i % 97, z: i % 13 }));
  const selection = new VegetationSelection(points), original = points.map(p => ({ ...p }));
  for (const point of points) point.x = -1000;
  let previous: readonly number[] = [];
  for (let i = 0; i < 30; i++) {
    const eye = { x: i % 2 ? 92 : 3, z: i % 6 };
    const budget = [0, 150, 600, 17, 1000, 800][i % 6]!;
    const expected = original.map((p, j) => ({ j, d: Math.hypot(p.x - eye.x, p.z - eye.z) }))
      .sort((a, b) => a.d - b.d).slice(0, budget).map(p => p.j).sort((a, b) => a - b);
    previous = selection.update(eye, budget) ?? previous;
    expect(previous).toEqual(expected);
    expect(selection.count).toBe(expected.length);
  }
});

it('keeps exact source-order membership for large ordered, tied and clustered populations',()=>{
 const populations=[
  Array.from({length:16000},(_,i)=>({x:i,z:0})),
  Array.from({length:16000},(_,i)=>({x:16000-i,z:0})),
  Array.from({length:16000},(_,i)=>({x:(i%4===0?1:-1)*(i%17),z:i%3})),
  Array.from({length:16000},(_,i)=>({x:Math.sin(i*2.19)*3000,z:Math.cos(i*.31)*850})),
 ];
 for(const population of populations){
  const selection=new VegetationSelection(population);let before:readonly number[]=[];
  for(const [i,budget] of [1,150,600,6000,15999,16000,0,73].entries()){
   const eye={x:i*27,z:i%2*130};const expected=population.map((p,j)=>({j,d:Math.hypot(p.x-eye.x,p.z-eye.z)})).sort((a,b)=>a.d-b.d).slice(0,budget).map(p=>p.j).sort((a,b)=>a-b);
   before=selection.update(eye,budget)??before;expect(before).toEqual(expected);
  }
 }
});

it('G06/G15 protects dense collision-range trees without increasing the distant budget',()=>{
 const close=Array.from({length:225},(_,i)=>({x:i%15*6,z:20+Math.floor(i/15)*6}));
 const far=Array.from({length:200},(_,i)=>({x:1000+i,z:0}));
 const selection=new VegetationSelection([...close,...far],VEGETATION_REFRESH_M,PLANTED_RESERVE_M);
 expect(selection.update({x:0,z:0},150)).toEqual(close.map((_,i)=>i));
 expect(selection.update({x:24,z:0},150)).toBeNull();
 expect(selection.update({x:750,z:0},150)?.every(i=>i>=225)).toBe(true);
 expect(selection.update({x:-2000,z:0},0)).toEqual([]);
 expect(plantedReach(100)*PLANTED_WHOLE).toBeGreaterThanOrEqual(TREE_COLLIDER_RADIUS_M+TREE_COLLIDER_REFRESH_M+VEGETATION_REFRESH_M+PLANTED_CAMERA_MARGIN_M);
});
