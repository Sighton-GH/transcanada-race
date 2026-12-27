import {expect,it} from 'vitest';
import {styleFor} from '../src/render/cabin-style';
it('covers four housings',()=>expect(new Set(['longbow-gt','monarch-ss','aurora-e','meridian-h'].map(styleFor)).size).toBe(4));
it('keeps both electrics wide',()=>expect(styleFor('vesper-e')).toBe(styleFor('aurora-e')));
import {cabinLight} from '../src/render/cabin-style';
import {Color3} from '@babylonjs/core/Maths/math.color';
import type {PBRMaterial} from '@babylonjs/core/Materials/PBR/pbrMaterial';
it('darkens leather at a tunnel entrance without compounding the shade',()=>{
 const m=()=>({albedoColor:Color3.White(),emissiveColor:Color3.Black()} as PBRMaterial);
 const leather=m(),light=cabinLight(leather,m(),m(),m()),eye={x:0,y:1,z:0};
 light(0,[],eye,0);expect(leather.albedoColor.r).toBeLessThan(.5);
 light(1,[],eye,0);expect(leather.albedoColor.r).toBeCloseTo(1);
});
