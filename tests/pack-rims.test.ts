import {it,expect} from 'vitest';
import {puncture,rim,validFlats} from '../src/vehicles/puncture';
import {createDamageState} from '../src/vehicles/damage';
import {damageZones} from '../src/render/damage-shape';
it('does not confuse repeated strip crossings with panel or hub damage',()=>{
 const d=createDamageState();
 d.body=.9;d.wheels.frontLeft=.14;
 const before=damageZones(d);
 puncture(d,'frontLeft');puncture(d,'frontRight');puncture(d,'frontLeft');
 expect(rim(d,'frontLeft')).toBe(.14);
 expect(damageZones(d)).toEqual(before);
 expect(validFlats(d)).toBe(true);
 expect(validFlats({...d,flats:{frontLeft:2}})).toBe(false);
});
