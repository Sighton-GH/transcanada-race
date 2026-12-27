import {expect,it} from 'vitest';
import {dentAt} from '../src/render/damage-shape';
it('isolates a corner',()=>{const g=Array(46).fill(0);g[44]=1;expect(dentAt(g,1,1)).toBe(1);expect(dentAt(g,-1,1)).toBe(0)});
it('blends without seams',()=>expect(dentAt(Array(46).fill(.4),.21,-.42)).toBeCloseTo(.4));
import {createVehicleState,getVehicleDefinition,restoreDamage} from '../src/vehicles';
it('clears dents on repair',()=>{
 const v=createVehicleState(getVehicleDefinition('atlas-v16'));
 v.damage.dents=Array(46).fill(.2);
 restoreDamage(v);
 expect(v.damage.dents).toBeUndefined();
});
