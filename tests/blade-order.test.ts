import {it,expect} from 'vitest';
import {BladeOrder} from '../src/render/look/blade-order';
it('retains stable density order and double precision across growth and reuse',()=>{
  const buffer=new BladeOrder();
  for(const count of [3000,7,2000]){
    buffer.length=0;
    const expected=Array.from({length:count},(_,i)=>i);
    for(const i of expected)buffer.add(i%31,1,2,3,900000+i/1000,4,5,6,7,8);
    expected.sort((a,b)=>a%31-b%31);
    expect(Array.from(buffer.sorted(),k=>buffer.values[k+4])).toEqual(expected.map(i=>900000+i/1000));
    expect(buffer.values.length).toBe(4096*10);
  }
});
