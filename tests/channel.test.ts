import {it,expect} from 'vitest';
import {network,lowChannel} from '../src/world/channel';
it('does not climb over a bank',()=>{const h=lowChannel([12,11,20,10]);expect(h[2]).toBeLessThanOrEqual(h[1]);});
it('joins reaches',()=>{
 const a={x:0,z:0,height:8},b={x:20,z:0,height:9},c={x:40,z:0,height:10};
 network([[a,b],[b,c]]);expect(c.height).toBe(8);
});
