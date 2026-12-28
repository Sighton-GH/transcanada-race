import {expect,it} from 'vitest';
import {FAR_VERTEX,NEAR_FRAGMENT,NEAR_VERTEX} from '../src/render/look/forest-shaders';
it('gusts pass over a stand: trees apart from each other lean at other times',()=>{
 for(const code of [FAR_VERTEX,NEAR_VERTEX])expect(code).toMatch(/\(1\.\+\.5\*sin\(treeState\.y\*1\.7-trFoot\.x/);
});
it('moss grows on rough bark only, near the foot',()=>{
 const mossy=(kind:number)=>(Math.abs(kind-1)>=.5?1:0)*(1-(Math.abs(kind-1)>=1.5?1:0));
 // Grey-brown furrows and dark furrows; not the orange pine, smooth grey or white bark.
 expect([0,1,2,3,4].map(mossy)).toEqual([1,0,1,0,0]);
 expect(NEAR_FRAGMENT).toContain('trMossy*(1.-smoothstep(.0,.2,trSide.z))');
});
