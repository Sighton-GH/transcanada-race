import {expect,it} from 'vitest';
import {dawnMist,GroundReturn,slopeGain} from '../src/render/look/daylight';
import {filmTone} from '../src/render/look/film';

it('the mist of a morning is thinner up high, and gone by day',()=>{expect(dawnMist(.06,900)).toBeLessThan(dawnMist(.06,0));expect(dawnMist(.7,0)).toBeLessThan(1e-9);});
it('keeps highlights in order and below white',()=>{let last=0;for(const sample of [.01,.18,1,4,16,64]){const shown=filmTone(sample);expect(shown).toBeGreaterThan(last);expect(shown).toBeLessThan(1);last=shown;}});
it('a slope toward the sun gives back more light than one away from it',()=>expect(slopeGain(-8,0,.8,.6,0)).toBeGreaterThan(slopeGain(8,0,.8,.6,0)));
it('looks at the ground once while the car stands, and follows the sun all the same',()=>{
 const ground=new GroundReturn();let count=0;
 const at=(x:number)=>ground.update({x:0,y:0,z:0},50,-120,null,(_,lon)=>{count++;return lon*70000;},{x,y:.6,z:0},[0,0,0],[1,1,1],[0,0,0],1)[0];
 expect(at(-.8)).toBeGreaterThan(at(.8));expect(count).toBe(4);
});
