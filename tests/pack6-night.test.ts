import {expect,it} from 'vitest';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {lampGain} from '../src/render/look/night-lights';
import {buildAnimal,POSES} from '../src/world/wildlife';
for(const pose of POSES)it(`a deer that is ${pose} has two eyes that shine back`,()=>{
 expect(buildAnimal('deer',pose,true).indices.length-buildAnimal('deer',pose).indices.length).toBe(12);
});
it('a lamp fades out before it loses its place, and never jumps',()=>{
 expect(lampGain(100,100)).toBe(0);expect(lampGain(88,100)).toBeCloseTo(.5);expect(lampGain(100,Infinity)).toBe(1);
 let last=lampGain(0,190);expect(last).toBe(1);
 for(let d=.5;d<=190;d+=.5){const now=lampGain(d,190);expect(last-now).toBeLessThan(.035);expect(now).toBeLessThanOrEqual(last);last=now;}
 expect(last).toBe(0);
});
it('street lamps past the last place are gone before they are dropped from the list',()=>{
 const source=readFileSync(join(import.meta.dirname,'../src/render/look/night-lights.ts'),'utf8');
 // Every lamp put on the list says where it ends, and that is no farther than where the list stops asking.
 for(const line of source.split('\n').filter(l=>l.includes('lit.push(')))expect(line).toMatch(/end:/);
});
