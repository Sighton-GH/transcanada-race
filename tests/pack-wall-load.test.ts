import {it,expect} from 'vitest';
import {WallLoad} from '../src/vehicles/contact';
it('books several sub-threshold contacts as one wall strike',()=>{
 const load=new WallLoad(0);
 for(let i=0;i<6;i++)load.add(i/120,.55);
 expect(load.ready(.05)).toBe(false);
 expect(load.ready(.13)).toBe(true);
 expect(load.sum).toBeCloseTo(3.3);
});
it('opens a severe impact before the vehicle has left the wall',()=>{
 const load=new WallLoad(0);
 load.add(0,12);
 expect(load.ready(0)).toBe(true);
});
