import {it,expect} from 'vitest';
import {network,lowChannel} from '../src/world/channel';
it('does not climb over a bank',()=>{const h=lowChannel([12,11,20,10]);expect(h[2]).toBeLessThanOrEqual(h[1]);});
it('joins reaches',()=>{
 const a={x:0,z:0,height:8},b={x:20,z:0,height:9},c={x:40,z:0,height:10};
 network([[a,b],[b,c]]);expect(c.height).toBe(8);
});
import {channelDatum,sheetArea} from '../src/world/channel';
it('uses the low inside stratum for a misplaced profile',()=>expect(channelDatum(340,[12,13,13,14,48,70],45)).toBe(13));
it('keeps a measured level on a plausible bank',()=>expect(channelDatum(11,[10,11,20],40)).toBe(11));
it('counts projected water area',()=>expect(sheetArea([0,1,0,0,2,4,3,3,0],[0,1,2])).toBe(6));
